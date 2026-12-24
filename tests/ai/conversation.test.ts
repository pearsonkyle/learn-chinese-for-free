import { ReplyAccumulator } from '../../src/ai/stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  estimateTokens,
  fitHistory,
  runTurn,
  unknownChinese,
  type ToolEvent,
} from '../../src/ai/conversation';
import { toolDefinitions } from '../../src/ai/toolspec';
import { withState } from '../../src/ai/prompt';
import type { ToolContext } from '../../src/ai/tools';
import {
  AiError,
  type ChatMessage,
  type ChatProvider,
  type ChatRequest,
  type ChatResult,
  type ToolCall,
} from '../../src/ai/types';
import { LearnDatabase } from '../../src/data/db';
import { fixtureDictionary } from '../engines/fixtures';

type Step = Partial<ChatResult> | Error;

/** Answers each request with the next scripted step, and remembers the requests. */
function scripted(steps: Step[]): ChatProvider & { requests: ChatRequest[] } {
  const requests: ChatRequest[] = [];
  return {
    label: 'script',
    requests,
    chat: (request) => {
      requests.push(request);
      const step = steps.shift() ?? { content: 'Done.' };
      if (step instanceof Error) {
        return Promise.reject(step);
      }
      return Promise.resolve({
        content: '',
        reasoning: '',
        toolCalls: [],
        finish: 'stop',
        usage: { prompt: 10, completion: 5 },
        ms: 1,
        ...step,
      });
    },
  };
}

function call(name: string, args: Record<string, unknown> = {}, id = name): ToolCall {
  return { id, name, arguments: JSON.stringify(args) };
}

let ctx: ToolContext;
let visited: string[];

beforeEach(() => {
  visited = [];
  const dictionary = fixtureDictionary();
  ctx = {
    database: new LearnDatabase(`ai-turn-${String(Math.random())}`),
    dictionary: () => Promise.resolve(dictionary),
    settings: () => ({ track: 'mandarin', script: 'simplified' }),
    now: () => Date.UTC(2026, 11, 12),
    navigate: (path) => visited.push(path),
    currentPath: () => '/',
    source: 'assistant',
  };
});

function turn(provider: ChatProvider, question = '咖啡?', events: ToolEvent[] = []) {
  return runTurn({
    provider,
    system: 'You help.',
    history: [{ role: 'user', content: question }],
    tools: toolDefinitions('app'),
    ctx,
    context: 8192,
    onTool: (event) => events.push(event),
  });
}

