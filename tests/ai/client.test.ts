import { afterEach, describe, expect, it } from 'vitest';
import {
  blockedAsMixedContent,
  isLocalHost,
  isPrivateHost,
  listModels,
  localNetworkInit,
  normaliseBaseUrl,
  ServerProvider,
  toWire,
  type FetchFn,
} from '../../src/ai/client';
import {
  aiReady,
  conversationHistoryTarget,
  DEFAULT_AI,
  parseAiConfig,
  readApiKey,
  saveApiKey,
  useAi,
} from '../../src/ai/config';
import { AiError } from '../../src/ai/types';

interface Sent {
  url: string;
  init: RequestInit | undefined;
}

function fakeFetch(respond: (url: string) => Response): { fetchFn: FetchFn; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    fetchFn: (url, init) => {
      sent.push({ url, init });
      return Promise.resolve(respond(url));
    },
  };
}

function sse(events: unknown[]): Response {
  const body =
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

describe('server addresses', () => {
  it('normalises what people type', () => {
    expect(normaliseBaseUrl('localhost:1234')).toBe('http://localhost:1234/v1');
    expect(normaliseBaseUrl('http://192.168.1.68:1234/')).toBe('http://192.168.1.68:1234/v1');
    expect(normaliseBaseUrl('https://pc.tail.ts.net/v1/chat/completions')).toBe(
      'https://pc.tail.ts.net/v1',
    );
    expect(normaliseBaseUrl('http://host:11434/v1/models')).toBe('http://host:11434/v1');
    expect(normaliseBaseUrl('http://host/api/v1')).toBe('http://host/api/v1');
    expect(normaliseBaseUrl('')).toBeNull();
    expect(normaliseBaseUrl('ftp://host')).toBeNull();
    expect(normaliseBaseUrl('http://')).toBeNull();
  });

  it('tells local, private and public hosts apart', () => {
    expect(isLocalHost('http://localhost:1234/v1')).toBe(true);
    expect(isLocalHost('http://127.0.0.1:1234/v1')).toBe(true);
    expect(isLocalHost('http://192.168.1.2/v1')).toBe(false);
    for (const host of ['10.0.0.5', '172.20.1.1', '192.168.1.68', '100.102.53.29', 'pc.local']) {
      expect(isPrivateHost(`http://${host}:1234/v1`)).toBe(true);
    }
    for (const host of ['172.32.0.1', '100.128.0.1', '8.8.8.8', 'example.com']) {
      expect(isPrivateHost(`http://${host}/v1`)).toBe(false);
    }
  });

  it('blocks only http on the open internet from a secure page', () => {
    expect(blockedAsMixedContent('http://example.com/v1', 'https:')).toBe(true);
    expect(blockedAsMixedContent('http://localhost:1234/v1', 'https:')).toBe(false);
    expect(blockedAsMixedContent('http://192.168.1.68:1234/v1', 'https:')).toBe(false);
    expect(blockedAsMixedContent('https://example.com/v1', 'https:')).toBe(false);
    expect(blockedAsMixedContent('http://example.com/v1', 'http:')).toBe(false);
  });

  it('marks private addresses for Local Network Access', () => {
    expect(localNetworkInit('http://192.168.1.68:1234/v1')).toEqual({
      targetAddressSpace: 'local',
    });
    expect(localNetworkInit('http://localhost:1234/v1')).toEqual({});
  });
});

describe('listModels', () => {
  it('reads OpenAI and Ollama-style lists and sends the key', async () => {
    const { fetchFn, sent } = fakeFetch(() =>
      Response.json({ data: [{ id: 'qwen3-4b' }, { id: '' }, { name: 'lfm3' }, 5] }),
    );
    const models = await listModels({ baseUrl: 'http://x/v1', apiKey: 'k', fetchFn });
    expect(models).toEqual(['qwen3-4b', 'lfm3']);
    expect(sent[0]?.url).toBe('http://x/v1/models');
    expect((sent[0]?.init?.headers as Record<string, string>)['Authorization']).toBe('Bearer k');
  });

  it('explains failures by kind', async () => {
    const kinds: string[] = [];
    for (const respond of [
      () => new Response('', { status: 401 }),
      () => new Response('', { status: 404 }),
      () => new Response('boom', { status: 500 }),
      () => new Response('not json'),
      () => Response.json({ nothing: true }),
    ]) {
      const { fetchFn } = fakeFetch(respond);
      await listModels({ baseUrl: 'http://x/v1', fetchFn }).catch((error: unknown) => {
        kinds.push(error instanceof AiError ? error.kind : 'other');
      });
    }
    expect(kinds).toEqual(['auth', 'not-found', 'server', 'bad-response', 'bad-response']);
  });

  it('says why a network failure happened', async () => {
    const offline: FetchFn = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(listModels({ baseUrl: 'http://x/v1', fetchFn: offline })).rejects.toMatchObject({
      kind: 'unreachable',
    });
    await expect(
      listModels({ baseUrl: 'http://example.com/v1', pageProtocol: 'https:', fetchFn: offline }),
    ).rejects.toMatchObject({ kind: 'mixed-content' });
  });
});

describe('ServerProvider', () => {
  it('streams a reply with tool calls and sends the request it should', async () => {
    const { fetchFn, sent } = fakeFetch(() =>
      sse([
        { choices: [{ delta: { content: 'Let me look.' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'c1',
                    function: { name: 'lookup_word', arguments: '{"word":"茶"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 4 } },
      ]),
    );
    const texts: string[] = [];
    const provider = new ServerProvider({
      baseUrl: 'http://localhost:1234/v1',
      model: 'qwen',
      fetchFn,
      extraBody: { chat_template_kwargs: { enable_thinking: false } },
    });
    expect(provider.label).toBe('qwen · localhost:1234');
    const result = await provider.chat({
      messages: [{ role: 'user', content: '茶?' }],
      tools: [{ name: 'lookup_word', description: 'd', parameters: { type: 'object' } }],
      maxTokens: 100,
      onText: (text) => texts.push(text),
    });
    expect(result.content).toBe('Let me look.');
    expect(result.toolCalls[0]).toEqual({
      id: 'c1',
      name: 'lookup_word',
      arguments: '{"word":"茶"}',
    });
    expect(result.usage).toEqual({ prompt: 10, completion: 4 });
    expect(texts).toEqual(['Let me look.']);
    expect(sent[0]?.url).toBe('http://localhost:1234/v1/chat/completions');
    const body = JSON.parse(sent[0]?.init?.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: 'qwen',
      stream: true,
      max_tokens: 100,
      tool_choice: 'auto',
      chat_template_kwargs: { enable_thinking: false },
    });
    expect(body['tools']).toEqual([
      {
        type: 'function',
        function: { name: 'lookup_word', description: 'd', parameters: { type: 'object' } },
      },
    ]);
  });

  it('reads a JSON reply from a server that does not stream', async () => {
    const { fetchFn } = fakeFetch(() =>
      Response.json({ choices: [{ message: { content: '你好 nǐ hǎo' }, finish_reason: 'stop' }] }),
    );
    const provider = new ServerProvider({ baseUrl: 'http://x/v1', model: '', fetchFn });
    expect(provider.label).toBe('x');
    const result = await provider.chat({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.content).toBe('你好 nǐ hǎo');
  });

  it('turns failures into AiErrors', async () => {
    const { fetchFn } = fakeFetch(() => new Response('', { status: 403 }));
    const provider = new ServerProvider({ baseUrl: 'http://x/v1', model: 'm', fetchFn });
    await expect(provider.chat({ messages: [] })).rejects.toMatchObject({ kind: 'auth' });
    const controller = new AbortController();
    controller.abort();
    const aborting: FetchFn = () => Promise.reject(new DOMException('stop', 'AbortError'));
    await expect(
      new ServerProvider({ baseUrl: 'http://x/v1', model: 'm', fetchFn: aborting }).chat({
        messages: [],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ kind: 'aborted' });
  });
});

describe('toWire', () => {
  it('writes tool requests and results in the OpenAI shape', () => {
    expect(
      toWire([
        { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'n', arguments: '{}' }] },
        { role: 'tool', toolCallId: 'a', name: 'n', content: '{"ok":true}' },
        { role: 'assistant', content: 'done' },
      ]),
    ).toEqual([
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'a', type: 'function', function: { name: 'n', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 'a', name: 'n', content: '{"ok":true}' },
      { role: 'assistant', content: 'done' },
    ]);
  });
});

describe('AI settings', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('checks each saved field and falls back to the defaults', () => {
    expect(
      parseAiConfig(JSON.stringify({ provider: 'browser', browserModel: 'qwen3-0.6b-q4km' }))
        .browserModel,
    ).toBe('');
    expect(parseAiConfig(null)).toEqual(DEFAULT_AI);
    expect(parseAiConfig('{bad')).toEqual(DEFAULT_AI);
    expect(
      parseAiConfig(
        JSON.stringify({
          provider: 'server',
          baseUrl: 'http://x/v1',
          context: 999,
          disabledTools: ['navigate', 3],
          thinking: 'yes',
        }),
      ),
    ).toEqual({
      ...DEFAULT_AI,
      provider: 'server',
      baseUrl: 'http://x/v1',
      disabledTools: ['navigate'],
    });
  });

  it('keeps the key for the tab unless asked to remember it', () => {
    saveApiKey('secret', false);
    expect(sessionStorage.getItem('learn-ai-key')).toBe('secret');
    expect(localStorage.getItem('learn-ai-key')).toBeNull();
    saveApiKey('secret', true);
    expect(sessionStorage.getItem('learn-ai-key')).toBeNull();
    expect(readApiKey()).toBe('secret');
    saveApiKey('', true);
    expect(readApiKey()).toBe('');
  });

  it('moves the key when "remember" changes, and never saves it with the settings', () => {
    useAi.getState().setApiKey('k1');
    useAi.getState().update({ rememberKey: true });
    expect(localStorage.getItem('learn-ai-key')).toBe('k1');
    expect(localStorage.getItem('learn-ai')).not.toContain('k1');
    useAi.getState().update({ rememberKey: false });
    expect(localStorage.getItem('learn-ai-key')).toBeNull();
    expect(sessionStorage.getItem('learn-ai-key')).toBe('k1');
    useAi.getState().setApiKey('');
  });

  it('knows when a model is set up', () => {
    expect(aiReady({ provider: 'off', baseUrl: 'x', browserModel: 'y' })).toBe(false);
    expect(aiReady({ provider: 'server', baseUrl: ' ', browserModel: '' })).toBe(false);
    expect(aiReady({ provider: 'server', baseUrl: 'http://x', browserModel: '' })).toBe(true);
    expect(aiReady({ provider: 'browser', baseUrl: '', browserModel: 'qwen3-0.6b-q4km' })).toBe(
      false,
    );
    expect(
      aiReady({ provider: 'browser', baseUrl: '', browserModel: 'mo-lfm3-omni-iq4-xs-v1' }),
    ).toBe(true);
  });
});

it('offers three memory tiers and migrates legacy choices conservatively', async () => {
  const { CONTEXT_SIZES } = await import('../../src/ai/config');
  const { MAX_BROWSER_CONTEXT } = await import('../../src/ai/browser/catalog');
  expect(CONTEXT_SIZES).toEqual([4096, 8192, 32768]);
  expect(MAX_BROWSER_CONTEXT).toBe(32768);
  expect(parseAiConfig(null).context).toBe(8192);
  for (const [context, expected] of [
    [2048, 4096],
    [16384, 8192],
    [32768, 32768],
  ]) {
    expect(parseAiConfig(JSON.stringify({ context })).context).toBe(expected);
  }
});

it('uses shorter history for browser LFM and retains each selected hard context', () => {
  const lfm = {
    ...DEFAULT_AI,
    provider: 'browser' as const,
    browserModel: 'mo-lfm3-omni-iq4-xs-v1',
    context: 32768 as const,
  };
  expect(conversationHistoryTarget(lfm)).toBe(16384);
  expect(conversationHistoryTarget({ ...lfm, browserModel: 'mo-gemma4-e2b-iq4-xs-v1' })).toBe(
    24576,
  );
  expect(conversationHistoryTarget({ ...lfm, browserModel: 'mo-gemma4-e2b-iq4-xs-v2' })).toBe(
    24576,
  );
  expect(conversationHistoryTarget({ ...lfm, context: 4096 })).toBe(4096);
  expect(conversationHistoryTarget({ ...lfm, provider: 'server' })).toBe(24576);
});
