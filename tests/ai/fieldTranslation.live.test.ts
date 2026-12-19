// @vitest-environment node
/** Offline, opt-in serial decoder diagnostic. Input contains no expected answers. */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ServerProvider } from '../../src/ai/client';
import { runTurn } from '../../src/ai/conversation';
import { translationRequest, selectTranslation } from '../../src/ai/translationRequest';
import type { ChatProvider, ChatResult } from '../../src/ai/types';
import type { ToolContext } from '../../src/ai/tools';

const { MO_FIELD_PORT: port, MO_FIELD_INPUT: input, MO_FIELD_TRACE: out } = process.env;
it.skipIf(!port || !input || !out)(
  'translates one selected field with no app tools or history',
  async () => {
    if (!input || !out || !port || !/^\d{1,5}$/.test(port)) throw Error('Incomplete field study');
    const rows = JSON.parse(readFileSync(input, 'utf8')) as { text: string; budget: number }[];
    expect(rows.length).toBeGreaterThan(0);
    writeFileSync(out, '', { flag: 'wx' });
    const server = new ServerProvider({
      baseUrl: 'http://127.0.0.1:' + port + '/v1',
      model: 'local',
      extraBody: { chat_template_kwargs: { enable_thinking: false }, seed: 42 },
    });
    for (const [index, row] of rows.entries()) {
      const calls: { messages: string[]; maxTokens: number | undefined; result: ChatResult }[] = [];
      const provider: ChatProvider = {
        label: server.label,
        async chat(request) {
          expect(request.tools?.length ?? 0).toBe(0);
          expect(request.temperature).toBe(0);
          expect(request.messages.map((m) => m.role)).toEqual(['system', 'user']);
          expect(calls.length).toBeLessThan(2);
          const result = await server.chat(request);
          calls.push({
            messages: request.messages.map((m) => m.content),
            maxTokens: request.maxTokens,
            result,
          });
          return result;
        },
      };
      const start = performance.now();
      const original = translationRequest(row.text);
      if (!original?.selection) throw Error('Expected a structured document at ' + String(index));
      const signal = AbortSignal.timeout(120000);
      const route = await selectTranslation(original, provider, signal);
      let answer: string | null = null;
      if (route) {
        expect(original.selection.fields.map((f) => f.value)).toContain(route.source);
        const turn = await runTurn({
          provider,
          system: route.system,
          history: [{ role: 'user', content: route.source }],
          temperature: 0,
          tools: [],
          signal,
          context: row.budget,
          ctx: {} as ToolContext,
        });
        if (!turn.fallback) answer = turn.reply;
      }
      const seconds = (performance.now() - start) / 1000;
      appendFileSync(out, JSON.stringify({ index, calls, answer, seconds }) + '\n');
    }
  },
  3600000,
);
