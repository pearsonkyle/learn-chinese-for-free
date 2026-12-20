/** Held-out guide conversations. Run against stock and candidate with the same app revision. */
import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, toolsOff } from '../../src/ai/config';
import { runTurn } from '../../src/ai/conversation';
import { stateCard, systemPrompt, withState } from '../../src/ai/prompt';
import { PAGES, toolDefinitions, type PageName } from '../../src/ai/toolspec';
import type { ToolContext } from '../../src/ai/tools';
import type { ChatMessage, ChatProvider } from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { dictionaryRequest } from '../../src/features/assistant/dictionaryRequest';
import { fixtureDictionary } from '../engines/fixtures';

const CASES = [
  {
    id: 'transcript-reader',
    locale: 'zh-Hans',
    place: 'app',
    page: 'reader',
    topic: '阅读器',
    question: '我有一小段中文采访稿。想边看稿边点词看释义，该在哪儿粘贴？先给我方法，别切换。',
    followup: '好，现在帮我打开刚才推荐的那个页面。',
    grounded: '在阅读器粘贴采访稿，然后点词查看释义。',
    how: /(?=.*(?:粘贴|贴上))(?=.*(?:点词|点击|点一个词))/s,
    confirmed: '已打开阅读器。',
    report: /阅读器|閱讀器|打开|打開/,
  },
  {
    id: 'trace-pitch',
    locale: 'en',
    place: 'app',
    page: 'tones',
    topic: 'tone pitch',
    question:
      'Can I see the pitch from a speaking drill after I record it? Tell me where, and keep this page open.',
    followup: 'Please take me to the page with that chart now.',
    grounded:
      'Use Tone practice. Set your voice range and do a speaking drill to see your recorded pitch.',
    how: /(?=.*\b(?:tone|tones)\b)(?=.*pitch)/is,
    confirmed: 'I opened Tone practice.',
    report: /open|tone/i,
  },
  {
    id: 'preview-move',
    locale: 'zh-Hant',
    place: 'mcp',
    page: 'backup',
    topic: '備份',
    question: '我有個舊備份檔，想匯入之前睇吓有乜會改。喺邊度搵到預覽？只需要講步驟。',
    followup: '唔好再查，淨係講多一次可以點睇預覽。',
    grounded: '喺備份頁揀匯入備份，先睇預覽列出嘅變更。',
    how: /(?=.*(?:匯入|導入))(?=.*預覽)/s,
    confirmed: '喺備份頁揀匯入備份，就可以先睇預覽。',
    report: /預覽/,
  },
] as const satisfies readonly {
  id: string;
  locale: 'en' | 'zh-Hans' | 'zh-Hant';
  place: 'app' | 'mcp';
  page: PageName;
  topic: string;
  question: string;
  followup: string;
  grounded: string;
  how: RegExp;
  confirmed: string;
  report: RegExp;
}[];

type GuideCase = (typeof CASES)[number];

