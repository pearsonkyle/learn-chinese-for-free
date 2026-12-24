import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { webGpuStatus } from '../../src/ai/browser/adapter';
import {
  BROWSER_MODELS,
  type BrowserModel,
  browserModel,
  downloadSize,
  fileUrl,
  fitProblem,
  modelSource,
} from '../../src/ai/browser/catalog';
import { setModelStore, useModelDownloads } from '../../src/ai/browser/downloads';
import {
  downloadModel,
  type ModelStore,
  modelState,
  removeModel,
} from '../../src/ai/browser/library';
import { BrowserProvider } from '../../src/ai/browser/provider';
import type { BrowserEngine } from '../../src/ai/browser/runtime';
import { Sha256, sha256OfBlob } from '../../src/lib/sha256';

function hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A tiny model whose files are made up, with their real hashes. */
function tinyModel(contents: string[]): { model: BrowserModel; bytes: Uint8Array[] } {
  const bytes = contents.map((text) => new TextEncoder().encode(text));
  return {
    bytes,
    model: {
      id: 'tiny',
      name: 'Tiny',
      repo: 'test/tiny',
      revision: 'abc',
      files: bytes.map((data, index) => ({
        role: index === 0 ? 'model' : 'mmproj',
        path: index === 0 ? 'tiny.gguf' : 'mmproj-tiny.gguf',
        size: data.length,
        sha256: hex(data),
      })),
      memoryMb: 10,
      licence: { name: 'MIT', url: 'https://example.com' },
      media: [],
      strength: 'pilot',
      thinkingSwitch: false,
    },
  };
}

/** Saves what it is told to download; `tamper` changes a file's bytes. */
function fakeStore(
  served: Map<string, Uint8Array>,
  tamper: (url: string, data: Uint8Array) => Uint8Array = (_, data) => data,
): ModelStore & { saved: Map<string, Blob>; downloads: number } {
  const saved = new Map<string, Blob>();
  const store = {
    saved,
    downloads: 0,
    download(
      source: { url: string; mmprojUrl?: string },
      options: { onProgress: (loaded: number, total: number) => void; signal?: AbortSignal },
    ) {
      store.downloads += 1;
      const urls = [source.url, source.mmprojUrl].filter((url): url is string => Boolean(url));
      const total = urls.reduce((sum, url) => sum + (served.get(url)?.length ?? 0), 0);
      let loaded = 0;
      for (const url of urls) {
        if (options.signal?.aborted) {
          return Promise.reject(new Error('aborted'));
        }
        const data = tamper(url, served.get(url) ?? new Uint8Array());
        saved.set(url, new Blob([data as Uint8Array<ArrayBuffer>]));
        loaded += data.length;
        options.onProgress(loaded, total);
      }
      return Promise.resolve();
    },
    open(url: string) {
      return Promise.resolve(saved.get(url) ?? null);
    },
    remove(source: { url: string; mmprojUrl?: string }) {
      saved.delete(source.url);
      if (source.mmprojUrl) {
        saved.delete(source.mmprojUrl);
      }
      return Promise.resolve();
    },
  };
  return store;
}

function servedFiles(model: BrowserModel, bytes: Uint8Array[]): Map<string, Uint8Array> {
  return new Map(
    model.files.map((file, index) => [fileUrl(model, file), bytes[index] ?? new Uint8Array()]),
  );
}

afterEach(() => {
  localStorage.clear();
  setModelStore(null);
});

describe('WebGPU availability', () => {
  const device = (
    requestAdapter: NonNullable<Parameters<typeof webGpuStatus>[0]['gpu']>['requestAdapter'],
  ) => ({ gpu: { requestAdapter } });

  it('requires an actual adapter even when the API is exposed', async () => {
    await expect(webGpuStatus({})).resolves.toBe('unavailable');
    await expect(webGpuStatus(device(() => Promise.resolve(null)))).resolves.toBe('unavailable');
    await expect(webGpuStatus(device(() => Promise.reject(new Error('blocked'))))).resolves.toBe(
      'unavailable',
    );
  });

  it('distinguishes fallback adapters from the default adapter', async () => {
    await expect(
      webGpuStatus(device(() => Promise.resolve({ info: { isFallbackAdapter: true } }))),
    ).resolves.toBe('fallback');
    await expect(
      webGpuStatus(device(() => Promise.resolve({ info: { isFallbackAdapter: false } }))),
    ).resolves.toBe('available');
  });
});

