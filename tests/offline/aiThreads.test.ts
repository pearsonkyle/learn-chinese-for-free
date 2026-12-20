// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

interface NavigationEvent {
  request: { url: string; mode: string; method: string };
  respondWith: (response: Promise<Response>) => void;
  stopImmediatePropagation: () => void;
}

function worker(scope: string) {
  const listeners = new Map<string, (event: NavigationEvent) => void>();
  const cached = vi.fn(() =>
    Promise.resolve(
      new Response('<main>Settings</main>', { headers: { 'content-type': 'text/html' } }),
    ),
  );
  runInNewContext(readFileSync('public/ai-threads.js', 'utf8'), {
    caches: { match: cached },
    registration: { scope },
    addEventListener: (name: string, callback: (event: NavigationEvent) => void) =>
      listeners.set(name, callback),
    URL,
    Response,
    Headers,
  });
  function request(url: string) {
    const event = {
      request: { url, mode: 'navigate', method: 'GET' },
      respondWith: vi.fn<(response: Promise<Response>) => void>(),
      stopImmediatePropagation: vi.fn(),
    };
    listeners.get('fetch')?.(event);
    return event;
  }
  return { request, cached };
}

it.each(['https://example.org/', 'https://example.org/project/'])(
  'isolates only the opted-in AI navigation under %s',
  async (scope) => {
    const { request, cached } = worker(scope);
    for (const route of ['me/ai?threads=1', 'me/ai/?threads=1']) {
      const event = request(scope + route);
      expect(event.stopImmediatePropagation).toHaveBeenCalledOnce();
      const response = await event.respondWith.mock.calls[0]?.[0];
      expect(response?.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
      expect(response?.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
      expect(await response?.text()).toContain('Settings');
    }
    expect(cached).toHaveBeenCalledWith(scope + 'index.html', { ignoreSearch: true });
    for (const route of ['me/ai/', 'me/ai?threads=0', 'learn?threads=1']) {
      expect(request(scope + route).respondWith).not.toHaveBeenCalled();
    }
  },
);
