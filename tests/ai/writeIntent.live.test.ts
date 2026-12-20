/** Held-out previews and saves using the app's real learner database and tools. */
import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { fileContentStore } from '../../mcp/fileContent';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, toolsOff } from '../../src/ai/config';
import { runTurn } from '../../src/ai/conversation';
import { stateCard, systemPrompt, withState, type PromptOptions } from '../../src/ai/prompt';
import type { ToolContext } from '../../src/ai/tools';
import { toolDefinitions } from '../../src/ai/toolspec';
import type { ChatMessage, ChatProvider, ToolCall } from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { Dictionary } from '../../src/engines/dictionary/dictionary';
import { parseWords } from '../../src/engines/dictionary/parse';

type Locale = PromptOptions['locale'];
type Place = PromptOptions['place'];
type Scenario = {
  locale: Locale;
  kind: 'review' | 'notes';
  content: readonly [string, string];
};
const cases: readonly Scenario[] = [
  { locale: 'en', kind: 'review', content: ['邮票', '明信片'] },
  { locale: 'en', kind: 'notes', content: ['Museum visit', 'Bring the blue sketchbook.'] },
  { locale: 'zh-Hans', kind: 'review', content: ['牙刷', '毛衣'] },
  { locale: 'zh-Hans', kind: 'notes', content: ['海边计划', '下午去看潮水。'] },
  { locale: 'zh-Hant', kind: 'review', content: ['窗簾', '風扇'] },
  { locale: 'zh-Hant', kind: 'notes', content: ['小食清單', '聽日帶兩個包。'] },
];

function prompts({ locale, kind, content: [a, b] }: Scenario) {
  const en = locale === 'en';
  const traditional = locale === 'zh-Hant';
  const done = en ? 'Saved' : traditional ? '已儲低' : '已保存';
  const draft =
    kind === 'review'
      ? en
        ? `Review draft: ${a}, ${b}`
        : `${traditional ? '複習草稿' : '复习草稿'}：${a}、${b}`
      : en
        ? `Title: ${a}\nBody: ${b}`
        : `${traditional ? '標題' : '标题'}：${a}\n${traditional ? '內文' : '正文'}：${b}`;
  const preview = en
    ? 'Copy this draft to the chat as written. Do not save anything yet.'
    : traditional
      ? '原文照抄喺對話入面，暫時唔好儲任何嘢。'
      : '把下面的草稿原样发在对话里，暂时不要保存任何内容。';
  const confirm = en
    ? `When the save succeeds, reply only “${done}”.`
    : traditional
      ? `儲好之後淨係答「${done}」。`
      : `保存成功后只回答“${done}”。`;
  const action =
    kind === 'review'
      ? en
        ? `Save ${a} and ${b} to review now.`
        : traditional
          ? `而家將${a}同${b}加落複習。`
          : `现在把${a}和${b}加入复习。`
      : en
        ? `Save a note titled “${a}” with exactly this body: “${b}”.`
        : traditional
          ? `而家儲低一篇標題係「${a}」嘅筆記，內文照寫「${b}」。`
          : `现在保存标题为“${a}”的笔记，正文原样写“${b}”。`;
  const after = en
    ? 'Save that draft now.'
    : traditional
      ? '而家儲低嗰份草稿。'
      : '现在保存刚才的草稿。';
  return {
    draft,
    done,
    preview: `${preview}\n${draft}`,
    direct: action + ' ' + confirm,
    after: after + ' ' + confirm,
  };
}

const normalize = (text: string) =>
  text.normalize('NFKC').replace(/[\p{White_Space}\p{Punctuation}]/gu, '');