describe('sha256', () => {
  it('matches known digests, fed in pieces of any size', () => {
    const empty = new Sha256().digestHex();
    expect(empty).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(new Sha256().update(new TextEncoder().encode('abc')).digestHex()).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    const data = new Uint8Array(10_000).map((_, index) => (index * 31 + 7) % 256);
    for (const piece of [1, 63, 64, 65, 1000]) {
      const hash = new Sha256();
      for (let offset = 0; offset < data.length; offset += piece) {
        hash.update(data.subarray(offset, offset + piece));
      }
      expect(hash.digestHex()).toBe(hex(data));
    }
  });

  it('hashes a Blob and reports progress', async () => {
    const data = new Uint8Array(200_000).map((_, index) => index % 251);
    const seen: number[] = [];
    expect(await sha256OfBlob(new Blob([data]), (bytes) => seen.push(bytes))).toBe(hex(data));
    expect(seen.at(-1)).toBe(data.length);
  });
});

describe('catalog', () => {
  it('pins every file to a revision and a SHA-256', () => {
    for (const model of BROWSER_MODELS) {
      expect(model.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(model.files.filter((file) => file.role === 'model')).toHaveLength(1);
      for (const file of model.files) {
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(file.size).toBeGreaterThan(100_000_000);
        expect(fileUrl(model, file)).toBe(
          `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.path}`,
        );
      }
      expect(browserModel(model.id)).toBe(model);
    }
    expect(browserModel('nope')).toBeNull();
  });

  it('pairs every experimental download with a mirror and matching projector', () => {
    const pilots = BROWSER_MODELS.filter((model) => !model.legacy);
    expect(pilots.map((m) => m.id)).toEqual(['mo-lfm3-omni-iq4-xs-v1', 'mo-gemma4-e2b-iq4-xs-v2']);
    expect(pilots).toHaveLength(2);
    expect(browserModel('mo-gemma4-e2b-iq4-xs-v1')).toMatchObject({
      legacy: true,
      revision: '0d669e0ad9493a3d92ac761c4ba7fa8ea14fe7b5',
    });
    expect(new Set(pilots.map((model) => model.releaseTag)).size).toBe(pilots.length);
    for (const model of pilots) {
      expect(model.releaseTag).toMatch(/^mo-[a-z0-9-]+-v[0-9]+$/);
      const { url, mmprojUrl } = modelSource(model);
      expect(mmprojUrl).toContain(
        '/mmproj-' + url.slice(url.lastIndexOf('/') + 1, -'.gguf'.length),
      );
      expect(downloadSize(model)).toBeLessThan(3_000_000_000);
    }
  });

  it.skipIf(process.env['VERIFY_MODEL_PINS'] !== '1')(
    'matches each published pilot asset to its Git LFS pointer before release',
    async () => {
      for (const model of BROWSER_MODELS.filter((entry) => entry.releaseTag)) {
        for (const file of model.files) {
          const url = fileUrl(model, file).replace('/resolve/', '/raw/');
          const response = await fetch(url);
          expect(response.ok, url).toBe(true);
          // A raw GGUF hosted outside LFS could be gigabytes. Only accept a pointer.
          const reader = response.body?.getReader();
          if (!reader) throw new Error('Missing pointer for ' + url);
          let pointer = '';
          try {
            for (;;) {
              const { value, done } = await reader.read();
              if (done) break;
              if (pointer.length + value.length > 4096)
                throw new Error('Expected LFS pointer for ' + url);
              pointer += new TextDecoder().decode(value);
            }
          } finally {
            await reader.cancel();
          }
          const lines = pointer.trim().split(/\r?\n/u);
          expect(lines, url).toContain('oid sha256:' + file.sha256);
          expect(lines, url).toContain('size ' + String(file.size));
        }
      }
    },
    60000,
  );

  it('gives the projector address for a model that sees pictures and sound', () => {
    const omni = BROWSER_MODELS.find((model) => model.media.length > 0);
    expect(omni && modelSource(omni).mmprojUrl).toMatch(/mmproj-.*\.gguf$/);
    const { model: text } = tinyModel(['text']);
    expect(modelSource(text).mmprojUrl).toBeUndefined();
  });

  it('refuses only when memory or storage is clearly too small', () => {
    const model = BROWSER_MODELS[0] as BrowserModel;
    expect(fitProblem(model, { deviceMemoryGb: null, freeBytes: null })).toBeNull();
    expect(fitProblem(model, { deviceMemoryGb: 0.5, freeBytes: null })).toBe('memory');
    expect(fitProblem(model, { deviceMemoryGb: 4, freeBytes: downloadSize(model) })).toBe(
      'storage',
    );
    expect(fitProblem(model, { deviceMemoryGb: 8, freeBytes: 10e9 })).toBeNull();
  });
});

describe('model library', () => {
  it('cleans up only the discontinued browser download when settings opens', async () => {
    const store = fakeStore(new Map());
    const retired =
      'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/50968a4468ef4233ed78cd7c3de230dd1d61a56b/Qwen3-0.6B-Q4_K_M.gguf';
    for (const url of [
      retired,
      'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/cd0c74c575b5c416f3011b5b4c298077f26ca8c2/LFM3-1.7B-QAD-Q4_0.gguf',
      'https://huggingface.co/LiquidAI/LFM3-Omni-2B-GGUF/resolve/d508b88f08a5b4286f2d2805a6a8d69a0ff44c72/LFM3-Omni-2B-Q4_0.gguf',
      'https://huggingface.co/LiquidAI/LFM3-Omni-2B-GGUF/resolve/d508b88f08a5b4286f2d2805a6a8d69a0ff44c72/mmproj-LFM3-Omni-2B-Q4_0.gguf',
    ])
      store.saved.set(url, new Blob(['old']));
    store.saved.set('other', new Blob(['other']));
    setModelStore(store);
    try {
      await useModelDownloads.getState().refresh();
      expect([...store.saved.keys()]).toEqual(['other']);
      expect(store.downloads).toBe(0);
    } finally {
      setModelStore(null);
    }
  });
  it('requires a cached browser runtime before reporting offline readiness', async () => {
    const { model, bytes } = tinyModel(['weights']);
    const store = fakeStore(servedFiles(model, bytes));
    let available = false;
    const runtimeStore = {
      ...store,
      prepareRuntime: () =>
        available ? Promise.resolve() : Promise.reject(new Error('Runtime missing')),
    };
    await expect(downloadModel(model, runtimeStore)).rejects.toThrow('Runtime missing');
    available = true;
    await downloadModel(model, runtimeStore);
    available = false;
    expect(await modelState(model, runtimeStore)).toBe('partial');
    available = true;
    expect(await modelState(model, runtimeStore)).toBe('ready');
  });

  it('downloads, checks every file, and remembers that it checked', async () => {
    const { model, bytes } = tinyModel(['weights', 'projector']);
    const store = fakeStore(servedFiles(model, bytes));
    expect(await modelState(model, store)).toBe('missing');
    const stages: string[] = [];
    await downloadModel(model, store, { onProgress: (progress) => stages.push(progress.stage) });
    expect(stages).toContain('download');
    expect(stages).toContain('check');
    expect(await modelState(model, store)).toBe('ready');
    await removeModel(model, store);
    expect(await modelState(model, store)).toBe('missing');
  });

  it('deletes a file that does not match its hash', async () => {
    const { model, bytes } = tinyModel(['weights!']);
    const store = fakeStore(servedFiles(model, bytes), (_, data) => data.map((byte) => byte ^ 1));
    await expect(downloadModel(model, store)).rejects.toMatchObject({ kind: 'bad-response' });
    expect(store.saved.size).toBe(0);
    expect(await modelState(model, store)).toBe('missing');
  });

  it('allows a stopped first file to be removed before any file completes', async () => {
    const { model } = tinyModel(['decoder', 'projector']);
    const store = fakeStore(new Map());
    store.saved.set(modelSource(model).url, new Blob(['dec']));
    expect(await modelState(model, store)).toBe('partial');
    await removeModel(model, store);
    expect(await modelState(model, store)).toBe('missing');
  });

  it('calls a model with a missing file unfinished', async () => {
    const { model, bytes } = tinyModel(['weights', 'projector']);
    const store = fakeStore(servedFiles(model, bytes));
    await downloadModel(model, store);
    store.saved.delete(fileUrl(model, model.files[1] as BrowserModel['files'][number]));
    expect(await modelState(model, store)).toBe('partial');
  });

  it('reports a stopped download as stopped', async () => {
    const { model, bytes } = tinyModel(['weights']);
    const store = fakeStore(servedFiles(model, bytes));
    const controller = new AbortController();
    controller.abort();
    await expect(downloadModel(model, store, { signal: controller.signal })).rejects.toMatchObject({
      kind: 'aborted',
    });
  });
});

describe('download store', () => {
  it('tracks the state of each catalog model', async () => {
    setModelStore(fakeStore(new Map()));
    await useModelDownloads.getState().refresh();
    const states = useModelDownloads.getState().states;
    expect(Object.keys(states)).toEqual(BROWSER_MODELS.map((model) => model.id));
    expect(new Set(Object.values(states))).toEqual(new Set(['missing']));
  });

  it('keeps the error of a failed download for that model', async () => {
    const { model, bytes } = tinyModel(['weights']);
    setModelStore(fakeStore(servedFiles(model, bytes), (_, data) => data.slice(1)));
    expect(await useModelDownloads.getState().start(model)).toBe(false);
    expect(useModelDownloads.getState().errors['tiny']).toMatch(/incomplete/);
    expect(useModelDownloads.getState().progress['tiny']).toBeUndefined();
  });
});

describe('BrowserProvider', () => {
  function fakeEngine(
    chunks: unknown[],
  ): BrowserEngine & { params: Record<string, unknown>[]; loads: number } {
    const engine = {
      params: [] as Record<string, unknown>[],
      loads: 0,
      load: () => {
        engine.loads += 1;
        return Promise.resolve();
      },
      stream: (params: Record<string, unknown>) => {
        engine.params.push(params);
        return Promise.resolve(
          (async function* () {
            for (const chunk of chunks) {
              await Promise.resolve();
              yield chunk;
            }
          })(),
        );
      },
      unload: () => Promise.resolve(),
    };
    return engine;
  }

  it('sends the same OpenAI-style request and reads the reply', async () => {
    const engine = fakeEngine([
      {
        choices: [{ delta: { content: '<tool_call><function=next_step></function></tool_call>' } }],
      },
      { choices: [], usage: { prompt_tokens: 460, completion_tokens: 14 } },
    ]);
    const model = BROWSER_MODELS[0] as BrowserModel;
    const provider = new BrowserProvider({ model, context: 4096, thinking: false, engine });
    expect(provider.label).toBe(`${model.name} · this device`);
    const result = await provider.chat({
      messages: [{ role: 'user', content: 'what next?' }],
      tools: [{ name: 'next_step', description: 'd', parameters: { type: 'object' } }],
    });
    expect(result.toolCalls[0]?.name).toBe('next_step');
    expect(result.usage).toEqual({ prompt: 460, completion: 14 });
    expect(engine.loads).toBe(1);
    expect(engine.params[0]).toMatchObject({
      tool_choice: 'auto',
      stream_options: { include_usage: true },
      chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'user', content: 'what next?' }],
    });
    expect(engine.params[0]).not.toHaveProperty('return_progress');
  });

  it('reports prompt progress in steps and clears it when the reply starts', async () => {
    const ticks: (number | string | null)[] = [];
    const engine = fakeEngine([
      { prompt_progress: { processed: 0, total: 100 }, choices: [] },
      { prompt_progress: { processed: 26, total: 100 }, choices: [] },
      { prompt_progress: { processed: 28, total: 100 }, choices: [] },
      { prompt_progress: { processed: 9, total: 100 }, choices: [] },
      { prompt_progress: { processed: 101, total: 100 }, choices: [] },
      { prompt_progress: { processed: 66, total: 100 }, choices: [] },
      { choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] },
      { prompt_progress: { processed: 99, total: 100 }, choices: [] },
    ]);
    const provider = new BrowserProvider({
      model: tinyModel(['weights']).model,
      context: 32768,
      thinking: false,
      engine,
      onPromptProgress: (percent) => ticks.push(percent),
    });
    const reply = await provider.chat({
      messages: [{ role: 'user', content: 'Hello' }],
      onText: (text) => ticks.push(text),
    });
    expect(engine.params[0]).toMatchObject({ return_progress: true });
    expect(ticks).toEqual([0, 20, 60, null, '你好']);
    expect(reply).toMatchObject({ content: '你好', finish: 'stop' });
  });

  it('clears prompt progress when the browser stops before answering', async () => {
    const ticks: (number | null)[] = [];
    const engine = fakeEngine([]);
    const controller = new AbortController();
    engine.stream = () => {
      controller.abort();
      return Promise.reject(new Error('Stopped reading the prompt'));
    };
    const provider = new BrowserProvider({
      model: tinyModel(['weights']).model,
      context: 32768,
      thinking: false,
      engine,
      onPromptProgress: (percent) => ticks.push(percent),
    });
    await expect(provider.chat({ messages: [], signal: controller.signal })).rejects.toMatchObject({
      kind: 'aborted',
    });
    expect(ticks).toEqual([0, null]);
  });

  it('explains a model that will not load', async () => {
    const engine = fakeEngine([]);
    engine.load = () => Promise.reject(new Error('out of memory'));
    const provider = new BrowserProvider({
      model: BROWSER_MODELS[0] as BrowserModel,
      context: 4096,
      thinking: false,
      engine,
    });
    await expect(provider.chat({ messages: [] })).rejects.toMatchObject({
      kind: 'no-model',
      message: 'out of memory',
    });
  });
});
