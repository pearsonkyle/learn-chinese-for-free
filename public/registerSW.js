/* global document, window */

/* An interrupted first install can leave a complete or partial precache. Retry
 * the same worker a bounded number of times; Workbox reuses valid cached files. */
(() => {
  const script = document.currentScript;
  if (!script || script.dataset.mode === 'development' || !('serviceWorker' in navigator)) return;
  const base = new URL('.', script.src);
  const workers = navigator.serviceWorker;
  const workerUrl = new URL('sw.js', base).href;
  const observed = new WeakSet();
  const registrations = new WeakSet();
  let attempts = 0;
  let timer = null;

  function retry() {
    if (attempts >= 3 || timer !== null || workers.controller?.scriptURL === workerUrl) return;
    timer = setTimeout(() => {
      timer = null;
      void register();
    }, 1500 * attempts);
  }

  function observe(registration) {
    const installing = registration.installing;
    if (!installing) {
      if (!registration.active && !registration.waiting) retry();
      return;
    }
    if (observed.has(installing)) return;
    observed.add(installing);
    const stateChanged = () => {
      if (installing.state === 'redundant' && !registration.active && !registration.waiting)
        retry();
    };
    installing.addEventListener('statechange', stateChanged);
    stateChanged();
  }

  async function register() {
    if (attempts >= 3) return;
    attempts++;
    try {
      const registration = await workers.register(workerUrl, { scope: base.pathname });
      if (!registrations.has(registration)) {
        registrations.add(registration);
        registration.addEventListener('updatefound', () => observe(registration));
      }
      observe(registration);
    } catch (error) {
      console.warn('Offline installation could not start', error);
      retry();
    }
  }

  if (document.readyState === 'complete') void register();
  else window.addEventListener('load', register, { once: true });
})();