describe('runTurn', () => {
  it.each([
    'Show the draft in chat. Do not save anything yet.',
    'Put these words into a draft first; wait for my approval before saving.',
    '先把咖啡列出来让我确认，暂时不要加到复习里。',
    '原文照抄喺對話入面，暫時唔好儲任何嘢。',
    '寫低個清單俾我睇先，唔好加住。',
  ])('keeps an explicit preview free of writes: %s', async (question) => {
    const provider = scripted([
      {
        content: 'Saved!',
        toolCalls: [
          call('make_note', { title: 'Coffee', body: '咖啡' }),
          call('add_to_review', { words: ['咖啡'] }),
        ],
      },
    ]);
    const result = await turn(provider, question);
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).not.toContain('make_note');
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).not.toContain('add_to_review');
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).toContain('lookup_word');
    expect(await ctx.database.notes.count()).toBe(0);
    expect(await ctx.database.cards.count()).toBe(0);
    expect(result.reply).toContain('Nothing was saved');
    expect(JSON.stringify(result.added)).not.toContain('Saved!');

    const approved = scripted([
      { toolCalls: [call('add_to_review', { words: ['咖啡'] })] },
      { content: 'Added 咖啡.' },
    ]);
    await runTurn({
      provider: approved,
      system: 'You help.',
      history: [
        { role: 'user', content: question },
        ...result.added,
        { role: 'user', content: 'Now add 咖啡 to review.' },
      ],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(approved.requests[0]?.tools?.map((tool) => tool.name)).toContain('add_to_review');
    expect(await ctx.database.cards.count()).toBe(1);
  });

  it('keeps saving available when the no-save phrase is quoted as note content', async () => {
    const provider = scripted([
      { toolCalls: [call('make_note', { title: 'Example', body: 'Do not save anything yet.' })] },
      { content: 'Saved.' },
    ]);
    await turn(provider, 'Save a note titled Example with body “Do not save anything yet.”');
    expect(await ctx.database.notes.count()).toBe(1);
  });

  it('allows a read-only lookup during a preview', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: '咖啡 (kāfēi): coffee.' },
    ]);
    const result = await turn(provider, 'Look up 咖啡 for my draft. Do not save anything yet.');
    expect(result.reply).toBe('咖啡 (kāfēi): coffee.');
    expect(result.toolResults[0]).toContain('coffee');
    expect(await ctx.database.cards.count()).toBe(0);
  });

  it.each([
    'Copy the draft to the chat as written. Do not save anything yet.\nReview draft: 咖啡',
    '把下面的草稿原样发在对话里，暂时不要保存任何内容。\n复习草稿：咖啡',
    '原文照抄喺對話入面，暫時唔好儲任何嘢。\n複習草稿：咖啡',
  ])('does not navigate on a chat-only preview: %s', async (question) => {
    const provider = scripted([
      {
        content: 'Opened!',
        toolCalls: [call('navigate', { page: 'learn' }), call('open_lesson')],
      },
    ]);
    const result = await turn(provider, question);
    const names = provider.requests[0]?.tools?.map((tool) => tool.name);
    expect(names).not.toContain('navigate');
    expect(names).not.toContain('open_lesson');
    expect(names).not.toContain('start_talk');
    expect(names).toContain('lookup_word');
    expect(visited).toEqual([]);
    expect(result.reply).toContain('The page was not opened');
    expect(JSON.stringify(result.added)).not.toContain('Opened!');
  });

  it.each([
    'Recommend my next lesson without opening the page.',
    '请告诉我下一课该学什么，暂时别打开课程。',
    '話畀我知下一課學乜，唔好開頁面。',
  ])('keeps a read-only recommendation on the current page: %s', async (question) => {
    const provider = scripted([
      { content: 'Opened!', toolCalls: [call('navigate', { page: 'learn' }), call('open_lesson')] },
    ]);
    const result = await turn(provider, question);
    const names = provider.requests[0]?.tools?.map((tool) => tool.name);
    expect(names).toContain('next_step');
    expect(names).not.toContain('navigate');
    expect(names).not.toContain('open_lesson');
    expect(names).not.toContain('start_talk');
    expect(visited).toEqual([]);
    expect(result.reply).toContain('The page was not opened');
  });

  it('keeps a separately requested navigation action available', async () => {
    const provider = scripted([
      { toolCalls: [call('navigate', { page: 'review' })] },
      { content: 'Review is open.' },
    ]);
    await turn(provider, 'Open review. Do not open a lesson.');
    expect(visited).toEqual(['/review']);
  });

  it('honors an explicit request to answer without tools', async () => {
    const provider = scripted([
      { content: 'Saved!', toolCalls: [call('make_note', { title: 'Coffee', body: '咖啡' })] },
    ]);
    const result = await turn(
      provider,
      'Tell me what we discussed. Do not call any tools or save anything.',
    );
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(await ctx.database.notes.count()).toBe(0);
    expect(result.reply).toContain('No tool actions were run');
    expect(result.rounds).toBe(1);
  });

  it('preserves a separate navigation request during an unsaved preview', async () => {
    const provider = scripted([
      { toolCalls: [call('navigate', { page: 'review' })] },
      { content: 'The review page is open. Draft: 咖啡.' },
    ]);
    await turn(provider, 'Open review. Show the draft in chat. Do not save anything yet.');
    expect(visited).toEqual(['/review']);
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).not.toContain('add_to_review');
  });

  it('blocks changed retries after a storage error and keeps the actual fallback result', async () => {
    const put = vi
      .spyOn(ctx.database.notes, 'put')
      .mockRejectedValueOnce(new Error('private detail'));
    const provider = scripted([
      { toolCalls: [call('make_note', { title: 'Weather', body: '台风' })] },
      {
        toolCalls: [
          call('make_note', { title: 'Weather 2', body: '台风' }, 'retry'),
          call('add_to_review', { words: ['咖啡'] }),
        ],
      },
      { content: 'I saved your note.' },
    ]);
    const onText = vi.fn();
    const result = await runTurn({
      provider,
      system: 'Help.',
      history: [{ role: 'user', content: 'Make a note or save coffee to review if that fails.' }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
      onText,
    });
    expect(put).toHaveBeenCalledTimes(1);
    expect(provider.requests[1]?.onText).toBeUndefined();
    expect(provider.requests[1]?.tools?.some((t) => t.name === 'make_note')).toBe(false);
    expect(result.reply).toContain('couldn’t confirm');
    expect(result.reply).toContain('咖啡');
    expect(await ctx.database.cards.count()).toBe(1);
    expect(result.final.content).toBe(result.reply);
    expect(result.added.at(-1)?.content).toBe(result.reply);
    expect(JSON.stringify(result)).not.toMatch(/private detail|I saved your note/);
  });
  it('allows a corrected note before any write was attempted', async () => {
    const result = await turn(
      scripted([
        { toolCalls: [call('make_note', {})] },
        { toolCalls: [call('make_note', { title: 'Weather', body: '台风' }, 'fixed')] },
        { content: 'Saved.' },
      ]),
    );
    expect(await ctx.database.notes.count()).toBe(1);
    expect(result.reply).toBe('Saved.');
  });

  it('reports a rejected review save even when the model claims success', async () => {
    const provider = scripted([
      { toolCalls: [call('add_to_review', { words: ['zzqvx'] })] },
      { content: 'Saved.' },
    ]);
    const result = await runTurn({
      provider,
      system: 'You help.',
      history: [{ role: 'user', content: 'Add zzqvx to review.' }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
      onText: vi.fn(),
    });
    expect(await ctx.database.cards.count()).toBe(0);
    expect(result.reply).toContain('None of those are dictionary words: zzqvx');
    expect(result.fallback).toBe(true);
    expect(result.final.content).toBe(result.reply);
    expect(result.added.at(-1)?.content).toBe(result.reply);
    expect(provider.requests[0]?.onText).toBeDefined();
    expect(provider.requests[1]?.onText).toBeUndefined();
  });

  it('preserves a failed save receipt when another requested save succeeds', async () => {
    const result = await turn(
      scripted([
        { toolCalls: [call('add_to_review', { words: ['zzqvx'] })] },
        { toolCalls: [call('add_to_review', { words: ['咖啡'] }, 'second')] },
        { content: 'Both words were saved.' },
      ]),
      'Save zzqvx and 咖啡 separately.',
    );
    expect(await ctx.database.cards.count()).toBe(1);
    expect(result.reply).toContain('None of those are dictionary words: zzqvx');
    expect(result.reply).toContain('Added 咖啡 to review.');
    expect(result.reply).not.toContain('Both words were saved');
  });

  it('reports an invalid action when the model never corrects its arguments', async () => {
    const result = await turn(
      scripted([{ toolCalls: [call('make_note', {})] }, { content: 'Saved.' }]),
      'Create a note.',
    );
    expect(await ctx.database.notes.count()).toBe(0);
    expect(result.reply).toContain('Bad arguments');
    expect(result.fallback).toBe(true);
  });
  it('runs the tools the model asks for, then returns its answer', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: '咖啡' })], finish: 'tool_calls' },
      { content: '咖啡 (kāfēi) means coffee.' },
    ]);
    const events: ToolEvent[] = [];
    const result = await turn(provider, '咖啡?', events);
    expect(result.reply).toBe('咖啡 (kāfēi) means coffee.');
    expect(result.fallback).toBe(false);
    expect(result.rounds).toBe(2);
    expect(result.completionTokens).toBe(10);
    expect(events.map((event) => event.call.name)).toEqual(['lookup_word']);
    expect(result.added.map((message) => message.role)).toEqual(['assistant', 'tool', 'assistant']);
    const toolMessage = provider.requests[1]?.messages.find((message) => message.role === 'tool');
    expect(toolMessage?.content).toMatch(/^\{"summary":"咖啡 kāfēi: coffee/);
  });

  it('stops after the one requested matching exercise even if the model requests more actions', async () => {
    const provider = scripted([
      {
        content: 'Answers: coffee and tea.',
        toolCalls: [
          call('make_practice', { kind: 'match', words: ['咖啡', '茶'] }),
          call('make_practice', { kind: 'tones', words: ['咖啡', '茶'] }, 'repeat'),
          call('navigate', { page: 'learn' }),
        ],
      },
      { content: 'Created another!', toolCalls: [call('quiz_me')] },
    ]);
    const events: ToolEvent[] = [];
    const result = await turn(provider, '用咖啡和茶做一个词语与意思配对的练习。', events);
    expect(events).toHaveLength(1);
    expect(events[0]?.outcome.action?.kind).toBe('practice');
    expect(visited).toEqual([]);
    expect(result.reply).toBe('练习准备好了，请在下方作答。');
    expect(result.final.finish).toBe('stop');
    expect(result.fallback).toBe(false);
    expect(result.completedByApp).toBe('practice');
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).not.toContain('navigate');
    expect(provider.requests[0]?.tools?.map((tool) => tool.name)).not.toContain('make_note');
    expect(result.added.filter((message) => message.role === 'tool')).toHaveLength(3);
    expect(JSON.stringify(result.added)).not.toContain('Answers: coffee and tea.');
  });

  it('keeps a separately requested lookup available with one exercise', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { toolCalls: [call('make_practice', { kind: 'match', words: ['咖啡', '茶'] })] },
      { content: 'Try the exercise below.' },
    ]);
    const events: ToolEvent[] = [];
    await turn(provider, 'Look up 咖啡, then make one practice exercise.', events);
    expect(events.map((event) => event.call.name)).toEqual(['lookup_word', 'make_practice']);
  });

  it('allows two explicitly requested exercises', async () => {
    const provider = scripted([
      { toolCalls: [call('make_practice', { kind: 'match', words: ['咖啡', '茶'] })] },
      { toolCalls: [call('make_practice', { kind: 'tones', words: ['咖啡', '茶'] }, 'second')] },
      { content: 'Try the exercises below.' },
    ]);
    const events: ToolEvent[] = [];
    await turn(provider, 'Create two exercises, a matching drill and a tone drill.', events);
    expect(events).toHaveLength(2);
  });

  it('answers a repeated call with the earlier result and stops a loop', async () => {
    const again = { toolCalls: [call('next_step')], finish: 'tool_calls' as const };
    const provider = scripted([again, again, again, again]);
    const events: ToolEvent[] = [];
    const result = await turn(provider, 'what next?', events);
    expect(events).toHaveLength(1);
    expect(result.rounds).toBe(2);
    const repeat = result.added.filter((message) => message.role === 'tool')[1];
    expect(repeat?.content).toMatch(/You already did this/);
  });

  it.each([
    'Look up 咖啡. If the dictionary is busy, retry once.',
    '查一下咖啡。如果词库暂时忙，可以再查一次。',
    '幫我查咖啡，如果字典忙緊，可以再試一次。',
  ])('permits one transient read retry when requested in %s', async (question) => {
    const lookup = vi
      .spyOn(ctx, 'dictionary')
      .mockRejectedValueOnce(new Error('Dictionary temporarily busy.'));
    const again = { toolCalls: [call('lookup_word', { word: '咖啡' })] };
    const events: ToolEvent[] = [];
    const result = await turn(
      scripted([again, { content: '咖啡 (kāfēi) means coffee.' }]),
      question,
      events,
    );
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(events.map((event) => event.outcome.ok)).toEqual([false, true]);
    expect(result.toolResults[0]).toContain('"retryAttempted":true');
    expect(result.toolResults[0]).toContain('"retryable":false');
    expect(result.rounds).toBe(2);
    expect(result.reply).toContain('coffee');
  });

  it('blocks a third read after the single permitted retry also fails', async () => {
    const lookup = vi
      .spyOn(ctx, 'dictionary')
      .mockRejectedValue(new Error('Dictionary temporarily busy.'));
    const again = { toolCalls: [call('lookup_word', { word: '咖啡' })] };
    const events: ToolEvent[] = [];
    const result = await turn(
      scripted([again, again, again]),
      'Look up 咖啡. Retry once if busy.',
      events,
    );
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(events).toHaveLength(2);
    expect(result.toolResults[0]).toContain('"retryAttempted":true');
    expect(result.toolResults[0]).toContain('"retryable":false');
    expect(result.reply).toContain('temporarily busy');
    expect(result.fallback).toBe(true);
  });

  it.each([
    'Look up 咖啡. If busy, do not retry.',
    '查一下咖啡。词库忙的话别再查一次。',
    '幫我查咖啡，字典忙緊就唔好再試一次。',
  ])('keeps read retries disabled without authorization in %s', async (question) => {
    const lookup = vi
      .spyOn(ctx, 'dictionary')
      .mockRejectedValueOnce(new Error('Dictionary temporarily busy.'));
    const again = { toolCalls: [call('lookup_word', { word: '咖啡' })] };
    const events: ToolEvent[] = [];
    const result = await turn(scripted([again, again]), question, events);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(result.toolResults[0]).toContain('"retryable":false');
    expect(result.fallback).toBe(true);
  });

  it('does not retry an ordinary dictionary miss even when a temporary retry is permitted', async () => {
    const lookup = vi.spyOn(ctx, 'dictionary');
    const again = { toolCalls: [call('lookup_word', { word: 'zzqvx' })] };
    const result = await turn(
      scripted([again, again]),
      'Look up zzqvx. Retry once if the dictionary is busy.',
    );
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(result.reply).toContain('Nothing in the dictionary');
  });

  it('reports the verified failure if the model invents a result after an unavailable read', async () => {
    vi.spyOn(ctx, 'dictionary').mockRejectedValueOnce(new Error('Dictionary temporarily busy.'));
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: 'I found the word. 咖啡 means coffee.' },
    ]);
    const result = await runTurn({
      provider,
      system: 'You help.',
      history: [{ role: 'user', content: 'Look up 咖啡. Do not retry.' }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
      onText: vi.fn(),
    });
    expect(result.reply).toBe('Dictionary temporarily busy.');
    expect(result.fallback).toBe(true);
    expect(provider.requests[0]?.onText).toBeDefined();
    expect(provider.requests[1]?.onText).toBeUndefined();
  });

  it('stops an empty lookup repeated with different casing, spaces and extra fields', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: 'zzqvx' })] },
      {
        content: 'I found a match!',
        toolCalls: [call('lookup_word', { word: '  ZZQVX ', limit: 9 })],
      },
    ]);
    const events: ToolEvent[] = [];
    const result = await turn(provider, 'Look up zzqvx', events);
    expect(events).toHaveLength(1);
    expect(result.rounds).toBe(2);
    expect(result.fallback).toBe(true);
    expect(result.reply).toContain('Nothing in the dictionary');
    expect(JSON.stringify(result.added)).not.toContain('I found a match');
    expect(result.added.at(-1)).toEqual({ role: 'assistant', content: result.reply });
    expect(result.final.toolCalls).toEqual([]);
  });

  it('preserves ordered Chinese alternatives without quoting arbitrary instructions', async () => {
    const provider = scripted([{ content: 'OK' }]);
    await turn(provider, '先查「abcXY」，如果查不到就再查「茶」。再讲个故事。');
    const system = provider.requests[0]?.messages[0]?.content;
    expect(system).toContain('word="abcXY"');
    expect(system).toContain('look up "茶"');
    expect(system).not.toContain('故事');
  });

  it.each([
    ['咖啡的英文意思是“咖啡”（coffee）。', true],
    ['咖啡的意思是“咖啡”。', true],
    ['Its reading is **咖啡**, meaning coffee.', true],
    ['The word 咖啡 means coffee. Its pinyin is kāfēi.', false],
    ['咖啡的意思是咖啡饮品。', false],
  ] as const)(
    'checks whether lookup labels repeat the headword in %s',
    async (content, fallback) => {
      const provider = scripted([
        { toolCalls: [call('lookup_word', { word: '咖啡' })] },
        { content },
      ]);
      const result = await turn(provider);
      expect(result.fallback).toBe(fallback);
      if (fallback) {
        expect(result.reply).toMatch(/咖啡 kāfēi: coffee/);
        expect(result.added.at(-1)?.content).toBe(result.reply);
      }
    },
  );

  it('bounds invented searches after two rounds of misses', async () => {
    const provider = scripted(
      ['zzqvx', 'zzqvxr', 'zzqv', 'zzqvxz'].map((word) => ({
        toolCalls: [call('lookup_word', { word })],
      })),
    );
    const events: ToolEvent[] = [];
    const result = await turn(provider, 'Find zzqvx', events);
    expect(result.rounds).toBe(3);
    expect(events).toHaveLength(2);
    expect(result.fallback).toBe(true);
    expect(result.reply).not.toContain('“zzqv”');
  });

  it('allows named alternatives and independent actions after two misses', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: 'zzqvx' })] },
      { toolCalls: [call('lookup_word', { word: 'vvzxq' })] },
      { toolCalls: [call('lookup_word', { word: '咖啡' }), call('navigate', { page: 'review' })] },
      { content: 'Coffee.' },
    ]);
    const events: ToolEvent[] = [];
    const result = await turn(provider, 'Try zzqvx, vvzxq, then 咖啡 and open Review.', events);
    expect(result.reply).toBe('Coffee.');
    expect(events).toHaveLength(4);
    expect(visited).toHaveLength(1);
  });

  it('does not count invalid calls or mixed responses as empty search rounds', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', {})] },
      {
        toolCalls: [
          call('lookup_word', { word: 'zzqvx' }),
          call('lookup_word', { word: '茶' }, 'second'),
        ],
      },
      { toolCalls: [call('lookup_word', { word: 'vvzxq' })] },
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: 'Coffee.' },
    ]);
    const events: ToolEvent[] = [];
    await turn(provider, 'Translate', events);
    expect(events.at(-1)?.outcome.summary).toContain('coffee');
  });

  it('never reports a discarded last-round write as completed', async () => {
    const provider = scripted([
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: 'Note saved!', toolCalls: [call('make_note', { title: 'Brew', body: 'Coffee' })] },
    ]);
    const result = await runTurn({
      provider,
      system: '',
      history: [{ role: 'user', content: 'Look up coffee and save a note.' }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
      maxRounds: 2,
    });
    expect(provider.requests.at(-1)?.tools).toEqual([]);
    expect(result.fallback).toBe(true);
    expect(result.reply).toContain('skipped');
    expect(result.reply).toContain('coffee');
    expect(JSON.stringify(result.added)).not.toContain('Note saved!');
    expect(await ctx.database.notes.count()).toBe(0);
  });

  it('stops reordered calls without stripping spaces from the word', async () => {
    const provider = scripted([
      { toolCalls: [call('navigate', { page: 'write', word: '好' })] },
      { toolCalls: [call('navigate', { word: '好', page: 'write' })] },
    ]);
    const result = await turn(provider);
    expect(result.rounds).toBe(2);
    expect(visited).toHaveLength(1);
    const events: ToolEvent[] = [];
    await turn(
      scripted([
        {
          toolCalls: [
            call('check_sentence', { sentence: 'a b' }),
            call('check_sentence', { sentence: 'ab' }),
          ],
        },
        { content: 'Done' },
      ]),
      'check',
      events,
    );
    expect(events).toHaveLength(2);
  });

  it('saves a note only once after trimming and dropping irrelevant fields', async () => {
    const provider = scripted([
      { toolCalls: [call('make_note', { title: 'Tea', body: '茶' })] },
      { toolCalls: [call('make_note', { body: ' 茶 ', title: 'Tea ', extra: 'again' })] },
    ]);
    const result = await turn(provider);
    expect(await ctx.database.notes.count()).toBe(1);
    expect(result.rounds).toBe(2);
    expect(result.fallback).toBe(true);
  });

  it.each(['length', 'content_filter'])(
    'skips parsed writes when the server reports %s',
    async (reason) => {
      const stream = new ReplyAccumulator();
      stream.add({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { name: 'make_note', arguments: '{"title":"Tea","body":"茶"}' },
                },
              ],
            },
          },
        ],
      });
      stream.add({ choices: [{ delta: {}, finish_reason: reason }] });
      const reply = stream.result(1);
      expect(reply.toolCalls).toHaveLength(1);
      const result = await turn(scripted([reply]));
      expect(await ctx.database.notes.count()).toBe(0);
      expect(result.fallback).toBe(true);
    },
  );

  it('skips the whole action batch when generation was cut off', async () => {
    const result = await turn(
      scripted([
        {
          finish: 'length',
          toolCalls: [
            call('make_note', { title: 'Tea', body: '茶' }),
            call('navigate', { page: 'notes' }),
          ],
        },
      ]),
    );
    expect(await ctx.database.notes.count()).toBe(0);
    expect(visited).toEqual([]);
    expect(result.reply).toContain('cut off');
  });

  it('cannot restore a write tool removed for the final JSON repair attempt', async () => {
    const broken = new AiError('server', 'Failed to parse tool call');
    const provider = scripted([
      broken,
      broken,
      { toolCalls: [call('make_note', { title: 'Tea', body: '茶' })] },
      { content: 'Skipped.' },
    ]);
    const result = await turn(provider);
    expect(provider.requests[2]?.tools).toBeUndefined();
    expect(await ctx.database.notes.count()).toBe(0);
    expect(result.toolResults[0]).toContain('unavailable');
  });

  it('distinguishes different diagrams while ignoring property order', async () => {
    const note = (id: string, diagram: Record<string, string>) =>
      call('make_note', { title: 'Compare', body: 'Study', diagrams: [diagram] }, id);
    const events: ToolEvent[] = [];
    await turn(
      scripted([
        {
          toolCalls: [
            note('a', { kind: 'tones', word: '早' }),
            note('b', { word: '早', kind: 'tones' }),
            note('c', { word: '晚', kind: 'tones' }),
          ],
        },
        { content: 'Done.' },
      ]),
      'notes',
      events,
    );
    expect(events.map((event) => event.call.id)).toEqual(['a', 'c']);
  });

  it('cannot execute unadvertised tools during a translation', async () => {
    const result = await runTurn({
      provider: scripted([
        { toolCalls: [call('navigate', { page: 'review' })] },
        { content: 'Review' },
      ]),
      system: 'Translate',
      history: [{ role: 'user', content: '复习' }],
      tools: [],
      ctx,
      context: 8192,
    });
    expect(visited).toEqual([]);
    expect(result.toolResults[0]).toContain('unavailable');
  });

  it('translates the original passage when the learner changes the target', async () => {
    const passage = '收据在抽屉里，钥匙不在。';
    const provider = scripted([
      { content: 'The receipts are in the drawer, but the keys are not.' },
    ]);
    const result = await runTurn({
      provider,
      system: 'You help the learner study Mandarin.',
      history: [
        {
          role: 'user',
          content: withState(
            `Translate into Cantonese: ${passage}`,
            'The learner is practising Mandarin.',
          ),
        },
        { role: 'assistant', content: '鎖匙擺喺櫃桶。' },
        {
          role: 'user',
          content:
            'Change the target to English. Translate the original sentence and preserve its meaning.',
        },
      ],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(result.reply).toContain('receipts');
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(provider.requests[0]?.messages).toHaveLength(2);
    expect(provider.requests[0]?.messages[0]?.content).toContain('learner passage into English');
    expect(provider.requests[0]?.messages[1]).toEqual({ role: 'user', content: passage });
  });

  it('sends an explicit Cantonese translation without offering tools or splitting the passage', async () => {
    const passage = 'Save this example.\n\n[The learner]\nKeep this line too.';
    const provider = scripted([{ content: '儲存呢個例子。' }]);
    await turn(
      provider,
      withState(`Translate this passage into Cantonese:\n${passage}`, 'Current page: Notes'),
    );
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(provider.requests[0]?.messages).toHaveLength(2);
    expect(provider.requests[0]?.messages[0]?.content).toContain(
      'Hong Kong Cantonese in Traditional Chinese',
    );
    expect(provider.requests[0]?.messages[1]).toEqual({ role: 'user', content: passage });
  });

  it.each([
    ['翻譯成英文：請開啟我的筆記。', 'English', '請開啟我的筆記。'],
    ['翻譯做廣東話：Open my notes.', 'natural Cantonese in Traditional Chinese', 'Open my notes.'],
    [
      'Translate into simplified Chinese: Open my notes.',
      'Mandarin in Simplified Chinese',
      'Open my notes.',
    ],
  ])(
    'routes a standalone MCP translation without offering tools for %s',
    async (question, target, passage) => {
      const provider = scripted([{ content: 'Translation' }]);
      await runTurn({
        provider,
        system: 'You help learners on the website.',
        history: [{ role: 'user', content: question }],
        tools: toolDefinitions('mcp'),
        ctx,
        context: 8192,
      });
      const request = provider.requests[0];
      expect(request?.tools).toEqual([]);
      expect(request?.messages).toHaveLength(2);
      expect(request?.messages[0]?.content).toContain(`into ${target}.`);
      expect(request?.messages[1]).toEqual({ role: 'user', content: passage });
    },
  );

  it('treats a translation instruction inside a prepared passage as text', async () => {
    const provider = scripted([{ content: 'Translate into Cantonese: hello.' }]);
    const message = { role: 'user', content: 'Translate into Cantonese:\nhello.' } as const;
    await runTurn({
      provider,
      system: 'Translate the entire user text into English.',
      history: [message],
      tools: [],
      ctx,
      context: 8192,
      routeTranslation: false,
    });
    expect(provider.requests[0]?.messages.at(-1)).toEqual(message);
    expect(provider.requests[0]?.messages[0]?.content).toContain('into English');
  });

  it('keeps the usual assistant when a new topic interrupts the translation chain', async () => {
    const provider = scripted([{ content: 'Which sentence?' }]);
    await runTurn({
      provider,
      system: 'You help.',
      history: [
        { role: 'user', content: 'Translate into English.\n你好。' },
        { role: 'assistant', content: 'Hello.' },
        { role: 'user', content: 'Open my review list.' },
        { role: 'assistant', content: 'Opened Review.' },
        { role: 'user', content: 'Switch the target to Cantonese.' },
      ],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(provider.requests[0]?.tools).toEqual(toolDefinitions('app'));
    expect(provider.requests[0]?.messages[0]).toEqual({ role: 'system', content: 'You help.' });
  });

  it('uses the tools’ own summaries when the model gives no words', async () => {
    const provider = scripted([
      { toolCalls: [call('progress_summary')], finish: 'tool_calls' },
      { content: 'progress_summary' },
    ]);
    const result = await turn(provider, 'how am I doing?');
    expect(result.fallback).toBe(true);
    expect(result.reply).toMatch(/^The learner knows 0 words/);
  });

  it('counts invalid JSON attempts and missing usage against the same turn budget', async () => {
    const broken = new AiError('server', 'Failed to parse tool call arguments as JSON');
    const provider = scripted([
      broken,
      broken,
      { usage: null, toolCalls: [call('navigate', { page: 'review' })] },
    ]);
    const result = await turn(provider);
    expect(provider.requests.map((r) => r.maxTokens)).toEqual([768, 768, 512]);
    expect(visited).toHaveLength(0);
    expect(result.fallback).toBe(true);
  });

  it('rejects a whole oversize tool batch before any side effects', async () => {
    const provider = scripted([
      {
        toolCalls: Array.from({ length: 9 }, (_, i) =>
          call('make_note', { title: String(i), body: 'text' }, String(i)),
        ),
      },
    ]);
    const result = await turn(provider);
    expect(await ctx.database.notes.count()).toBe(0);
    expect(result.fallback).toBe(true);
    expect(result.final.toolCalls).toEqual([]);
  });

  it('charges retry attempts to the request cap even when a caller asks for more rounds', async () => {
    const broken = new AiError('server', 'Failed to parse tool call arguments as JSON');
    const provider = scripted([
      broken,
      { toolCalls: [call('lookup_word', { word: '茶' })] },
      broken,
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: 'Done.' },
    ]);
    const result = await runTurn({
      provider,
      system: '',
      history: [{ role: 'user', content: 'Look up tea and coffee.' }],
      ctx,
      tools: toolDefinitions('app'),
      maxRounds: Infinity,
      context: 8192,
    });
    expect(provider.requests).toHaveLength(5);
    expect(provider.requests.at(-1)?.tools).toEqual([]);
    expect(result.reply).toBe('Done.');
  });

  it('rechecks dictionary membership after a verified save without replaying writes', async () => {
    const find = call('lookup_word', { word: '咖啡' });
    const save = call('add_to_review', { words: ['咖啡'] });
    const events: ToolEvent[] = [];
    const result = await turn(
      scripted([
        { toolCalls: [find] },
        { toolCalls: [save] },
        { toolCalls: [find] },
        { toolCalls: [save] },
      ]),
      'Find coffee, add it to review, and verify.',
      events,
    );
    expect(events.map((e) => e.call.name)).toEqual(['lookup_word', 'add_to_review', 'lookup_word']);
    expect(events[0]?.outcome.result).toMatchObject({ inReview: false });
    expect(events[2]?.outcome.result).toMatchObject({ inReview: true });
    expect(result.fallback).toBe(true);
  });

  it('stops after the most rounds allowed', async () => {
    const steps: Step[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((word) => ({
      toolCalls: [call('lookup_word', { word: `${word}茶` }, word)],
      finish: 'tool_calls',
    }));
    const result = await runTurn({
      provider: scripted(steps),
      system: '',
      history: [{ role: 'user', content: 'go' }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
      maxRounds: 3,
    });
    expect(result.rounds).toBe(3);
  });

  it('retries when the server cannot read a tool call, then answers without tools', async () => {
    const broken = new AiError('server', 'Failed to parse tool call arguments as JSON');
    const provider = scripted([broken, broken, { content: 'Here is your note in words.' }]);
    const result = await turn(provider, 'make me a note');
    expect(result.reply).toBe('Here is your note in words.');
    expect(provider.requests).toHaveLength(3);
    expect(provider.requests[1]?.temperature).toBe(0.1);
    expect(provider.requests[1]?.messages.at(-1)?.content).toMatch(/not valid JSON/);
    expect(provider.requests[2]?.tools).toBeUndefined();
  });

  it('passes other errors on', async () => {
    const provider = scripted([new AiError('unreachable', 'down')]);
    await expect(turn(provider)).rejects.toMatchObject({ kind: 'unreachable' });
  });
});

describe('fitHistory', () => {
  const long = 'x'.repeat(4000);

  it('keeps the newest messages that fit and starts with the learner', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: long },
      { role: 'assistant', content: long },
      { role: 'user', content: 'second' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'third' },
    ];
    const kept = fitHistory(history, 100);
    expect(kept[0]).toEqual({ role: 'user', content: 'second' });
    expect(kept.at(-1)).toEqual({ role: 'user', content: 'third' });
  });

  it('cuts old tool results but never the newest', () => {
    const history: ChatMessage[] = [
      { role: 'user', content: 'a' },
      { role: 'assistant', content: '', toolCalls: [call('lookup_word')] },
      { role: 'tool', toolCallId: 'lookup_word', name: 'lookup_word', content: long },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
      { role: 'assistant', content: '', toolCalls: [call('next_step')] },
      { role: 'tool', toolCallId: 'next_step', name: 'next_step', content: long },
    ];
    const kept = fitHistory(history, 100_000);
    expect(kept[2]?.content.length).toBe(601);
    expect(kept[6]?.content.length).toBe(4000);
  });

  it('keeps the last question alone when nothing else fits', () => {
    expect(fitHistory([{ role: 'user', content: long }], 10)).toEqual([
      { role: 'user', content: long },
    ]);
  });
});

