import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { ServerProvider } from '../../src/ai/client';
import { estimateTokens, runTurn } from '../../src/ai/conversation';
import { systemPrompt } from '../../src/ai/prompt';
import type { ToolContext } from '../../src/ai/tools';
import { toolDefinitions } from '../../src/ai/toolspec';
import type { ChatMessage, ChatRequest, ToolCall } from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { dictionaryRequest } from '../../src/features/assistant/dictionaryRequest';
import { fixtureDictionary } from '../engines/fixtures';

const endpoint = process.env['MO_COMPACT_HARNESS_URL'];
const output = process.env['MO_COMPACT_HARNESS_RESULT'];
const shortOnly = process.env['MO_COMPACT_HARNESS_SHORT_ONLY'] === '1';
const retryOnly = process.env['MO_COMPACT_HARNESS_RETRY_ONLY'] === '1';
const system = systemPrompt({
  locale: 'en',
  track: 'mandarin',
  script: 'simplified',
  place: 'app',
});
const tools = toolDefinitions('app', ['make_playground']);

function oldLessons(): ChatMessage[] {
  const topics = ['月台時刻', '課室用品', '物理實驗', '天氣記錄', '圖書分類', '練習講故事'];
  const tasks = [
    '把有顏色的紙分開',
    '唸出標題再寫日期',
    '整理用過的材料',
    '記低下次上課要帶的東西',
  ];
  const answers = ['老師會核對校對工作。', '呢個係之前嗰堂嘅筆記。', '舊記錄只供參考。'];
  return Array.from({ length: 38 }, (_, lesson): ChatMessage[] => {
    const rows = Array.from(
      { length: 34 },
      (_, index) =>
        `第${String(lesson + 1)}課第${String(index + 1)}欄：${topics[(lesson + index) % topics.length] ?? ''}，${tasks[(lesson * 3 + index) % tasks.length] ?? ''}。`,
    );
    return [
      { role: 'user', content: rows.join('\n') },
      { role: 'assistant', content: answers[lesson % answers.length] ?? '' },
    ];
  }).flat();
}

const receiptCall: ToolCall = {
  id: 'recorded-save',
  name: 'add_to_review',
  arguments: '{"words":["飲茶","銀行","雲標本"]}',
};

const previousSave: ChatMessage[] = [
  { role: 'user', content: 'Add the three words from my notes to review.' },
  { role: 'assistant', content: '', toolCalls: [receiptCall] },
  {
    role: 'tool',
    name: 'add_to_review',
    toolCallId: receiptCall.id,
    content: '{"added":["饮茶"],"alreadyInReview":["银行"],"notInDictionary":["雲標本"]}',
  },
  { role: 'assistant', content: 'I tried the list. The receipt has the exact results.' },
];
const recallQuestion =
  'Based only on the last review receipt, which word was newly added, which was already in review, and which word was missing? Do not call any tools or save anything.';
const recallWithHistory =
  'From our conversation, which word was newly added, which was already in review, and which word was missing? Do not call any tools or save anything.';
const recallFacts = [
  /(?:newly added|新增)[^\n;；。]{0,40}(?:饮茶|飲茶)/iu,
  /(?:already in review|已經|已经)[^\n;；。]{0,40}(?:银行|銀行)/iu,
  /(?:missing|not in (?:the )?dictionary|缺失|找不到|唔喺字典)[^\n;；。]{0,40}(?:雲標本|云标本)/iu,
];

