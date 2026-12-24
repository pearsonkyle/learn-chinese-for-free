import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { ServerProvider } from '../../src/ai/client';
import { runTurn } from '../../src/ai/conversation';
import { systemPrompt, type PromptOptions } from '../../src/ai/prompt';
import { runTool, type ToolContext, type ToolOutcome } from '../../src/ai/tools';
import { toolDefinitions, type ToolName } from '../../src/ai/toolspec';
import type { ChatProvider, ToolCall } from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { newCardRow } from '../../src/engines/srs/srs';
import { fixtureDictionary } from '../engines/fixtures';

const endpoint = process.env['MO_TOOL_COMPLETION_URL'];
const output = process.env['MO_TOOL_COMPLETION_OUT'];
const now = Date.UTC(2026, 11, 12, 9);
const learners = ['工作', '银行'];

type Case = {
  id: string;
  locale: PromptOptions['locale'];
  place: PromptOptions['place'];
  question: string;
  tool: ToolName;
  args: Record<string, unknown>;
  resultKey: string;
};

// Independent prompts, synthetic study state and actual production tool receipts.
const cases: readonly Case[] = [
  {
    id: 'write-her',
    locale: 'zh-Hans',
    place: 'app',
    question: '请直接打开「她」的书写练习，我想现在写这个字。',
    tool: 'navigate',
    args: { page: 'write', word: '她' },
    resultKey: 'opened',
  },
  {
    id: 'begin-course',
    locale: 'en',
    place: 'app',
    question: 'I have time to study now. Start the next course lesson on screen for me.',
    tool: 'open_lesson',
    args: {},
    resultKey: 'opened',
  },
  {
    id: 'recommend-course',
    locale: 'zh-Hans',
    place: 'app',
    question: '我今天有十分钟学习，告诉我接下来该学哪一课，暂时别打开课程。',
    tool: 'next_step',
    args: {},
    resultKey: 'nextLesson',
  },
  {
    id: 'inspect-bank-sentence',
    locale: 'zh-Hans',
    place: 'mcp',
    question: '帮我检查「我们在银行工作」的词语，先别改写，也别加入复习。',
    tool: 'check_sentence',
    args: { sentence: '我们在银行工作' },
    resultKey: 'sentence',
  },
  {
    id: 'taxi-dialogue',
    locale: 'zh-Hant',
    place: 'app',
    question: '唔該直接開搭的士嗰個廣東話口語情景，我想練習。',
    tool: 'start_talk',
    args: { id: 'taxi-hk' },
    resultKey: 'opened',
  },
  {
    id: 'hidden-answer-quiz',
    locale: 'en',
    place: 'mcp',
    question:
      'Test me on just one word from my studied list. Ask the question, then wait for my answer without revealing the solution.',
    tool: 'quiz_me',
    args: { count: 1 },
    resultKey: 'ask',
  },
  {
    id: 'match-work-coffee',
    locale: 'zh-Hans',
    place: 'app',
    question: '用「工作」和「咖啡」做一个词语与意思配对的练习，我要在聊天里直接玩。',
    tool: 'make_practice',
    args: { kind: 'match', words: ['工作', '咖啡'] },
    resultKey: 'shown',
  },
  {
    id: 'export-study-list',
    locale: 'en',
    place: 'mcp',
    question:
      'Generate my Anki import TSV now from my review list. Please leave the existing cards as they are.',
    tool: 'export_deck',
    args: {},
    resultKey: 'words',
  },
];

function matchesArguments(call: ToolCall, expected: Record<string, unknown>): boolean {
  try {
    const actual = JSON.parse(call.arguments) as Record<string, unknown>;
    return Object.entries(expected).every(([key, value]) => {
      if (key === 'words' && Array.isArray(value) && Array.isArray(actual[key])) {
        return (
          JSON.stringify(value.map(String).sort()) ===
          JSON.stringify(actual[key].map(String).sort())
        );
      }
      return JSON.stringify(actual[key]) === JSON.stringify(value);
    });
  } catch {
    return false;
  }
}