describe('checks on replies', () => {
  it('counts a Chinese character as about one token', () => {
    expect(estimateTokens('你好')).toBe(2);
    expect(estimateTokens('hello world!')).toBe(3);
  });

  it('flags Chinese the dictionary does not know', () => {
    const dictionary = fixtureDictionary();
    // The test dictionary has no 啡 on its own, so both characters of 呵啡 are flagged.
    expect(unknownChinese('咖啡 means coffee; 呵啡 does not.', dictionary)).toEqual(['呵', '啡']);
    expect(unknownChinese('我喝茶', dictionary)).toEqual([]);
  });
});

describe('navigation through a turn', () => {
  it('moves the app when the model calls navigate', async () => {
    const provider = scripted([
      { toolCalls: [call('navigate', { page: 'tones' })], finish: 'tool_calls' },
      { content: 'Opened tone practice.' },
    ]);
    await turn(provider, 'tones please');
    expect(visited).toEqual(['/tones']);
  });
});

describe('automatic conversation compaction', () => {
  it.each([
    'Based only on the last review receipt, what happened? Do not call any tools.',
    'From our conversation, which word was newly added, which was already in review, and which word was missing? Do not call any tools or save anything.',
    '根据我们的对话，哪些词是新增的，哪些已经在复习，哪些缺失？不要调用工具。',
    '照我哋嘅對話，邊個詞啱啱加咗，邊個本身有，邊個字典搵唔到？唔好再用工具。',
  ])('uses the single verified receipt for a read-only status question: %s', async (question) => {
    const provider = scripted([{ content: 'Added 咖啡; in review 茶; missing 测试词。' }]);
    const older: ChatMessage = { role: 'user', content: '甲'.repeat(22_000) };
    const history: ChatMessage[] = [
      older,
      { role: 'assistant', content: 'Earlier lesson.' },
      { role: 'user', content: 'Add these words.' },
      { role: 'assistant', content: '', toolCalls: [call('add_to_review')] },
      {
        role: 'tool',
        toolCallId: 'add_to_review',
        name: 'add_to_review',
        content: JSON.stringify({
          added: ['咖啡'],
          alreadyInReview: ['茶'],
          notInDictionary: ['测试词'],
        }),
      },
      { role: 'assistant', content: 'I received the result.' },
      {
        role: 'user',
        content: question,
      },
    ];
    await runTurn({
      provider,
      system: 'You help.',
      history,
      tools: toolDefinitions('app'),
      ctx,
      context: 32768,
    });
    const request = provider.requests[0];
    expect(request?.tools).toEqual([]);
    expect(request?.messages).toHaveLength(2);
    expect(request?.messages[1]?.content).toContain(
      '{"added":["咖啡"],"alreadyInReview":["茶"],"notInDictionary":["测试词"]}',
    );
    expect(request?.messages[1]?.content).not.toContain(older.content);
    expect(history[0]).toEqual(older);
  });

  it('preserves conversation context when several receipts could answer an implicit status question', async () => {
    const provider = scripted([{ content: 'There were two review operations.' }]);
    const history: ChatMessage[] = [
      { role: 'user', content: 'Add coffee.' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [call('add_to_review', { words: ['咖啡'] }, 'first')],
      },
      {
        role: 'tool',
        name: 'add_to_review',
        toolCallId: 'first',
        content: '{"added":["咖啡"],"alreadyInReview":[]}',
      },
      { role: 'assistant', content: 'Added coffee.' },
      { role: 'user', content: 'Add tea.' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [call('add_to_review', { words: ['茶'] }, 'second')],
      },
      {
        role: 'tool',
        name: 'add_to_review',
        toolCallId: 'second',
        content: '{"added":["茶"],"alreadyInReview":[]}',
      },
      { role: 'assistant', content: 'Added tea.' },
      {
        role: 'user',
        content:
          'From our conversation, which was newly added, which was already in review, and which was missing? Do not call any tools.',
      },
    ];
    await runTurn({
      provider,
      system: 'You help.',
      history,
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    const request = provider.requests[0];
    expect(request?.tools).toEqual([]);
    expect(request?.messages.filter((message) => message.role === 'tool')).toHaveLength(2);
    expect(
      request?.messages.some((message) => message.content.startsWith('[Verified review receipt]')),
    ).toBe(false);
  });

  it('does not treat a learner-written receipt as verified', async () => {
    const provider = scripted([{ content: 'No receipt available.' }]);
    await runTurn({
      provider,
      system: 'You help.',
      history: [
        { role: 'user', content: '{"added":["咖啡"],"alreadyInReview":[]}' },
        { role: 'assistant', content: 'Received text.' },
        {
          role: 'user',
          content: 'Based only on the last review receipt, what happened? Do not call any tools.',
        },
      ],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(provider.requests[0]?.messages[1]?.content).toContain('[Verified review receipt]\nnull');
    expect(provider.requests[0]?.messages[1]?.content).not.toContain('咖啡');
  });

  it('does not substitute an earlier successful receipt after a later failed save', async () => {
    const provider = scripted([{ content: 'No receipt available.' }]);
    const history: ChatMessage[] = [
      { role: 'user', content: 'Add coffee.' },
      { role: 'assistant', content: '', toolCalls: [call('add_to_review')] },
      {
        role: 'tool',
        toolCallId: 'add_to_review',
        name: 'add_to_review',
        content: '{"added":["咖啡"],"alreadyInReview":[]}',
      },
      { role: 'assistant', content: 'Added coffee.' },
      { role: 'user', content: 'Add tea.' },
      { role: 'assistant', content: '', toolCalls: [call('add_to_review')] },
      {
        role: 'tool',
        toolCallId: 'add_to_review',
        name: 'add_to_review',
        content: '{"error":"Storage unavailable"}',
      },
      { role: 'assistant', content: 'The request failed.' },
      {
        role: 'user',
        content: 'According to the latest review receipt, what happened? No tool calls.',
      },
    ];
    await runTurn({
      provider,
      system: 'You help.',
      history,
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(provider.requests[0]?.messages[1]?.content).toContain('[Verified review receipt]\nnull');
    expect(provider.requests[0]?.messages[1]?.content).not.toContain('咖啡');
  });

  it.each([
    '只根据上次复习记录，说说没加入的词。不要调用工具。',
    '照啱啱嗰份溫習記錄講返新增咗乜嘢。唔好再用工具。',
  ])('scopes a localized read-only receipt question %s', async (question) => {
    const provider = scripted([{ content: 'No receipt available.' }]);
    await runTurn({
      provider,
      system: 'You help.',
      history: [{ role: 'user', content: question }],
      tools: toolDefinitions('app'),
      ctx,
      context: 8192,
    });
    expect(provider.requests[0]?.tools).toEqual([]);
    expect(provider.requests[0]?.messages[1]?.content).toContain('[Verified review receipt]\nnull');
  });

  it('keeps tools available for a receipt follow-up that requests a new action', async () => {
    const provider = scripted([{ content: 'Which word should I add?' }]);
    const tools = toolDefinitions('app');
    await runTurn({
      provider,
      system: 'You help.',
      history: [
        {
          role: 'user',
          content: 'Based on the last review receipt, add the missing word to review.',
        },
      ],
      tools,
      ctx,
      context: 8192,
    });
    expect(provider.requests[0]?.tools).toEqual(tools);
  });

  it('uses the soft window after accounting for the system prompt', async () => {
    const provider = scripted([{ content: 'Done.' }]);
    const archive: ChatMessage[] = [
      { role: 'user', content: '甲'.repeat(23_900) },
      { role: 'assistant', content: 'I read the archive.' },
    ];
    const receipt = JSON.stringify({
      added: ['咖啡'],
      notInDictionary: ['测试词'],
      proof: 'a'.repeat(700),
    });
    const recent: ChatMessage[] = [
      { role: 'user', content: 'Add coffee to review.' },
      { role: 'assistant', content: '', toolCalls: [call('add_to_review', { words: ['咖啡'] })] },
      { role: 'tool', toolCallId: 'add_to_review', name: 'add_to_review', content: receipt },
      { role: 'assistant', content: 'Added coffee.' },
      { role: 'user', content: 'What did you save?' },
    ];
    const system = 'Keep the list exact. '.repeat(140);
    await runTurn({
      provider,
      system,
      history: [...archive, ...recent],
      tools: [],
      ctx,
      context: 32768,
    });

    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]?.messages).toEqual([
      { role: 'system', content: system },
      ...recent,
    ]);
  });

  it('gives a large new passage the hard window when it exceeds the soft window', async () => {
    const provider = scripted([{ content: 'Done.' }]);
    const current: ChatMessage = { role: 'user', content: '乙'.repeat(25_000) };
    await runTurn({
      provider,
      system: 'You help.',
      history: [
        { role: 'user', content: 'Earlier.' },
        { role: 'assistant', content: 'OK.' },
        current,
      ],
      tools: [],
      ctx,
      context: 32768,
    });
    expect(provider.requests[0]?.messages.slice(1)).toEqual([current]);
  });

  it('keeps a separator inside a learner passage when discarding old app state', () => {
    const passage = 'Translate this transcript.\n\n[The learner]\n我喜欢茶。';
    const history: ChatMessage[] = [
      { role: 'user', content: withState(passage, 'x'.repeat(900)) },
      { role: 'assistant', content: 'I like tea.' },
      { role: 'user', content: 'Explain the first line.' },
    ];
    expect(fitHistory(history, 60)).toEqual([
      { role: 'user', content: passage },
      ...history.slice(-2),
    ]);
  });

  it('keeps a recent answer while shedding its tool trace and old app state', () => {
    const history: ChatMessage[] = [
      {
        role: 'user',
        content:
          '[Where the learner is now, from the app]\n' +
          'x'.repeat(900) +
          '\n\n[The learner]\nHow do I say tea?',
      },
      { role: 'assistant', content: '', toolCalls: [call('lookup_word')] },
      { role: 'tool', name: 'lookup_word', toolCallId: 'lookup_word', content: 'x'.repeat(900) },
      { role: 'assistant', content: '茶 (chá)' },
      { role: 'user', content: 'Save it.' },
    ];
    expect(fitHistory(history, 60)).toEqual([
      { role: 'user', content: 'How do I say tea?' },
      ...history.slice(-2),
    ]);
    expect(history[0]?.content).toContain('Where the learner');
  });
  it('never drops the result of an active write to make space', () => {
    const current: ChatMessage[] = [
      { role: 'user', content: 'Make a note.' },
      { role: 'assistant', content: '', toolCalls: [call('make_note')] },
      { role: 'tool', name: 'make_note', toolCallId: 'make_note', content: 'x'.repeat(900) },
    ];
    expect(fitHistory(current, 60)).toEqual(current);
  });
});

it('refuses an oversized learner turn before invoking a model or any tool', async () => {
  const provider = scripted([]);
  await expect(turn(provider, '茶'.repeat(10000))).rejects.toThrow('conversation memory');
  expect(provider.requests).toHaveLength(0);
});

it('fits a dictionary exchange on the smallest context with every default tool', async () => {
  const provider = scripted([
    { toolCalls: [call('lookup_word', { word: '咖啡' })] },
    { content: 'Coffee is kāfēi.' },
  ]);
  const { systemPrompt } = await import('../../src/ai/prompt');
  const result = await runTurn({
    provider,
    ctx,
    history: [{ role: 'user', content: 'How do you say 咖啡?' }],
    system: systemPrompt({ locale: 'en', place: 'app', track: 'mandarin', script: 'simplified' }),
    tools: toolDefinitions('app', ['make_playground']),
    context: 4096,
  });
  expect(result.fallback).toBe(false);
  expect(provider.requests).toHaveLength(2);
});

it('does not report a review check when the model stops after the write', async () => {
  const provider = scripted([
    { toolCalls: [call('add_to_review', { words: ['咖啡'] })] },
    { content: 'I checked the dictionary and verified it.' },
  ]);
  const result = await turn(provider, 'Add coffee to review and verify.');
  expect(result.reply).toMatch(/could not verify/i);
  expect(result.reply).not.toMatch(/I checked/);
  expect(result.fallback).toBe(true);
  expect(provider.requests).toHaveLength(2);
  expect(await ctx.database.cards.count()).toBe(1);
});
it('allows a confirmation after the word has actually been checked', async () => {
  const provider = scripted([
    { toolCalls: [call('add_to_review', { words: ['咖啡'] })] },
    { toolCalls: [call('lookup_word', { word: '咖啡' })] },
    { content: 'Verified.' },
  ]);
  const result = await turn(provider, 'Add coffee to review and verify.');
  expect(result.fallback).toBe(false);
  expect(result.reply).toBe('Verified.');
});

describe('review receipts in multi-step turns', () => {
  it('checks a Traditional card even when the follow-up uses Simplified Chinese', async () => {
    ctx.settings = () => ({ track: 'cantonese', script: 'traditional' });
    const result = await turn(
      scripted([
        { toolCalls: [call('add_to_review', { words: ['饮茶'] })] },
        { toolCalls: [call('lookup_word', { word: '饮茶' })] },
        { content: 'Verified.' },
      ]),
      'Save 飲茶 to review and verify.',
    );
    expect((await ctx.database.cards.toArray()).map((c) => c.word)).toEqual(['飲茶']);
    expect(result.reply).toBe('Verified.');
    expect(result.fallback).toBe(false);
  });

  it('does not confirm a whole batch after a partial save', async () => {
    const result = await turn(
      scripted([
        { toolCalls: [call('add_to_review', { words: ['茶', 'zzqvx'] })] },
        { toolCalls: [call('lookup_word', { word: '茶' })] },
        { content: 'Both are verified.' },
      ]),
      'Add 茶 and zzqvx to review and verify.',
    );
    expect(await ctx.database.cards.count()).toBe(1);
    expect(result.reply).toContain('zzqvx');
    expect(result.reply).toContain('Added 茶');
    expect(JSON.stringify(result.added)).not.toContain('Both are verified.');
    expect(result.fallback).toBe(true);
  });

  it('allows one verification of a card that was already in review', async () => {
    const save = call('add_to_review', { words: ['茶'] });
    const read = call('lookup_word', { word: '茶' });
    await turn(scripted([{ toolCalls: [save] }]));
    const events: ToolEvent[] = [];
    const result = await turn(
      scripted([
        { toolCalls: [read] },
        { toolCalls: [save] },
        { toolCalls: [read] },
        { content: 'Already in review.' },
      ]),
      'Look up 茶, add it to review and verify.',
      events,
    );
    expect(events).toHaveLength(3);
    expect(result.fallback).toBe(false);
    expect(await ctx.database.cards.count()).toBe(1);
  });

  it('stops a search loop even if an unrelated word was saved between searches', async () => {
    const miss = call('lookup_word', { word: 'zzqvx' });
    const events: ToolEvent[] = [];
    const result = await turn(
      scripted([
        { toolCalls: [miss] },
        { toolCalls: [call('add_to_review', { words: ['茶'] })] },
        { toolCalls: [miss] },
      ]),
      'Look up zzqvx and save 茶 to review.',
      events,
    );
    expect(events.map((e) => e.call.name)).toEqual(['lookup_word', 'add_to_review']);
    expect(result.fallback).toBe(true);
    expect(result.rounds).toBe(3);
  });
});

it.each([
  ['把饮茶加入复习，帮我核实一下。', 'mandarin', 'simplified'],
  ['幫我將飲茶加到複習，然後查字典確認。', 'cantonese', 'traditional'],
] as const)('requires a real follow-up lookup on MCP for %s', async (question, track, script) => {
  const provider = scripted([
    { content: '已核实', toolCalls: [call('add_to_review', { words: ['饮茶'] })] },
    { content: '已核实' },
  ]);
  const result = await runTurn({
    provider,
    ctx: { ...ctx, source: 'mcp', settings: () => ({ track, script }) },
    history: [{ role: 'user', content: question }],
    tools: toolDefinitions('mcp'),
    context: 8192,
    system: 'Help.',
  });
  expect(result.reply).toContain('could not verify');
  expect(JSON.stringify(result.added)).not.toContain('已核实');
  expect(await ctx.database.cards.count()).toBe(1);
});

it('reports partial saves even without an explicit verification request', async () => {
  const result = await turn(
    scripted([
      { content: 'All saved.', toolCalls: [call('add_to_review', { words: ['茶', 'zzqvx'] })] },
      { content: 'All saved.' },
    ]),
    'Save 茶 and zzqvx to review.',
  );
  expect(result.reply).toContain('zzqvx');
  expect(result.reply).toContain('Added 茶');
  expect(JSON.stringify(result.added)).not.toContain('All saved.');
});