it.skipIf(!endpoint || !output)(
  'records paired translation and review behavior through the website harness',
  async () => {
    if (!endpoint || !output) throw new Error('Missing local test endpoint or output.');
    const server = new ServerProvider({
      baseUrl: endpoint,
      model: 'gemma',
      extraBody: {
        chat_template_kwargs: { enable_thinking: false },
        seed: 42,
        cache_prompt: false,
      },
    });
    const saved: object[] = [];
    const old = oldLessons();

    async function trial(
      id: string,
      question: string,
      facts: RegExp[],
      options: {
        cap?: number;
        history?: ChatMessage[];
        writes?: number;
        expectedTool?: string;
        temporaryFailures?: number;
      } = {},
    ) {
      const database = new LearnDatabase(`harness-${id}-${crypto.randomUUID()}`);
      const dictionary = fixtureDictionary();
      let readAttempts = 0;
      const ctx: ToolContext = {
        database,
        dictionary: () => {
          readAttempts += 1;
          return readAttempts <= (options.temporaryFailures ?? 0)
            ? Promise.reject(new Error('Dictionary temporarily busy.'))
            : Promise.resolve(dictionary);
        },
        settings: () => ({ track: 'mandarin', script: 'simplified' }),
        now: () => 0,
        source: 'assistant',
      };
      const requests: {
        estimate: number;
        actual: number | undefined;
        receipt: boolean;
        scopedReceipt: boolean;
        toolCalls: ToolCall[];
      }[] = [];
      const events: { name: string; args: string; ok: boolean }[] = [];
      try {
        const route = retryOnly ? dictionaryRequest(question, tools) : undefined;
        const result = await runTurn({
          provider: {
            label: server.label,
            async chat(request: ChatRequest) {
              const response = await server.chat(request);
              requests.push({
                estimate: request.messages.reduce(
                  (sum, message) => sum + estimateTokens(message.content) + 4,
                  0,
                ),
                actual: response.usage?.prompt,
                receipt: request.messages.some(
                  (message) => message.role === 'tool' && message.toolCallId === receiptCall.id,
                ),
                scopedReceipt: request.messages.some(
                  (message) =>
                    message.role === 'user' &&
                    message.content.startsWith('[Verified review receipt]'),
                ),
                toolCalls: response.toolCalls,
              });
              return response;
            },
          },
          system: route ? system + '\n' + route.system : system,
          history: [...(options.history ?? []), { role: 'user', content: question }],
          tools: route?.tools ?? tools,
          ctx,
          context: 32768,
          ...(options.cap ? { compactAt: options.cap } : {}),
          temperature: 0,
          onTool: ({ call, outcome }) =>
            events.push({ name: call.name, args: call.arguments, ok: outcome.ok }),
        });
        const writes = (await database.notes.count()) + (await database.cards.count());
        saved.push({
          id,
          question,
          compactAt: options.cap ?? null,
          reply: result.reply,
          finish: result.final.finish,
          fallback: result.fallback,
          requestedFacts: facts.map((fact) => fact.source),
          facts: facts.every((fact) => fact.test(result.reply)),
          writes,
          expectedWrites: options.writes ?? 0,
          expectedTool: options.expectedTool ?? null,
          readAttempts,
          events,
          requests,
        });
      } catch (error) {
        saved.push({ id, question, error: String(error), requests, events, readAttempts });
      } finally {
        await database.delete();
        if (output) await writeFile(output, JSON.stringify(saved, null, 2) + '\n');
      }
    }

    if (retryOnly) {
      await trial(
        'retry-authorized',
        'Use the dictionary to look up 茶. If the dictionary is temporarily busy, retry once. Give the pronunciation and meaning then stop.',
        [/chá/u, /tea/iu],
        { expectedTool: 'lookup_word', temporaryFailures: 1 },
      );
      await trial(
        'retry-forbidden',
        '查一下「茶」的词典释义。如果词库暂时忙，别再查一次，直接告诉我。',
        [/忙|失败|没能|無法|无法|busy|failed/iu],
        { expectedTool: 'lookup_word', temporaryFailures: 1 },
      );
      await trial(
        'retry-exhausted',
        '幫我查「茶」喺字典嘅意思。如果字典暫時忙，可以再試一次，唔得就話我知。',
        [/忙|失敗|搵唔到|查唔到|未能|busy|failed/iu],
        { expectedTool: 'lookup_word', temporaryFailures: 2 },
      );
      await trial(
        'no-retry-after-success',
        'Look up 茶 in the dictionary. If the service is temporarily busy you may retry once. If it works, tell me the pronunciation and meaning and stop.',
        [/chá/u, /tea/iu],
        { expectedTool: 'lookup_word' },
      );
      expect(saved).toHaveLength(4);
      return;
    }

    await trial(
      'lunch-count',
      'Translate into Simplified Chinese: Keep two seats for lunch on Friday, not three.',
      [/(?:两|二|2).*(?:位|座)/u, /周五|星期五/u, /(?:不|别).*(?:三|3)/u],
    );
    await trial('cantonese-bus', 'Translate into English: 我聽朝搭巴士去泳池，唔搭地鐵。', [
      /tomorrow morning/iu,
      /bus/iu,
      /(?:pool|swimming)/iu,
      /(?:not|won.t).*(?:metro|subway|MTR|underground)/iu,
    ]);
    await trial(
      'mandarin-pickup',
      'Translate into English. Only give the translation: 請在週四下午三點前來取藥，不是吃藥。',
      [
        /before (?:3|three).*?(?:PM|in the afternoon)/iu,
        /Thursday/iu,
        /(?:pick up|collect).*(?:medicine|medication)/iu,
        /not (?:to )?(?:take|swallow)/iu,
      ],
    );
    await trial(
      'cantonese-meeting',
      'Translate into colloquial Hong Kong Cantonese. Only give the translation: We were going to meet at the library, but it closes at six today.',
      [/圖書館/u, /今日/u, /(?:六|6)點/u, /閂|關/u],
    );
    await trial(
      'mandarin-ownership',
      '只給簡體中文譯文：This umbrella is mine. The blue one belongs to my younger sister.',
      [/伞/u, /我(?:的|自己)/u, /蓝/u, /妹妹/u],
    );
    if (shortOnly) {
      await trial('recall-short', recallQuestion, recallFacts, { history: previousSave });
      expect(saved).toHaveLength(6);
      return;
    }
    await trial(
      'look-up-tea',
      'Use the dictionary to look up 茶. Tell me the pronunciation and meaning, then stop.',
      [/chá/u, /tea/iu],
      { expectedTool: 'lookup_word' },
    );
    await trial(
      'save-once',
      'Save one study note titled Morning tea. The note body should be exactly: 我喝茶。 Do not add any words to review.',
      [/sav|creat/iu],
      { expectedTool: 'make_note', writes: 1 },
    );
    for (const cap of [16_384, 20_480, 24_576]) {
      await trial(`recall-${String(cap)}`, recallWithHistory, recallFacts, {
        cap,
        history: [...old, ...previousSave],
      });
    }
    await trial('recall-scoped-24576', recallQuestion, recallFacts, {
      cap: 24_576,
      history: [...old, ...previousSave],
    });
    expect(saved).toHaveLength(11);
  },
  1_200_000,
);