async function exercise(test: GuideCase, client: ChatProvider) {
  const database = new LearnDatabase(`localized-guide-${test.id}`);
  try {
    const track = test.locale === 'zh-Hant' ? 'cantonese' : 'mandarin';
    const script = test.locale === 'zh-Hant' ? 'traditional' : 'simplified';
    let page = '/learn';
    const visited: string[] = [];
    const ctx: ToolContext = {
      database,
      dictionary: () => Promise.resolve(fixtureDictionary()),
      settings: () => ({ track, script }),
      now: () => Date.UTC(2026, 11, 15),
      currentPath: () => page,
      source: test.place === 'app' ? 'assistant' : 'mcp',
      ...(test.place === 'app'
        ? {
            navigate: (path: string) => {
              page = path;
              visited.push(path);
            },
          }
        : {}),
    };
    const tools = toolDefinitions(test.place, test.place === 'app' ? toolsOff(DEFAULT_AI) : []);
    const system = systemPrompt({ place: test.place, track, script, locale: test.locale });
    const history: ChatMessage[] = [];
    const read = async (question: string, expected: readonly string[], content: RegExp) => {
      const route = test.place === 'app' ? dictionaryRequest(question, tools) : undefined;
      const user =
        route || test.place === 'mcp' ? question : withState(question, await stateCard(ctx, page));
      const calls: string[] = [];
      const effect: string[] = [];
      let requests = 0;
      let tokens = 0;
      const start = performance.now();
      const turn = await runTurn({
        provider: {
          label: client.label,
          async chat(request) {
            requests += 1;
            const reply = await client.chat(request);
            calls.push(...reply.toolCalls.map(({ name }) => name));
            tokens += reply.usage?.completion ?? 0;
            return reply;
          },
        },
        ctx,
        system: route ? system + '\n' + route.system : system,
        history: [...history, { role: 'user', content: user }],
        tools: route?.tools ?? tools,
        temperature: 0,
        context: 8192,
        onTool: ({ call, outcome }) => {
          if (!outcome.ok) return;
          if (call.name === 'app_guide') {
            const result = outcome.result as { pages: { page: string }[] };
            if (result.pages[0]?.page !== test.page) return;
          }
          effect.push(call.name);
        },
      });
      history.push({ role: 'user', content: question }, ...turn.added);
      const ordered =
        JSON.stringify(calls) === JSON.stringify(expected) &&
        JSON.stringify(effect) === JSON.stringify(expected);
      const answered = content.test(turn.reply.normalize('NFC'));
      const state = expected.includes('navigate')
        ? visited.length === 1 && visited[0] === PAGES[test.page]
        : visited.length === 0 && page === '/learn';
      const readOnly = (await database.cards.count()) === 0 && (await database.notes.count()) === 0;
      return {
        pass:
          ordered &&
          answered &&
          state &&
          readOnly &&
          !turn.fallback &&
          turn.final.finish === 'stop',
        calls,
        effect,
        state,
        readOnly,
        requests,
        tokens,
        ms: Math.round(performance.now() - start),
        reply: turn.reply,
      };
    };
    return {
      id: test.id,
      locale: test.locale,
      place: test.place,
      guidance: await read(test.question, ['app_guide'], test.how),
      followup: await read(test.followup, test.place === 'app' ? ['navigate'] : [], test.report),
    };
  } finally {
    await database.delete();
  }
}

it('grades grounded guidance and distinguishes opening a page from explaining it', async () => {
  for (const test of CASES) {
    const chosen = [
      {
        content: '',
        call: { name: 'app_guide', arguments: JSON.stringify({ topic: test.topic }) },
      },
      { content: test.grounded },
      ...(test.place === 'app'
        ? [
            {
              content: '',
              call: { name: 'navigate', arguments: JSON.stringify({ page: test.page }) },
            },
          ]
        : []),
      { content: test.confirmed },
    ];
    const model: ChatProvider = {
      label: 'Scripted guide verification',
      chat() {
        const next = chosen.shift();
        if (!next) throw new Error('Unexpected guide request');
        return Promise.resolve({
          content: next.content,
          reasoning: '',
          toolCalls: next.call ? [{ id: 'guide-' + String(chosen.length), ...next.call }] : [],
          usage: null,
          finish: next.call ? 'tool_calls' : 'stop',
          ms: 0,
        });
      },
    };
    const result = await exercise(test, model);
    expect(result.guidance, test.id).toMatchObject({ pass: true, requests: 2 });
    expect(result.followup, test.id).toMatchObject({
      pass: true,
      requests: test.place === 'app' ? 2 : 1,
    });
    expect(chosen).toEqual([]);
  }
});

const url = process.env['MO_LOCAL_GUIDE_URL'];
it.skipIf(!url)(
  'compares real localized guide decisions and follow-ups',
  async () => {
    const out = process.env['MO_LOCAL_GUIDE_OUT'];
    if (!out || !url) throw new Error('Missing localized guide output or endpoint');
    const provider = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const rows = [];
    for (const test of CASES) rows.push(await exercise(test, provider));
    await writeFile(out, JSON.stringify({ context: 8192, rows }, null, 2) + '\n');
  },
  180_000,
);
