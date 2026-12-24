// Read-only smoke test on the public origin. No physical microphone or learner profile.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const root = new URL(process.argv[2]);
assert(root.protocol === 'https:' && root.pathname.endsWith('/'));
const revision = process.argv[3];
if (revision) {
  for (let retry = 0; ; retry++) {
    try {
      const response = await fetch(new URL('revision.txt?t=' + Date.now(), root), {
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok && (await response.text()).trim() === revision) break;
    } catch (error) {
      console.warn(error.message);
    }
    if (retry === 39) throw new Error('Expected revision has not reached ' + root.href);
    await wait(15000);
  }
}
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : 'chrome',
  executablePath: process.env.CHROME_PATH,
  args: ['--use-fake-device-for-media-stream'],
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await context.grantPermissions(['microphone'], { origin: root.origin });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  page.on('pageerror', (error) => console.warn('Page error', error.message));
  const response = await page.goto(new URL('learn/story/lore-mo', root).href, {
    waitUntil: 'domcontentloaded',
  });
  assert(response.ok(), 'Cold story link returned ' + response.status());
  await page.locator('#story-questions').waitFor({ state: 'attached' });
  assert(new URL(page.url()).pathname.replace(/\/$/, '').endsWith('/learn/story/lore-mo'));
  // The first install includes thousands of voice and art files. Allow slow
  // hosts to keep making progress, but report a stalled or rejected install.
  let previous = -1;
  let lastChange = Date.now();
  let reloaded = false;
  const deadline = lastChange + 20 * 60_000;
  for (;;) {
    const state = await page.evaluate(async () => {
      if (navigator.serviceWorker.controller) return { ready: true };
      const registration = await navigator.serviceWorker.getRegistration();
      const key = (await caches.keys()).find((name) => name.includes('precache'));
      const entries = key ? await (await caches.open(key)).keys() : [];
      return {
        ready: false,
        count: entries.length,
        installing: registration?.installing?.state,
        waiting: registration?.waiting?.state,
        active: registration?.active?.state,
        scope: registration?.scope,
        last: entries.length ? new URL(entries.at(-1).url).pathname : null,
      };
    });
    if (state.ready) break;
    console.log('Offline installation', state);
    // A browser can have an activated worker before the original cold page
    // acquires its controller. Verify a real navigation through that worker.
    if (state.active === 'activated' && !reloaded) {
      reloaded = true;
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#story-questions').waitFor({ state: 'attached' });
      continue;
    }
    if (state.count > previous) lastChange = Date.now();
    previous = state.count;
    assert(Date.now() < deadline && Date.now() - lastChange < 120000, 'Offline install stalled');
    await wait(10000);
  }
  const report = await page.evaluate(async () => {
    const media = await navigator.mediaDevices.getUserMedia({ audio: true });
    const microphone = media.getAudioTracks().some((t) => t.readyState === 'live');
    media.getTracks().forEach((t) => t.stop());
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    return {
      microphone,
      webgpu: !!adapter,
      scope: (await navigator.serviceWorker.ready).scope,
      caches: await caches.keys(),
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
  console.log(root.href, report);
  assert(report.microphone && report.caches.length && report.overflow <= 1);
  assert.equal(report.scope, root.href);
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.setOffline(true);
  const offline = await page.goto(new URL('learn', root).href, { waitUntil: 'domcontentloaded' });
  assert(offline.ok() && offline.fromServiceWorker());
  await page.locator('h1').first().waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const fast = await context.newPage();
  for (const route of ['me/ai?threads=1', 'me/ai/?threads=1']) {
    const url = new URL(route, root);
    const navigation = await fast.goto(url.href, { waitUntil: 'domcontentloaded' });
    assert(navigation.ok() && navigation.fromServiceWorker(), `Offline AI tab failed at ${url}`);
    await fast.locator('h1').first().waitFor({ timeout: 15000 });
    const isolated = await fast.evaluate(
      () => crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined',
    );
    assert(isolated, `Shared memory unavailable at ${url}`);
  }
  assert(!(await page.evaluate(() => crossOriginIsolated)));
  console.log('Both offline AI settings URLs support shared memory');
  await fast.close();
} finally {
  await browser.close();
}
