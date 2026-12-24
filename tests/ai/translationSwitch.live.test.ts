/** Held-out language switches across real assistant turns. */
import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { fileContentStore } from '../../mcp/fileContent';
import { LearnDatabase } from '../../src/data/db';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, toolsOff } from '../../src/ai/config';
import { runTurn } from '../../src/ai/conversation';
import { stateCard, systemPrompt, withState } from '../../src/ai/prompt';
import { toolDefinitions } from '../../src/ai/toolspec';
import type { ToolContext } from '../../src/ai/tools';
import type { ChatMessage, ChatProvider } from '../../src/ai/types';

const languages = ['English', 'Simplified Mandarin', 'colloquial Hong Kong Cantonese'] as const;
const languageNames = {
  'zh-Hans': ['英文', '简体中文', '粤语'],
  'zh-Hant': ['英文', '簡體中文', '廣東話'],
} as const;
const cases = [
  {
    order: [0, 2, 1],
    text: ['The flat has two balconies.', '这套公寓有两个阳台。', '呢個單位有兩個露台。'],
  },
  {
    order: [0, 1, 2],
    text: [
      'The locksmith changed only the back-door lock.',
      '锁匠只换了后门的锁。',
      '鎖匠淨係換咗後門把鎖。',
    ],
  },
  {
    order: [1, 2, 0],
    text: ['The ladder belongs to the gardener.', '这把梯子是园丁的。', '呢把梯係園丁嘅。'],
  },
  {
    order: [1, 0, 2],
    text: [
      'The gardener did not water the orchids today.',
      '园丁今天没给兰花浇水。',
      '園丁今日冇淋啲蘭花。',
    ],
  },
  {
    order: [2, 1, 0],
    text: [
      'The wide drawer is for receipts, not keys.',
      '宽一点的抽屉用来放收据，不是放钥匙的。',
      '闊嗰格櫃桶係擺收據嘅，唔係擺鎖匙嘅。',
    ],
  },
  {
    order: [2, 0, 1],
    text: [
      'The ferry stopped running at eleven last night.',
      '渡轮昨晚十一点停航。',
      '渡輪尋晚十一點停航。',
    ],
  },
] as const;

const normalized = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{White_Space}\p{Punctuation}]/gu, '');

function status(
  reply: string,
  expected: string,
  previous: readonly string[],
): 'reference' | 'copied previous' | 'review' {
  const result = normalized(reply);
  if (result && result === normalized(expected)) return 'reference';
  if (result && previous.some((item) => result === normalized(item))) return 'copied previous';
  return 'review';
}

type Scenario = (typeof cases)[number];
type Place = 'app' | 'mcp';

async function exercise(
  scenario: Scenario,
  place: Place,
  provider: ChatProvider,
  dictionary: ToolContext['dictionary'],
  localized: boolean,
) {
  const [source, first, second] = scenario.order;
  const database = new LearnDatabase('translation-switch-' + String(Math.random()));
  try {
    const settings = { track: 'mandarin', script: 'simplified' } as const;
    const ctx: ToolContext = {
      database,
      dictionary,
      settings: () => settings,
      now: () => Date.UTC(2026, 11, 20),
      currentPath: () => '/talk',
      source: place === 'app' ? 'assistant' : 'mcp',
      ...(place === 'app' ? { navigate: () => undefined } : {}),
    };
    const tools = toolDefinitions(place, place === 'app' ? toolsOff(DEFAULT_AI) : []);
    const locale = localized ? (source === 2 ? 'zh-Hant' : 'zh-Hans') : 'en';
    const system = systemPrompt({ place, ...settings, locale });
    const history: ChatMessage[] = [];
    const turns = [];
    let previous: string | undefined;
    for (const [index, target] of [first, second].entries()) {
      const prompt =
        locale === 'en'
          ? index === 0
            ? `Translate this sentence into ${languages[target]}. Give the translation only.\n${scenario.text[source]}`
            : `Change the target to ${languages[target]}. Translate the original sentence and preserve its meaning.`
          : locale === 'zh-Hant'
            ? index === 0
              ? `唔該翻譯做${languageNames[locale][target]}：${scenario.text[source]}`
              : `唔該將翻譯目標轉做${languageNames[locale][target]}。`
            : index === 0
              ? `请翻译成${languageNames[locale][target]}：${scenario.text[source]}`
              : `请把目标语言改成${languageNames[locale][target]}。`;
      const content = place === 'app' ? withState(prompt, await stateCard(ctx, '/talk')) : prompt;
      const calls: string[] = [];
      const start = performance.now();
      const turn = await runTurn({
        provider: {
          label: provider.label,
          async chat(request) {
            const response = await provider.chat(request);
            calls.push(...response.toolCalls.map(({ name }) => name));
            return response;
          },
        },
        system,
        history: [...history, { role: 'user', content }],
        tools,
        ctx,
        context: 8192,
        temperature: 0,
      });
      turns.push({
        prompt,
        target: languages[target],
        status: status(
          turn.reply,
          scenario.text[target],
          previous === undefined ? [] : [previous, scenario.text[first]],
        ),
        reference: scenario.text[target],
        reply: turn.reply,
        calls,
        finish: turn.final.finish,
        fallback: turn.fallback,
        requests: turn.rounds,
        completion: turn.completionTokens,
        elapsedMs: Math.round(performance.now() - start),
      });
      previous = turn.reply;
      history.push({ role: 'user', content: prompt }, ...turn.added);
    }
    return { place, source: languages[source], text: scenario.text[source], turns };
  } finally {
    await database.delete();
  }
}

it('distinguishes retaining the requested translation from repeating the previous target', () => {
  const fact = cases[0].text;
  expect(status('这套公寓有两个阳台！', fact[1], [fact[2]])).toBe('reference');
  expect(status(fact[2], fact[1], [fact[2]])).toBe('copied previous');
  expect(status('这间公寓有两个阳台。', fact[1], [fact[2]])).toBe('review');
});

const url = process.env['MO_TRANSLATION_SWITCH_URL'];
it.skipIf(!url)(
  'records translation target changes without resetting the conversation',
  async () => {
    const file = process.env['MO_TRANSLATION_SWITCH_OUT'];
    if (!file || !url) throw new Error('Missing endpoint or output');
    const provider = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const dictionary = await fileContentStore('public/content').dictionary();
    const localized = process.env['MO_TRANSLATION_SWITCH_COMMANDS'] === 'localized';
    const rows = [];
    for (const place of ['app', 'mcp'] as const) {
      for (const scenario of cases) {
        rows.push(
          await exercise(scenario, place, provider, () => Promise.resolve(dictionary), localized),
        );
        await writeFile(file, JSON.stringify({ context: 8192, rows }, null, 2) + '\n');
      }
    }
  },
  3_600_000,
);