async function context(test: Case) {
  const database = new LearnDatabase(`tool-completion-${test.id}-${crypto.randomUUID()}`);
  const dictionary = fixtureDictionary();
  const track = test.locale === 'zh-Hant' ? 'cantonese' : 'mandarin';
  const script: PromptOptions['script'] = track === 'cantonese' ? 'traditional' : 'simplified';
  const visits: string[] = [];
  await database.cards.bulkPut(
    learners.map((word, index) => ({
      ...newCardRow({ word, face: 'recognise', lang: 'zh-Hans', decks: ['hsk1'] }, now),
      state: 2,
      stability: 12,
      due: now,
      reps: 4,
      lapses: index,
      lastReview: now,
    })),
  );
  const ctx: ToolContext = {
    database,
    dictionary: () => Promise.resolve(dictionary),
    settings: () => ({ track, script }),
    now: () => now,
    source: test.place === 'app' ? 'assistant' : 'mcp',
    ...(test.place === 'app'
      ? { navigate: (path: string) => visits.push(path), currentPath: () => '/learn' }
      : {}),
  };
  return { database, ctx, visits, track, script };
}

async function expected(test: Case) {
  const fixture = await context(test);
  try {
    const outcome = await runTool(test.tool, JSON.stringify(test.args), fixture.ctx);
    expect(outcome.ok, test.id).toBe(true);
    expect(outcome.result, test.id).toHaveProperty(test.resultKey);
    return { outcome, visits: fixture.visits };
  } finally {
    await fixture.database.delete();
  }
}

it('held-out tool completion fixtures have real, successful receipts', async () => {
  for (const test of cases) await expected(test);
});

it.skipIf(!endpoint || !output)(
  'captures held-out tool completion and stopping for a local model',
  async () => {
    if (!endpoint || !output) throw new Error('Missing local model endpoint or output');
    const server = new ServerProvider({
      baseUrl: endpoint,
      model: process.env['MO_TOOL_COMPLETION_MODEL'] ?? 'gemma',
      extraBody: {
        chat_template_kwargs: { enable_thinking: false },
        seed: 42,
        cache_prompt: false,
      },
    });
    const rows: object[] = [];
    for (const test of cases) {
      const reference = await expected(test);
      const fixture = await context(test);
      const requested: ToolCall[] = [];
      const events: { call: ToolCall; outcome: ToolOutcome }[] = [];
      const provider: ChatProvider = {
        label: server.label,
        async chat(request) {
          const response = await server.chat(request);
          requested.push(...response.toolCalls);
          return response;
        },
      };
      try {
        const before = await fixture.database.cards.toArray();
        const turn = await runTurn({
          provider,
          system: systemPrompt({
            locale: test.locale,
            place: test.place,
            track: fixture.track,
            script: fixture.script,
          }),
          history: [{ role: 'user', content: test.question }],
          tools: toolDefinitions(test.place, ['make_playground']),
          ctx: fixture.ctx,
          context: 8192,
          temperature: 0,
          onTool: (event) => events.push(event),
        });
        const actual = events[0]?.outcome.result as Record<string, unknown> | undefined;
        const target = reference.outcome.result as Record<string, unknown>;
        const correctEffect =
          JSON.stringify(actual?.[test.resultKey]) === JSON.stringify(target[test.resultKey]) &&
          JSON.stringify(fixture.visits) === JSON.stringify(reference.visits) &&
          JSON.stringify(await fixture.database.cards.toArray()) === JSON.stringify(before) &&
          (await fixture.database.notes.count()) === 0;
        const correctTool =
          requested.length === 1 &&
          events.length === 1 &&
          requested[0]?.name === test.tool &&
          events[0]?.call.name === test.tool &&
          events[0].outcome.ok &&
          matchesArguments(events[0].call, test.args);
        const stopped =
          turn.final.finish === 'stop' && turn.final.toolCalls.length === 0 && !turn.fallback;
        rows.push({
          id: test.id,
          locale: test.locale,
          place: test.place,
          question: test.question,
          expectedTool: test.tool,
          expectedArgs: test.args,
          expectedReceipt: reference.outcome.result,
          expectedVisits: reference.visits,
          requested,
          events,
          visits: fixture.visits,
          reply: turn.reply,
          correctTool,
          correctEffect,
          stopped,
          completedByApp: turn.completedByApp ?? null,
          passed: correctTool && correctEffect && stopped,
        });
      } finally {
        await fixture.database.delete();
      }
      await writeFile(output, JSON.stringify(rows, null, 2) + '\n');
    }
    expect(rows).toHaveLength(cases.length);
  },
  1_200_000,
);
