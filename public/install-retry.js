/* Workbox installs the entire offline shell in one transaction. A single
 * transient CDN failure must not throw away the rest of the installation.
 * Only the installing worker gets this wrapper. It never handles user traffic.
 */
(() => {
  const worker = globalThis;
  const original = worker.fetch;
  const transient = new Set([408, 429, 500, 502, 503, 504]);
  // A static host may redirect a local asset to its storage CDN. Workbox
  // cannot copy a redirected cross-origin Response. Keep the bytes and
  // headers read through CORS without retaining the expiring redirect URL.
  async function download(request, options) {
    const response = await original.call(worker, request, options);
    if (response.redirected && response.type === 'cors' && response.status === 200) {
      return new Response(response.body, {
        headers: response.headers,
        status: response.status,
        statusText: response.statusText,
      });
    }
    return response;
  }
  worker.addEventListener('install', () => {
    const retry = async (request, options) => {
      if (
        !(request instanceof Request) ||
        request.method !== 'GET' ||
        (options?.method && options.method !== 'GET') ||
        !request.url.startsWith(worker.registration.scope)
      )
        return original.call(worker, request, options);
      for (const delay of [500, 1500, 4000]) {
        try {
          const response = await download(request, options);
          if (!transient.has(response.status)) return response;
          await response.body?.cancel();
        } catch (error) {
          if (request.signal.aborted || options?.signal?.aborted || !(error instanceof TypeError))
            throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      return download(request, options);
    };
    const scope = worker.registration.scope;
    const order = worker.precacheOrder ?? worker.sceneOrder ?? [];
    const positions = new Map(order.map((path, index) => [scope + path, index]));
    const pending = new Map();
    const readAhead = 8;
    // Only on a fresh install. On updates Workbox skips unchanged files.
    worker.fetch = (request, options) => {
      const at = positions.get(request.url);
      if (
        worker.registration.active ||
        at === undefined ||
        request.method !== 'GET' ||
        (options?.method && options.method !== 'GET')
      )
        return retry(request, options);
      const result = pending.get(request.url) ?? retry(request, options);
      pending.delete(request.url);
      for (
        let i = at + 1;
        i < Math.min(at + readAhead + 1, order.length) && pending.size < readAhead;
        i++
      ) {
        const url = scope + order[i];
        if (!pending.has(url)) {
          // Attach rejection handling immediately, retry normally when consumed.
          pending.set(
            url,
            retry(new Request(url, { cache: 'reload' }), options).catch(() => null),
          );
        }
      }
      return result.then((response) => response ?? retry(request, options));
    };
  });
  worker.addEventListener('activate', () => {
    worker.fetch = original;
  });
})();
