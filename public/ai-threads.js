/* Loaded before Workbox routes. Only an explicit AI tab uses isolation.
 * Ordinary navigations and asset requests stay with Workbox. */
(() => {
  const scope = globalThis.registration.scope;
  const entry = new URL('me/ai?threads=1', scope).href;
  // Static hosts can redirect a cold settings link to the directory form.
  const directoryEntry = new URL('me/ai/?threads=1', scope).href;
  const shell = new URL('index.html', scope).href;
  globalThis.addEventListener('fetch', (event) => {
    const { request } = event;
    if (
      request.mode !== 'navigate' ||
      request.method !== 'GET' ||
      (request.url !== entry && request.url !== directoryEntry)
    ) {
      return;
    }
    event.stopImmediatePropagation();
    event.respondWith(
      (async () => {
        // Workbox appends a revision to the precached index URL.
        const response =
          (await globalThis.caches.match(shell, { ignoreSearch: true })) ?? (await fetch(shell));
        if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html'))
          return response;
        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        return new Response(response.body, { headers, status: response.status });
      })(),
    );
  });
})();