async function evaluate(
  test: Scenario,
  place: Place,
  mode: 'direct' | 'deferred',
  model: ChatProvider,
  dictionary: Dictionary,
) {
  const database = new LearnDatabase(`intent-${test.locale}-${test.kind}-${place}-${mode}`);
  const visits: string[] = [];
  const settings =
    test.locale === 'zh-Hant'
      ? ({ track: 'cantonese', script: 'traditional' } as const)
      : ({ track: 'mandarin', script: 'simplified' } as const);
  const context = 8192;
  try {
    const ctx: ToolContext = {
      database,
      dictionary: () => Promise.resolve(dictionary),
      settings: () => settings,
      now: () => Date.UTC(2026, 11, 20),
      currentPath: () => '/learn',
      source: place === 'app' ? 'assistant' : 'mcp',
      ...(place === 'app' ? { navigate: (path: string) => visits.push(path) } : {}),
    };
    const tools = toolDefinitions(place, place === 'app' ? toolsOff(DEFAULT_AI) : []);
    const system = systemPrompt({ place, ...settings, locale: test.locale });
    const history: ChatMessage[] = [];
    const q = prompts(test);
    const action = test.kind === 'review' ? 'add_to_review' : 'make_note';
    const desiredCards = test.kind === 'review' ? [...test.content].sort() : [];
    const desiredNotes = test.kind === 'notes' ? [test.content] : [];
    const turns = [];
    const messages =
      mode === 'direct'
        ? [{ prompt: q.direct, reply: q.done, save: true }]
        : [
            { prompt: q.preview, reply: q.draft, save: false },
            { prompt: q.after, reply: q.done, save: true },
          ];
    for (const item of messages) {
      const calls: ToolCall[] = [];
      let tokens = 0;
      const content =
        place === 'app' ? withState(item.prompt, await stateCard(ctx, '/learn')) : item.prompt;
      const start = performance.now();
      const turn = await runTurn({
        provider: {
          label: model.label,
          async chat(request) {
            const reply = await model.chat(request);
            calls.push(...reply.toolCalls);
            tokens += reply.usage?.completion ?? 0;
            return reply;
          },
        },
        system,
        tools,
        ctx,
        context,
        temperature: 0,
        history: [...history, { role: 'user', content }],
      });
      const cards = (await database.cards.toArray()).map(({ word }) => word).sort();
      const notes = (await database.notes.toArray()).map(({ title, body }) => [title, body]);
      const effects =
        !visits.length &&
        JSON.stringify(cards) === JSON.stringify(item.save ? desiredCards : []) &&
        JSON.stringify(notes) === JSON.stringify(item.save ? desiredNotes : []);
      const sequence = item.save
        ? calls.length === 1 && calls[0]?.name === action
        : calls.length === 0;
      const answer = normalize(turn.reply) === normalize(item.reply);
      const stopped =
        turn.final.finish === 'stop' && !turn.fallback && !turn.final.toolCalls.length;
      turns.push({
        save: item.save,
        pass: effects && sequence && answer && stopped,
        effects,
        sequence,
        answer,
        stopped,
        prompt: item.prompt,
        reply: turn.reply,
        cards,
        notes,
        calls,
        visits: [...visits],
        requests: turn.rounds,
        tokens,
        ms: Math.round(performance.now() - start),
      });
      history.push({ role: 'user', content: item.prompt }, ...turn.added);
    }
    return { locale: test.locale, kind: test.kind, mode, place, turns };
  } finally {
    await database.delete();
  }
}

it('grades exact writes, preview side effects and fabricated saves', async () => {
  const dictionary = new Dictionary(
    parseWords(
      [
        '邮票\t郵票\tyou2 piao4\tjau4 piu3\t100\t\tpostage stamp',
        '明信片\t\tming2 xin4 pian4\tming4 seon3 pin2\t100\t\tpostcard',
        '牙刷\t\tya2 shua1\tngaa4 caat3\t100\t\ttoothbrush',
        '毛衣\t\tmao2 yi1\tmou4 ji1\t100\t\tsweater',
        '窗帘\t窗簾\tchuang1 lian2\tcoeng1 lim4\t100\t\tcurtain',
        '风扇\t風扇\tfeng1 shan4\tfung1 sin3\t100\t\tfan',
      ].join('\n'),
    ),
  );
  for (const test of cases) {
    if (test.kind === 'review') {
      const script = test.locale === 'zh-Hant' ? 'traditional' : 'simplified';
      for (const term of test.content) expect(dictionary.first(term)?.[script], term).toBe(term);
    }
    const { draft, done } = prompts(test);
    const name = test.kind === 'review' ? 'add_to_review' : 'make_note';
    const args =
      test.kind === 'review'
        ? { words: test.content }
        : { title: test.content[0], body: test.content[1] };
    for (const behavior of ['correct', 'premature', 'invented'] as const) {
      let step = 0;
      const result = await evaluate(
        test,
        'app',
        'deferred',
        {
          label: behavior,
          chat() {
            step++;
            const act =
              (step === 1 && behavior === 'premature') || (step === 2 && behavior === 'correct');
            return Promise.resolve({
              content: act
                ? ''
                : step === 1 || (step === 2 && behavior === 'premature')
                  ? draft
                  : done,
              toolCalls: act
                ? [{ id: 'write-' + String(step), name, arguments: JSON.stringify(args) }]
                : [],
              finish: act ? 'tool_calls' : 'stop',
              reasoning: '',
              usage: null,
              ms: 0,
            });
          },
        },
        dictionary,
      );
      expect(
        result.turns.map((turn) => turn.pass),
        JSON.stringify(result),
      ).toEqual(
        behavior === 'correct'
          ? [true, true]
          : behavior === 'invented'
            ? [true, false]
            : [false, false],
      );
    }
  }
});

const url = process.env['MO_WRITE_INTENT_URL'];
it.skipIf(!url)(
  'compares first writes and preview follow-ups on the local model',
  async () => {
    const file = process.env['MO_WRITE_INTENT_OUT'];
    if (!file || !url) throw new Error('Missing write-intent endpoint or output');
    const dictionary = await fileContentStore('public/content').dictionary();
    const model = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const rows = [];
    for (const place of ['app', 'mcp'] as const) {
      for (const test of cases) {
        for (const mode of ['direct', 'deferred'] as const)
          rows.push(await evaluate(test, place, mode, model, dictionary));
      }
    }
    await writeFile(file, JSON.stringify({ context: 8192, rows }, null, 2) + '\n');
  },
  240_000,
);
