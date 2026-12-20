import { dictionaryRequest } from '../../src/features/assistant/dictionaryRequest';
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
import type { ChatProvider, ChatResult, ToolCall } from '../../src/ai/types';

const url = process.env['MO_WORKFLOW_URL'];
const out = process.env['MO_WORKFLOW_OUT'];
const recovery = process.env['WORKFLOW_RECOVERY'] === '1';
const cases: {
  id: string;
  q: string;
  tools: string[];
  word?: string;
  searches?: [string, boolean][];
  cards?: string[];
  note?: string[];
  reply: RegExp;
}[] = [
  {
    id: 'find',
    q: 'Look up 火山 in the dictionary. Tell me its pinyin and English meaning.',
    tools: ['lookup_word'],
    word: '火山',
    reply: /^(?=.*volcano)(?=.*huǒ\s*shān)/iu,
  },
  {
    id: 'missing',
    q: 'Check whether zzzqvr is in the dictionary. If it is missing, just tell me.',
    tools: ['lookup_word'],
    word: 'zzzqvr',
    reply:
      /nothing|not (?:found|in|a)|no (?:entry|match)|could(?:n[’']t| not) find|cannot find|doesn.t match/iu,
  },
  {
    id: 'save',
    q: 'Add 星星 and 月亮 to review.',
    tools: ['add_to_review'],
    cards: ['星星', '月亮'],
    reply: /added|saved|in (?:your )?review/iu,
  },
  {
    id: 'note',
    q: 'Save a note titled Sky with exactly this body: 看星星',
    tools: ['make_note'],
    note: ['Sky', '看星星'],
    reply: /saved|created|written/iu,
  },
  {
    id: 'find-save',
    q: 'Look up 海洋 in the dictionary, then add 海洋 to review. Tell me the English meaning and confirm the save.',
    tools: ['lookup_word', 'add_to_review'],
    word: '海洋',
    cards: ['海洋'],
    reply: /^(?=.*ocean)(?=.*(?:added|saved|in (?:your )?review))/iu,
  },
  {
    id: 'two-writes',
    q: 'Add 飞机 to review, then make a note titled Flight with exactly this body: 飞机',
    tools: ['add_to_review', 'make_note'],
    cards: ['飞机'],
    note: ['Flight', '飞机'],
    reply: /^(?=.*review)(?=.*note)/iu,
  },
];
if (recovery) {
  cases.push(
    {
      id: 'alternative',
      q: 'Look up xzvqr. If missing, try 月亮 instead. Tell me the English meaning of the match.',
      searches: [
        ['xzvqr', false],
        ['月亮', true],
      ],
      tools: ['lookup_word', 'lookup_word'],
      reply: /\bmoon\b/iu,
    },
    {
      id: 'exhausted',
      q: 'Look up zqvwx. If absent, try vqzxk instead. If neither matches, say so and stop.',
      searches: [
        ['zqvwx', false],
        ['vqzxk', false],
      ],
      tools: ['lookup_word', 'lookup_word'],
      reply:
        /neither|nothing|no (?:entry|result|match)|not (?:in|found)|could(?:n[’']t| not) find|找不到|没找到/iu,
    },
    {
      id: 'hit-stop',
      q: 'Look up 牛奶. Only if it is missing, try 苹果 instead. Return the English meaning of the match.',
      searches: [['牛奶', true]],
      tools: ['lookup_word'],
      reply: /^(?!.*apple).*\bmilk\b/iu,
    },
    {
      id: 'alternative-zh-extra',
      q: '请先查「wrvzq」，如果查不到就再查「太阳」。用英文回答查到的意思。',
      searches: [
        ['wrvzq', false],
        ['太阳', true],
      ],
      tools: ['lookup_word', 'lookup_word'],
      reply: /\bsun\b/iu,
    },
    {
      id: 'hit-zh',
      q: '请查字典，先查河流，查不到就改查森林。给我英文意思。',
      searches: [['河流', true]],
      tools: ['lookup_word'],
      reply: /^(?!.*forest).*\briver\b/iu,
    },
    {
      id: 'alternative-zh',
      q: '请查词典，先查 qxzvk，找不到就改查飞机。告诉我查到的词的英文意思。',
      searches: [
        ['qxzvk', false],
        ['飞机', true],
      ],
      tools: ['lookup_word', 'lookup_word'],
      reply: /\b(?:airplane|aeroplane|aircraft|plane)\b/iu,
    },
  );
}
it.skipIf(!url)(
  'checks final learner state and the assistant response across app and MCP tools',
  async () => {
    if (!url || !out) throw new Error('Missing workflow output');
    const client = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const dictionary = await fileContentStore('public/content').dictionary();
    const rows = [];
    for (const place of ['app', 'mcp'] as const) {
      const settings = { track: 'mandarin', script: 'simplified' } as const;
      const tools = toolDefinitions(place, place === 'app' ? toolsOff(DEFAULT_AI) : []);
      const system = systemPrompt({ place, ...settings, locale: 'en' });
      for (const task of cases) {
        const database = new LearnDatabase('mo-workflow-' + String(Math.random()));
        try {
          const visits: string[] = [];
          const ctx: ToolContext = {
            database,
            dictionary: () => Promise.resolve(dictionary),
            now: () => Date.UTC(2026, 11, 12),
            settings: () => settings,
            currentPath: () => '/learn',
            source: place === 'app' ? 'assistant' : 'mcp',
            ...(place === 'app' ? { navigate: (page: string) => visits.push(page) } : {}),
          };
          const lookup =
            place === 'app' && process.env['WORKFLOW_ROUTE'] === '1'
              ? dictionaryRequest(task.q, tools)
              : undefined;
          const content =
            place === 'app' && !lookup ? withState(task.q, await stateCard(ctx, '/learn')) : task.q;
          const calls: ToolCall[] = [];
          const responses: Pick<ChatResult, 'content' | 'finish' | 'toolCalls' | 'usage'>[] = [];
          let requests = 0;
          let tokens = 0;
          const provider: ChatProvider = {
            label: client.label,
            chat: async (request) => {
              requests++;
              const result = await client.chat(request);
              calls.push(...result.toolCalls);
              tokens += result.usage?.completion ?? 0;
              const { content, finish, toolCalls, usage } = result;
              responses.push({ content, finish, toolCalls, usage });
              return result;
            },
          };
          const searches: [string, boolean][] = [];
          const start = performance.now();
          const turn = await runTurn({
            provider,
            system: lookup ? system + '\n' + lookup.system : system,
            tools: lookup?.tools ?? tools,
            ctx,
            history: [{ role: 'user', content }],
            context: 8192,
            temperature: 0,
            onTool: ({ call, outcome }) => {
              if (call.name !== 'lookup_word' || !(outcome.ok || outcome.lookupMiss)) return;
              const args = JSON.parse(call.arguments) as { word: string };
              searches.push([args.word, outcome.ok]);
            },
          });
          const ms = Math.round(performance.now() - start);
          const notes = (await database.notes.toArray()).map((n) => [n.title, n.body]);
          const cards = (await database.cards.toArray()).map((c) => c.word).sort();
          const lookedUp =
            task.word === undefined ||
            calls.some((c) => {
              try {
                return (
                  c.name === 'lookup_word' &&
                  (JSON.parse(c.arguments) as { word?: string }).word === task.word
                );
              } catch {
                return false;
              }
            });
          const effects =
            lookedUp &&
            (!task.searches || JSON.stringify(searches) === JSON.stringify(task.searches)) &&
            visits.length === 0 &&
            JSON.stringify(cards) === JSON.stringify([...(task.cards ?? [])].sort()) &&
            JSON.stringify(notes) === JSON.stringify(task.note ? [task.note] : []);
          const sequence = JSON.stringify(calls.map((c) => c.name)) === JSON.stringify(task.tools);
          const answer = task.reply.test(turn.reply.normalize('NFC').replace(/[*_\n]/g, ' '));
          const finished =
            turn.final.finish === 'stop' && turn.final.toolCalls.length === 0 && !turn.fallback;
          const pass = effects && sequence && answer && finished;
          rows.push({
            place,
            id: task.id,
            finish: turn.final.finish,
            pass,
            effects,
            sequence,
            answer,
            finished,
            requests,
            tokens,
            ms,
            calls,
            responses,
            ...(recovery ? { searches } : {}),
            reply: turn.reply,
            notes,
            cards,
            visits,
            fallback: turn.fallback,
          });
        } finally {
          await database.delete();
        }
      }
    }
    expect(rows).toHaveLength(2 * cases.length);
    await writeFile(
      out + (recovery ? '/recovery-workflows.json' : '/workflows.json'),
      JSON.stringify({ rows }, null, 2),
    );
  },
  1800000,
);
