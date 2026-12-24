// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

function installing(statuses: number[], precacheOrder: string[] = []) {
  const scope = 'https://example.org/app/';
  const listeners = new Map<string, () => void>();
  const fetch = vi.fn(async () => {
    const status = statuses.shift() ?? 503;
    if (status === 0) throw new TypeError('offline');
    return Promise.resolve(new Response(null, { status }));
  });
  const worker = {
    fetch,
    precacheOrder,
    registration: { scope },
    Request,
    Response,
    TypeError,
    addEventListener: (event: string, handler: () => void) => listeners.set(event, handler),
    setTimeout: (done: () => void) => {
      done();
    },
  };
  runInNewContext(readFileSync('public/install-retry.js', 'utf8'), worker);
  listeners.get('install')?.();
  return {
    fetch,
    request: (url = scope + 'scenes/line.mp3', method = 'GET') =>
      (worker.fetch as typeof globalThis.fetch)(new Request(url, { method })),
    activate: () => listeners.get('activate')?.(),
  };
}
it('recovers from temporary download failures only during installation', async () => {
  const w = installing([503, 0, 200, 502, 200]);
  expect((await w.request()).status).toBe(200);
  expect(w.fetch).toHaveBeenCalledTimes(3);
  w.activate();
  expect((await w.request()).status).toBe(502);
  expect(w.fetch).toHaveBeenCalledTimes(4);
});
it('stops retrying and propagates the final failure', async () => {
  const w = installing([]);
  expect((await w.request()).status).toBe(503);
  expect(w.fetch).toHaveBeenCalledTimes(4);
});
it('leaves missing resources, outside requests and writes alone', async () => {
  const w = installing([404, 503, 503]);
  expect((await w.request()).status).toBe(404);
  await w.request('https://example.org/other/a');
  await w.request('https://example.org/app/write', 'POST');
  expect(w.fetch).toHaveBeenCalledTimes(3);
});

it('caches a readable CDN redirect under the local asset URL even on the last retry', async () => {
  const w = installing([]);
  const cdn = new Response('image bytes', { headers: { 'content-type': 'image/webp' } });
  Object.defineProperties(cdn, {
    redirected: { value: true },
    type: { value: 'cors' },
    url: { value: 'https://storage.example.org/image.webp?temporary' },
  });
  const busy = new Response(null, { status: 503 });
  w.fetch
    .mockResolvedValueOnce(busy)
    .mockResolvedValueOnce(busy)
    .mockResolvedValueOnce(busy)
    .mockResolvedValueOnce(cdn);
  const asset = await w.request('https://example.org/app/scenes/hill.webp');
  expect(asset.redirected).toBe(false);
  expect(asset.url).toBe('');
  expect(asset.headers.get('content-type')).toBe('image/webp');
  expect(await asset.text()).toBe('image bytes');
});

it('does not rewrite opaque responses or direct requests outside the worker scope', async () => {
  const w = installing([]);
  const opaque = new Response();
  Object.defineProperties(opaque, { redirected: { value: true }, type: { value: 'opaque' } });
  w.fetch.mockResolvedValueOnce(opaque);
  expect(await w.request()).toBe(opaque);
  const outside = new Response();
  Object.defineProperties(outside, { redirected: { value: true }, type: { value: 'cors' } });
  w.fetch.mockResolvedValueOnce(outside);
  expect(await w.request('https://other.example.org/image.webp')).toBe(outside);
});

it('reads ahead at most eight fresh media files and consumes each response once', async () => {
  const paths = Array.from(
    { length: 12 },
    (_, i) => (i < 4 ? 'scenes/' : 'pronunciation/') + String(i) + '.mp3',
  );
  const w = installing(Array<number>(12).fill(200), paths);
  for (const [i, path] of paths.entries()) {
    expect((await w.request('https://example.org/app/' + path)).status).toBe(200);
    expect(w.fetch).toHaveBeenCalledTimes(Math.min(12, i + 9));
  }
});
