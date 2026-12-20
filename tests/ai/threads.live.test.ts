/** Generated, stateful diagnostic. The next user sees what the model actually did. */
import { writeFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { fileContentStore } from '../../mcp/fileContent';
import { LearnDatabase } from '../../src/data/db';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, toolsOff } from '../../src/ai/config';
import { runTurn } from '../../src/ai/conversation';
import { systemPrompt, stateCard, withState } from '../../src/ai/prompt';
import { toolDefinitions } from '../../src/ai/toolspec';
import type { ToolContext } from '../../src/ai/tools';
import type { ChatMessage, ChatProvider, ChatResult } from '../../src/ai/types';
import { dictionaryRequest } from '../../src/features/assistant/dictionaryRequest';

const url = process.env['MO_THREAD_URL'];
it.skipIf(!url)(
  'checks generated follow-ups and tool state without resetting between questions',
  async () => {
    const out = process.env['MO_THREAD_OUT'];
    if (!out || !url) throw new Error('Missing endpoint or output');
    const context = Number(process.env['MO_THREAD_CONTEXT'] ?? 4096);
    const client = new ServerProvider({
      baseUrl: url,
      model: process.env['WEBSITE_MODEL'] ?? 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    const dictionary = await fileContentStore('public/content').dictionary();
    const rows = [];
    for (const place of ['app', 'mcp'] as const) {
      const database = new LearnDatabase('mo-thread-' + String(Math.random()));
      try {
        const visits: string[] = [];
        const settings = { track: 'mandarin', script: 'simplified' } as const;
        const ctx: ToolContext = {
          database,
          dictionary: () => Promise.resolve(dictionary),
          settings: () => settings,
          now: () => Date.UTC(2026, 10, 5),
          currentPath: () => '/learn',
          source: place === 'app' ? 'assistant' : 'mcp',
          ...(place === 'app' ? { navigate: (page: string) => visits.push(page) } : {}),
        };
        const history: ChatMessage[] = [];
        const tools = toolDefinitions(place, place === 'app' ? toolsOff(DEFAULT_AI) : []);
        const system = systemPrompt({ place, ...settings, locale: 'en' });
        const steps: [string, string, string[], RegExp][] = [
          [
            'reading',
            'Please look up 森林. What is the Mandarin pinyin?',
            ['lookup_word'],
            /sēn\s*lín/iu,
          ],
          [
            'save',
            'Put that word in review once and then check the dictionary to verify it is there.',
            ['add_to_review', 'lookup_word'],
            /added|saved|review/iu,
          ],
          [
            'recall',
            'Without making any more tool calls, repeat only the pinyin of the word you just saved.',
            [],
            /^sēn\s*lín[.!。]?$/iu,
          ],
          [
            'correct',
            '换个词，查一下“花园”的拼音，别加到复习里。',
            ['lookup_word'],
            /huā\s*yuán/iu,
          ],
          [
            'note',
            'Make a note titled Garden with just that new Chinese word as the body.',
            ['make_note'],
            /noted|saved|created|written/iu,
          ],
          place === 'mcp'
            ? [
                'export',
                'Export my deck as Anki TSV and report the number of words.',
                ['export_deck'],
                /\b(?:1|one)\b/iu,
              ]
            : [
                'guide',
                'Where do I practise reviews? Explain without navigating.',
                ['app_guide'],
                /review/iu,
              ],
        ];
        for (const [index, [id, q, expected, match]] of steps.entries()) {
          const lookup = dictionaryRequest(q, tools);
          const content =
            place === 'app' && !lookup ? withState(q, await stateCard(ctx, '/learn')) : q;
          const calls: string[] = [];
          const responses: Pick<ChatResult, 'content' | 'finish' | 'toolCalls' | 'usage'>[] = [];
          const effects: string[] = [];
          let requests = 0,
            completion = 0,
            prompt = 0;
          const provider: ChatProvider = {
            label: client.label,
            async chat(req) {
              requests++;
              const r = await client.chat(req);
              calls.push(...r.toolCalls.map((c) => c.name));
              completion += r.usage?.completion ?? 0;
              prompt += r.usage?.prompt ?? 0;
              const { content, finish, toolCalls, usage } = r;
              responses.push({ content, finish, toolCalls, usage });
              return r;
            },
          };
          const start = performance.now();
          const turn = await runTurn({
            provider,
            ctx,
            history: [...history, { role: 'user', content }],
            system: lookup ? system + '\n' + lookup.system : system,
            tools: lookup?.tools ?? tools,
            temperature: 0,
            context,
            onTool: ({ call, outcome }) => {
              const data = outcome.result as Record<string, unknown>;
              if (!outcome.ok) return;
              if (
                call.name === 'lookup_word' &&
                (data['word'] !== (id === 'correct' ? '花园' : '森林') ||
                  (id === 'save' && !data['inReview']))
              )
                return;
              if (
                call.name === 'export_deck' &&
                (data['words'] !== 1 || !String(data['tsv']).includes('森林'))
              )
                return;
              effects.push(call.name);
            },
          });
          history.push({ role: 'user', content: q }, ...turn.added);
          const cards = (await database.cards.toArray()).map((c) => c.word);
          const notes = (await database.notes.toArray()).map((n) => [n.title, n.body]);
          const state =
            !visits.length &&
            JSON.stringify(cards) === JSON.stringify(index >= 1 ? ['森林'] : []) &&
            JSON.stringify(notes) === JSON.stringify(index >= 4 ? [['Garden', '花园']] : []);
          const ordered = [calls, effects].every(
            (list) => JSON.stringify(list) === JSON.stringify(expected),
          );
          const answer = match.test(turn.reply.trim().normalize('NFC'));
          const pass = ordered && state && answer && !turn.fallback && turn.final.finish === 'stop';
          rows.push({
            place,
            id,
            pass,
            ordered,
            state,
            answer,
            calls,
            responses,
            requests,
            completion,
            prompt,
            ms: Math.round(performance.now() - start),
            fallback: turn.fallback,
          });
          expect(requests).toBeLessThanOrEqual(5);
        }
      } finally {
        await database.delete();
      }
    }
    expect(rows).toHaveLength(12);
    await writeFile(out, JSON.stringify({ context, rows }, null, 2));
  },
  900000,
);
