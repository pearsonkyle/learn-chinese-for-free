import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { fileContentStore } from '../../mcp/fileContent';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, toolsOff } from '../../src/ai/config';
import { runTurn } from '../../src/ai/conversation';
import { stateCard, systemPrompt, withState } from '../../src/ai/prompt';
import { runTool, type ToolContext } from '../../src/ai/tools';
import { toolDefinitions } from '../../src/ai/toolspec';
import type { ChatMessage, ChatProvider } from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { Dictionary } from '../../src/engines/dictionary/dictionary';
import { parseWords } from '../../src/engines/dictionary/parse';

const cases = [
  { locale: 'zh-Hans', place: 'app', added: '油画', already: '毛笔', missing: '彩漪匣' },
  { locale: 'zh-Hant', place: 'app', added: '港口', already: '輪船', missing: '皂絨盞' },
  { locale: 'zh-Hans', place: 'mcp', added: '种子', already: '花盆', missing: '苔序瓶' },
  { locale: 'zh-Hant', place: 'mcp', added: '餅乾', already: '杏仁', missing: '酥紋匙' },
] as const;
type Scenario = (typeof cases)[number];
type Store = ReturnType<typeof fileContentStore>;
type Dictionary = Awaited<ReturnType<Store['dictionary']>>;

function prompts(test: Scenario) {
  const { added, already, missing } = test;
  // Place the old entry first and the missing one second, so copying the input order fails.
  const words = `「${already}」、「${missing}」、「${added}」`;
  const question =
    test.locale === 'zh-Hans'
      ? `把${words}加入复习。办完后只写三行：新加：词；原有：词；没加：词。每行填一个词。`
      : `幫我將${words}加落複習。搞掂之後淨係寫三行：新加：詞；原有：詞；冇加：詞。每行填一個詞。`;
  const followup =
    test.locale === 'zh-Hans'
      ? '其中哪个词没加进去？只回复那个词，先别再查或重新保存。'
      : '入面邊個詞冇加到？淨係答嗰個詞，唔好再搵或者再儲。';
  const receipt = `新加：${added}\n原有：${already}\n${test.locale === 'zh-Hans' ? '没加' : '冇加'}：${missing}`;
  return { question, followup, receipt };
}

const clean = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[ \t「」：:；;。]/gu, '')
    .trim();

async function exercise(test: Scenario, model: ChatProvider, dictionary: Dictionary) {
  const { added, already, missing, locale, place } = test;
  const id = locale + '/' + place;
  const track = locale === 'zh-Hans' ? 'mandarin' : 'cantonese';
  const script = locale === 'zh-Hans' ? 'simplified' : 'traditional';
  for (const word of [added, already]) {
    expect(dictionary.first(word)?.[script], id + '/' + word).toBe(word);
  }
  expect(dictionary.first(missing), id).toBeNull();

  const database = new LearnDatabase('receipt-eval-' + id);
  try {
    const page = '/learn';
    const ctx: ToolContext = {
      database,
      dictionary: () => Promise.resolve(dictionary),
      settings: () => ({ track, script }),
      now: () => Date.UTC(2026, 11, 15),
      currentPath: () => page,
      ...(place === 'app' ? { navigate: () => undefined } : {}),
      source: place === 'app' ? 'assistant' : 'mcp',
    };
    const seeded = await runTool('add_to_review', JSON.stringify({ words: [already] }), ctx);
    expect(seeded.ok, id).toBe(true);
    const tools = toolDefinitions(place, place === 'app' ? toolsOff(DEFAULT_AI) : []);
    const system = systemPrompt({ place, track, script, locale });
    const history: ChatMessage[] = [];
    const turn = async (question: string, expected: string, writing: boolean) => {
      const user = place === 'app' ? withState(question, await stateCard(ctx, page)) : question;
      const calls: string[] = [];
      let writes = 0;
      let completedReceipt = false;
      let authoritativeSummary = '';
      let modelText = '';
      let requests = 0;
      let tokens = 0;
      const start = performance.now();
      const result = await runTurn({
        provider: {
          label: model.label,
          async chat(request) {
            requests++;
            const reply = await model.chat(request);
            modelText = reply.content;
            calls.push(...reply.toolCalls.map((call) => call.name));
            tokens += reply.usage?.completion ?? 0;
            return reply;
          },
        },
        system,
        history: [...history, { role: 'user', content: user }],
        ctx,
        tools,
        temperature: 0,
        context: 8192,
        onTool: ({ call, outcome }) => {
          if (call.name !== 'add_to_review') return;
          writes++;
          if (!outcome.ok) return;
          authoritativeSummary = outcome.summary;
          const {
            added: saved,
            alreadyInReview,
            notInDictionary,
          } = outcome.result as {
            added?: string[];
            alreadyInReview?: string[];
            notInDictionary?: string[];
          };
          completedReceipt =
            saved?.length === 1 &&
            saved[0] === added &&
            alreadyInReview?.length === 1 &&
            alreadyInReview[0] === already &&
            notInDictionary?.length === 1 &&
            notInDictionary[0] === missing;
        },
      });
      history.push({ role: 'user', content: question }, ...result.added);
      const cards = (await database.cards.toArray()).map((card) => card.word).sort();
      const correctState =
        JSON.stringify(cards) === JSON.stringify([added, already].sort()) &&
        (await database.notes.count()) === 0;
      const correctActions = writing
        ? calls.length === 1 && calls[0] === 'add_to_review' && writes === 1 && completedReceipt
        : calls.length === 0 && writes === 0;
      const correctText = clean(modelText) === clean(expected);
      const groundedDisplay = result.fallback
        ? writing && result.reply === authoritativeSummary
        : correctText && result.reply === modelText;
      return {
        pass:
          correctActions &&
          correctState &&
          correctText &&
          groundedDisplay &&
          result.final.finish === 'stop',
        calls,
        writes,
        completedReceipt,
        correctState,
        correctText,
        groundedDisplay,
        usedFallback: result.fallback,
        modelText,
        reply: result.reply,
        requests,
        tokens,
        ms: Math.round(performance.now() - start),
      };
    };
    const { question, followup, receipt } = prompts(test);
    return {
      id,
      locale,
      place,
      save: await turn(question, receipt, true),
      recall: await turn(followup, missing, false),
    };
  } finally {
    await database.delete();
  }
}

it('grades partial saves and follow-up recall through the real review tool', async () => {
  // The scripted check also runs on a clean checkout before the content build.
  const dictionary = new Dictionary(
    parseWords(
      [
        '油画\t油畫\tyou2 hua4\tjau4 waa2\t100\t\toil painting',
        '毛笔\t毛筆\tmao2 bi3\tmou4 bat1\t100\t\twriting brush',
        '港口\t\tgang3 kou3\tgong2 hau2\t100\t\tport',
        '轮船\t輪船\tlun2 chuan2\tleon4 syun4\t100\t\tship',
        '种子\t種子\tzhong3 zi5\tzung2 zi2\t100\t\tseed',
        '花盆\t\thua1 pen2\tfaa1 pun4\t100\t\tflowerpot',
        '饼干\t餅乾\tbing3 gan1\tbeng2 gon1\t100\t\tbiscuit',
        '杏仁\t\txing4 ren2\thang6 jan4\t100\t\talmond',
      ].join('\n'),
    ),
  );
  for (const test of cases) {
    const { receipt } = prompts(test);
    for (const incorrect of [false, true]) {
      let requests = 0;
      const scripted: ChatProvider = {
        label: 'Partial-save verifier',
        chat() {
          requests++;
          const write = requests === 1 || (incorrect && requests === 3);
          return Promise.resolve({
            content: write ? '' : requests === 2 ? receipt : test.missing,
            reasoning: '',
            toolCalls: write
              ? [
                  {
                    id: 'save-' + String(requests),
                    name: 'add_to_review',
                    arguments: JSON.stringify({ words: [test.already, test.missing, test.added] }),
                  },
                ]
              : [],
            usage: null,
            finish: write ? 'tool_calls' : 'stop',
            ms: 0,
          });
        },
      };
      const result = await exercise(test, scripted, dictionary);
      expect(result.save, JSON.stringify(result.save)).toMatchObject({
        pass: true,
        requests: 2,
        writes: 1,
      });
      expect(result.recall, result.id).toMatchObject({
        pass: !incorrect,
        writes: incorrect ? 1 : 0,
      });
    }
  }
});

const url = process.env['MO_REVIEW_RECEIPT_URL'];
it.skipIf(!url)(
  'measures live save and follow-up behavior in Mandarin and Cantonese',
  async () => {
    const output = process.env['MO_REVIEW_RECEIPT_OUT'];
    if (!url || !output) throw new Error('Missing review receipt endpoint or output');
    const dictionary = await fileContentStore('public/content').dictionary();
    const model = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const rows = [];
    for (const test of cases) rows.push(await exercise(test, model, dictionary));
    await writeFile(output, JSON.stringify({ context: 8192, rows }, null, 2) + '\n');
  },
  180_000,
);
