// Airplane-mode check of the production build in headless Chrome. On a fresh
// profile it waits for the offline saver to store everything (the learning
// packs, speech recognition, voices, translation), turns the network off, then
// opens every page and fails on any request that did not succeed or went to
// another site. With the real models present (after `npm run models`) it also
// translates a sentence and reads it aloud with the network off.
//
// Run after a build: npm run build && npm run e2e:offline
// Without the models it serves small made-up model files instead, which checks
// that they are saved and kept, but not that they run.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { ROUTES, seedInPage, seedRows } from './app-pages.mjs';

const speechSample = process.env.TRANSLATOR_TEST_WAV;
const PORT = 4174;
const ORIGIN = `http://127.0.0.1:${String(PORT)}`;
const BASE = `${ORIGIN}${process.env.BASE_PATH || '/free-live-translator/'}`;
const REAL_MODELS = ['sherpa', 'mt', 'tts'].every((dir) => existsSync(`dist/${dir}/manifest.json`));
/** Saving the real models (about 650 MB) from the local server takes a few minutes. */
const SAVE_TIMEOUT = REAL_MODELS ? 20 * 60_000 : 3 * 60_000;
/** A word and a character's stroke order that only the optional packs have. */
const RARE_WORD = '一价';
const RARE_CHAR = '饕';

const preview = spawn(
  'npx',
  ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
  // Its own process group, so stopping it also stops the server npx started.
  { stdio: 'ignore', detached: true },
);

function stopPreview() {
  try {
    process.kill(-preview.pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(BASE)).ok) {
        return;
      }
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error('Preview server did not start');
}

function entry(path, bytes) {
  return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Small stand-in model files with the same manifests as scripts/fetch-*.mjs write. */
function fakeModels() {
  const files = new Map();
  const add = (dir, path, size) => {
    const bytes = randomBytes(size);
    files.set(`${dir}/${path}`, bytes);
    return entry(path, bytes);
  };
  const speechParts = [add('sherpa', 'data.part0', 300_000), add('sherpa', 'data.part1', 200_000)];
  const speech = {
    version: 'test',
    files: {
      glue: add('sherpa', 'glue.js', 40_000),
      asr: add('sherpa', 'asr.js', 20_000),
      vad: add('sherpa', 'vad.js', 20_000),
      wasm: add('sherpa', 'runtime.wasm', 200_000),
    },
    data: { size: 500_000, parts: speechParts },
  };
  const mtFile = (model, name) => {
    const path = `models/${model}/${name}`;
    const part = add('mt', `${path}.part0`, 150_000);
    return { path, size: part.size, sha256: part.sha256, parts: [part] };
  };
  const translation = {
    model: 'test/zh-en',
    reverseModel: 'test/en-zh',
    revision: 'test',
    ort: 'test',
    files: [mtFile('test/zh-en', 'model.onnx'), mtFile('test/en-zh', 'model.onnx')],
  };
  const voice = (id) => {
    const part = add('tts', `voices/${id}.part0`, 120_000);
    return {
      id,
      files: [{ path: `${id}/model.onnx`, size: part.size }],
      bundle: { size: part.size, parts: [part] },
    };
  };
  const voices = {
    version: 'test',
    runtime: {
      glue: add('tts', 'glue.js', 30_000),
      api: add('tts', 'api.js', 10_000),
      wasm: add('tts', 'runtime.wasm', 150_000),
    },
    voices: [voice('zh-huayan'), voice('zh-cast'), voice('yue-xiaomai'), voice('en-lessac')],
  };
  files.set('sherpa/manifest.json', Buffer.from(JSON.stringify(speech)));
  files.set('mt/manifest.json', Buffer.from(JSON.stringify(translation)));
  files.set('tts/manifest.json', Buffer.from(JSON.stringify(voices)));
  return files;
}

/** Everything that went wrong on the network or in the page, by page. */
function watch(context) {
  const problems = [];
  let where = 'start';
  context.on('request', (request) => {
    const url = request.url();
    if (!url.startsWith(ORIGIN) && !url.startsWith('blob:') && !url.startsWith('data:')) {
      problems.push(`${where}: request to another site: ${url}`);
    }
  });
  context.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? '';
    // A navigation cancels what the page before it was still loading.
    if (!reason.includes('ERR_ABORTED')) {
      problems.push(`${where}: failed ${request.url()} (${reason})`);
    }
  });
  context.on('response', (response) => {
    if (response.status() >= 400) {
      problems.push(`${where}: HTTP ${String(response.status())} ${response.url()}`);
    }
  });
  context.on('weberror', (error) => {
    problems.push(`${where}: ${error.error().message}`);
  });
  return {
    problems,
    current: () => where,
    at: (name) => {
      where = name;
    },
  };
}

async function phase(page) {
  return page.locator('.sync-status').getAttribute('data-phase');
}

let context;
let log;
let failed = false;
try {
  await waitForServer();
  // A fresh temporary profile uses normal disk storage for all three languages.
  context = await chromium.launchPersistentContext('', {
    viewport: { width: 1280, height: 800 },
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    executablePath: process.env.CHROME_PATH,
    args: [
      '--no-sandbox',
      ...(speechSample
        ? [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            '--use-file-for-fake-audio-capture=' + speechSample,
          ]
        : []),
    ],
  });

  log = watch(context);
  if (!REAL_MODELS) {
    const files = fakeModels();
    console.log('No models in dist/: serving made-up model files to the saver.');
    await context.route(`${BASE}{sherpa,mt,tts}/**`, async (route) => {
      const path = route.request().url().slice(BASE.length);
      const body = files.get(path);
      await (body
        ? route.fulfill({
            body,
            contentType: path.endsWith('.json') ? 'application/json' : 'application/octet-stream',
          })
        : route.fulfill({ status: 404, body: '' }));
    });
  }
  // Records each clip the app plays, so reading aloud can be checked without speakers.
  await context.addInitScript(() => {
    window.__played = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.__played.push(this.buffer ? this.buffer.duration : 0);
      return start.apply(this, args);
    };
  });

  const page = await context.newPage();
  // 1. First visit, online: the app caches itself; a few weeks of progress go in.
  log.at('first visit');
  await page.goto(BASE + 'learn');
  await page.locator('h1').first().waitFor();
  await page.evaluate(() => {
    localStorage.setItem('ui-language', 'en');
  });
  await page.evaluate(seedInPage, await seedRows());
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {
    timeout: 60_000,
  });

  // 2. The offline saver stores the rest by itself.
  const started = Date.now();
  await page.locator('.sync-status[data-phase="done"], .sync-status[data-phase="failed"]').waitFor({
    state: 'attached',
    timeout: SAVE_TIMEOUT,
  });
  await page.goto(BASE + 'me/offline');
  const panel = page.getByRole('region', { name: 'Airplane mode' });
  await panel.getByText(/Ready for airplane mode|could not be saved/).waitFor({ timeout: 60_000 });
  await panel.getByRole('button', { name: /Install all three languages/ }).click();
  await panel.getByText('English voice', { exact: true }).waitFor();
  await panel
    .getByText(/Ready for airplane mode|could not be saved/)
    .waitFor({ timeout: SAVE_TIMEOUT });
  console.log(
    `Saved for offline in ${String(Math.round((Date.now() - started) / 1000))} s:\n${(await panel.locator('li').allInnerTexts()).map((text) => `  ${text.replace(/\s+/g, ' ')}`).join('\n')}`,
  );
  if ((await phase(page)) !== 'done') {
    throw new Error('The offline saver did not finish');
  }
  const unavailable = await panel.getByText('Not in this version').count();
  if (unavailable > 0) {
    throw new Error(`${String(unavailable)} items were not offered by this build`);
  }

  // 3. Airplane mode: every page, opened fresh.
  await context.setOffline(true);
  log.at('offline local AI tab');
  // Exercise the opt-in on small CI runners as well as multicore desktops.
  await page.addInitScript(() => {
    if (location.pathname.endsWith('/me/ai') && navigator.hardwareConcurrency < 4) {
      Object.defineProperty(navigator, 'hardwareConcurrency', { value: 4 });
    }
  });
  await page.goto(BASE + 'me/ai');
  await page.getByRole('button', { name: 'In this browser', exact: true }).click();
  const [fast] = await Promise.all([
    context.waitForEvent('page', { timeout: 15000 }),
    page.getByRole('link', { name: 'Open faster AI in a new tab' }).click(),
  ]);
  await fast
    .getByText('Shared memory is available for local AI in this tab.')
    .waitFor({ timeout: 15000 });
  if (
    !(await fast.evaluate(() => crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined')) ||
    (await page.evaluate(() => crossOriginIsolated))
  ) {
    throw new Error('Only the requested tab should use cross-origin isolation');
  }
  await fast.close();
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  console.log('Offline local AI tab supports shared memory');
  const pages = ROUTES;
  for (const [name, path] of pages) {
    log.at(name);
    await page.goto(BASE + path);
    try {
      await page.locator('h1').first().waitFor({ timeout: 15_000 });
    } catch (error) {
      const state = await page
        .evaluate(async () => ({
          path: location.pathname,
          title: document.title,
          online: navigator.onLine,
          controller: navigator.serviceWorker.controller?.state ?? null,
          workerStates: (await navigator.serviceWorker.getRegistrations()).map((registration) => ({
            scope: registration.scope,
            active: registration.active?.state ?? null,
            waiting: registration.waiting?.state ?? null,
            installing: registration.installing?.state ?? null,
          })),
          body: document.body?.innerText.slice(0, 500) ?? '',
        }))
        .catch(() => ({ path: page.url(), state: 'unavailable' }));
      console.error('Offline route did not render:', name, JSON.stringify(state));
      throw error;
    }
    await page.waitForTimeout(700);
  }
  if (process.argv.includes('--stories')) {
    const stories = readdirSync('content/course')
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => JSON.parse(readFileSync('content/course/' + name, 'utf8')).stories ?? []);
    for (const story of stories) {
      log.at(story.id);
      await page.goto(BASE + 'learn/story/' + story.id);
      for (const language of ['Mandarin', 'Cantonese']) {
        await page.locator('.story-bar').getByText(language, { exact: true }).click();
        await page.locator('.story-lines rt').first().waitFor();
        const missing = await page
          .locator('.story-lines button.word')
          .evaluateAll((words) =>
            words
              .filter((w) => !w.querySelector('rt')?.textContent.trim())
              .map((w) => w.textContent),
          );
        if (missing.length)
          throw new Error(
            story.id + ' ' + language + ' missing readings for ' + missing.join(', '),
          );
        if ((await page.locator('.story-line').count()) !== story.lines.length)
          throw new Error(story.id + ' missing lines');
      }
    }
    console.log('Offline stories in both languages:', stories.length);
  }
  log.at('all illustrated scenes');
  await page.goto(BASE + 'clips?language=both');
  const recordings = readdirSync('dist/scenes/audio').filter((file) => file.endsWith('.mp3'));
  await page.evaluate(async (files) => {
    const audio = new OfflineAudioContext(1, 1, 24000);
    async function check(file) {
      const response = await fetch('scenes/audio/' + file);
      if (!response.ok) throw new Error('Offline recording missing: ' + file);
      const buffer = await audio.decodeAudioData(await response.arrayBuffer());
      const samples = buffer.getChannelData(0);
      let energy = 0;
      let clipped = 0;
      for (const sample of samples) {
        energy += sample * sample;
        if (Math.abs(sample) >= 1) clipped++;
      }
      // A clean level over the whole file can hide an abrupt cut mid-vowel.
      const end = samples.subarray(-Math.round(buffer.sampleRate * 0.02));
      const tailRms = Math.sqrt(end.reduce((sum, value) => sum + value * value, 0) / end.length);
      if (tailRms > 0.035) throw new Error('Check the final 20 ms of ' + file);
      if (
        !(energy / samples.length > 0.00001) ||
        clipped > samples.length * 0.002 ||
        buffer.duration < 0.25 ||
        buffer.duration > 9
      ) {
        throw new Error('Check recording level or duration: ' + file);
      }
    }
    for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(check));
  }, recordings);
  console.log('Decoded offline recordings', recordings.length);
  await page.locator('.scene-card .cel-actor').first().waitFor();
  const pictures = await page
    .locator('.scene-card image')
    .evaluateAll((layers) =>
      Array.from(new Set(layers.map((layer) => layer.getAttribute('href')))),
    );
  // Include one-off props, transitions, portraits and final frames as well as the live card URLs.
  const artwork = new Set(pictures.map((path) => new URL(path, BASE).href));
  for (const file of readdirSync('dist/scenes')) {
    if (file.endsWith('.webp')) artwork.add(BASE + 'scenes/' + file);
  }
  await page.evaluate(
    async (paths) => {
      async function decode(path) {
        const img = new Image();
        img.src = path;
        await img.decode();
        if (!img.naturalWidth || !img.naturalHeight) throw new Error('Empty artwork: ' + path);
      }
      for (let i = 0; i < paths.length; i += 12)
        await Promise.all(paths.slice(i, i + 12).map(decode));
    },
    [...artwork],
  );
  console.log('Offline scene layers decoded:', artwork.size);
  log.at('digit fallback');
  await page.goto(BASE + 'clips/count-01');
  await page.locator('.number-strip > summary').click();
  await page.evaluate(() => {
    const original = window.fetch;
    window.digitRequests = [];
    window.fetch = (url, init) => {
      if (String(url).includes('scenes/audio/')) {
        window.digitRequests.push(String(url).split('/').pop());
        if (String(url).includes('solo-'))
          return Promise.resolve(new Response(null, { status: 404 }));
      }
      return original(url, init);
    };
  });
  await page.locator('.digit-buttons button').nth(3).click();
  await page.waitForFunction(() => window.__played.length > 0);
  const attempts = await page.evaluate(() => window.digitRequests);
  if (!attempts[0]?.startsWith('solo-') || attempts[1] !== 'digit-3.mp3')
    throw new Error('Incorrect digit playback order: ' + attempts.join(', '));
  log.at('paused clinic scene');
  await page.goto(BASE + 'clips/doctor');
  await page.getByRole('button', { name: 'Play', exact: true }).first().click();
  await page.waitForFunction(() => window.__played[0] > 0);
  await page.getByRole('button', { name: 'Pause', exact: true }).first().click();
  const caption = page.locator('.scene-caption');
  await caption.waitFor({ state: 'visible' });
  if (
    !(await caption.locator('.cap-char').count()) ||
    (await page.locator('.scene-art.playing').count())
  ) {
    throw new Error('A paused scene needs a still picture and a visible caption');
  }
  await page.locator('.clip-card .scene-english').waitFor({ state: 'visible' });
  if (await page.locator('.clip-media .scene-english').count())
    throw new Error('Unexpected English under scene');
  const words = page.locator('.clip-media .spoken-word');
  if ((await words.count()) !== (await page.locator('.clip-card .spoken-word').count()))
    throw new Error('Pronunciation rows differ');
  const before = await page.evaluate(() => window.__played.length);
  await words.first().click();
  await page.waitForFunction((n) => window.__played.length > n, before);
  if (
    !(await page.evaluate(
      () => window.__played.at(-1) > 0 && window.__played.at(-1) < window.__played[0],
    ))
  )
    throw new Error('Expected an isolated word from the recording');
  if (REAL_MODELS) {
    log.at('continuous episode playback');
    await page.goto(BASE + 'clips/river-01');
    await page.getByRole('checkbox', { name: 'Play next episode' }).check();
    const nextLine = page.getByRole('button', { name: 'Next line', exact: true });
    for (let i = 0; i < 16 && (await nextLine.isEnabled()); i++) await nextLine.click();
    await page.getByRole('button', { name: 'Play', exact: true }).first().click();
    await page.waitForURL('**/clips/river-02', { timeout: 60_000 });
    await page.waitForFunction(() => window.__played.length >= 2);
    await page.getByRole('button', { name: 'Pause', exact: true }).first().click();
  }
  log.at('painted vocabulary');
  await page.goto(BASE + 'dictionary/' + encodeURIComponent('咖啡'));
  await page
    .locator('.word-picture img')
    .first()
    .evaluate((img) => img.decode());
  const speakers = Array.from({ length: 4 }, (_, i) => [`Female ${i + 1}`, `Male ${i + 1}`]).flat();
  const comparison = page.getByRole('group', { name: 'Compare Mandarin voices' }).first();
  for (const name of speakers) {
    const count = await page.evaluate(() => window.__played.length);
    await comparison.getByRole('button', { name, exact: true }).click();
    await page.waitForFunction((n) => window.__played.length > n, count);
  }

  log.at('offline Pinyin comparison');
  await page.goto(BASE + 'tones?sounds');
  const beforeSound = await page.evaluate(() => window.__played.length);
  await page.getByRole('button', { name: 'tī', exact: true }).click();
  await page.waitForFunction((n) => window.__played.length > n, beforeSound);
  for (const name of speakers) {
    const count = await page.evaluate(() => window.__played.length);
    await comparison.getByRole('button', { name, exact: true }).click();
    await page.waitForFunction(
      (n) => window.__played.length > n && window.__played.at(-1) > 0,
      count,
    );
  }
  const normalDuration = await page.evaluate(() => window.__played.at(-1));
  const beforeSlow = await page.evaluate(() => window.__played.length);
  await comparison.getByRole('checkbox', { name: 'Slow playback' }).check();
  await comparison.getByRole('button', { name: 'Male 4', exact: true }).click();
  await page.waitForFunction((n) => window.__played.length > n, beforeSlow);
  const slowDuration = await page.evaluate(() => window.__played.at(-1));
  if (Math.abs(slowDuration * 0.75 - normalDuration) > 0.01) {
    throw new Error('Expected the same Pinyin voice at 0.75× speed');
  }
  await comparison.getByRole('checkbox', { name: 'Slow playback' }).uncheck();
  const beforeVoiceContrast = await page.evaluate(() => window.__played.length);
  await comparison.getByRole('button', { name: 'Play female then male', exact: true }).click();
  await page.waitForFunction((n) => window.__played.length >= n + 2, beforeVoiceContrast);
  const beforePair = await page.evaluate(() => window.__played.length);
  await comparison.getByRole('checkbox', { name: 'Play both sounds' }).check();
  await comparison.getByRole('button', { name: 'Female 1', exact: true }).click();
  await page.waitForFunction((n) => window.__played.length >= n + 2, beforePair);

  log.at('offline beginner vocabulary comparison');
  await page.goto(BASE + 'dictionary/' + encodeURIComponent('银行'));
  const bankVoices = page.getByRole('group', { name: 'Compare Mandarin voices' }).first();
  for (const name of ['Female 4', 'Male 4']) {
    const count = await page.evaluate(() => window.__played.length);
    await bankVoices.getByRole('button', { name, exact: true }).click();
    await page.waitForFunction((n) => window.__played.length > n, count);
  }

  log.at('offline shadowing pronunciation');
  await page.goto(BASE + 'speak');
  await page.getByRole('combobox', { name: 'Lines' }).selectOption('unit:hsk1-u5');
  const shadowing = page.getByRole('group', { name: 'Compare Mandarin voices' });
  for (const button of [
    page.getByRole('button', { name: 'Listen', exact: true }),
    page.getByRole('button', { name: 'Slowly', exact: true }),
    shadowing.getByRole('button', { name: 'Female 2', exact: true }),
    shadowing.getByRole('button', { name: 'Male 4', exact: true }),
  ]) {
    const count = await page.evaluate(() => window.__played.length);
    await button.click();
    await page.waitForFunction(
      (n) => window.__played.length > n && window.__played.at(-1) > 0,
      count,
    );
  }

  log.at('offline story pronunciation');
  for (const [story, line] of [
    ['hsk1-saturday', 4],
    ['hsk1-cafe', 5],
    ['hsk1-dates', 8],
    ['hsk1-talent', 4],
    ['hsk1-phone', 4],
    ['hsk2-travel', 2],
    ['hsk2-team', 5],
  ]) {
    await page.goto(BASE + 'learn/story/' + story);
    const storyLine = page.locator('.story-line').filter({
      has: page.getByRole('button', { name: `Play line ${line}`, exact: true }),
    });
    await storyLine.locator('summary').click();
    for (const name of ['Female 4', 'Male 4']) {
      const count = await page.evaluate(() => window.__played.length);
      await storyLine.getByRole('button', { name, exact: true }).click();
      await page.waitForFunction(
        (n) => window.__played.length > n && window.__played.at(-1) > 0,
        count,
      );
    }
  }

  log.at('offline writing and counting pronunciation');
  for (const route of ['write/' + encodeURIComponent('好'), 'clips/count-01']) {
    await page.goto(BASE + route);
    const counting = route === 'clips/count-01';
    const strip = page.locator('.number-strip');
    if (counting) await strip.locator(':scope > summary').click();
    const scope = counting ? strip : page;
    await scope.locator('.practice-voice-details > summary').click();
    const count = await page.evaluate(() => window.__played.length);
    await scope.getByRole('button', { name: 'Male 4', exact: true }).click();
    await page.waitForFunction(
      (n) => window.__played.length > n && window.__played.at(-1) > 0,
      count,
    );
  }

  log.at('offline Classic lesson pronunciation');
  const learnSettings = await page.evaluate(() => {
    const saved = localStorage.getItem('learn-settings');
    localStorage.setItem('learn-settings', JSON.stringify({ experience: 'classic' }));
    return saved;
  });
  for (const [lesson, word, file] of [
    ['hsk1-u6-l3', '图书馆', '56fe-4e66-9986'],
    ['hsk1-u1-l2', '学生', '5b66-751f-xue2-sheng5'],
    ['hsk2-u1-l3', '护照', '62a4-7167'],
    ['hsk2-u5-l2', '检查', '68c0-67e5'],
  ]) {
    await page.goto(BASE + 'learn/' + lesson);
    const wordRow = page.getByRole('row').filter({
      has: page.getByRole('rowheader', { name: word, exact: true }),
    });
    await wordRow.locator('summary').press('Enter');
    for (const [name, id] of [
      ['Female 4', 67],
      ['Male 4', 21],
    ]) {
      const count = await page.evaluate(() => window.__played.length);
      const [response] = await Promise.all([
        page.waitForResponse(BASE + `pronunciation/${file}-${String(id)}.mp3`),
        wordRow.getByRole('button', { name, exact: true }).click(),
      ]);
      if (!response.ok()) throw new Error(`${word}: offline example unavailable for ${name}`);
      await page.waitForFunction(
        (n) => window.__played.length > n && window.__played.at(-1) > 0,
        count,
      );
    }
  }
  await page.goto(BASE + 'learn/f2-l2');
  const neutralTone = page
    .locator('.examples li')
    .filter({ hasText: 'Is mum scolding the horse?' });
  await neutralTone.locator('summary').press('Enter');
  const beforeNeutral = await page.evaluate(() => window.__played.length);
  await neutralTone.getByRole('button', { name: 'Female 4', exact: true }).click();
  await page.waitForFunction((n) => window.__played.length > n, beforeNeutral);

  log.at('offline alternate character reading');
  await page.goto(BASE + 'char/' + encodeURIComponent('行'));
  const hang = page.locator('.reading-group').filter({
    has: page.getByText('Compare Mandarin voices · háng', { exact: true }),
  });
  await hang.locator('summary').press('Enter');
  for (const [name, id] of [
    ['Female 4', 67],
    ['Male 4', 21],
  ]) {
    const count = await page.evaluate(() => window.__played.length);
    const [response] = await Promise.all([
      page.waitForResponse(BASE + `pronunciation/884c-hang2-${String(id)}.mp3`),
      hang.getByRole('button', { name, exact: true }).click(),
    ]);
    if (!response.ok()) throw new Error(`Could not play háng offline for ${name}`);
    await page.waitForFunction((n) => window.__played.length > n, count);
  }
  await page.evaluate((saved) => {
    if (saved === null) localStorage.removeItem('learn-settings');
    else localStorage.setItem('learn-settings', saved);
  }, learnSettings);

  log.at('rare word');
  await page.goto(BASE + `dictionary/${encodeURIComponent(RARE_WORD)}`);
  await page.getByRole('heading', { level: 1, name: RARE_WORD }).waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  if ((await page.getByText('Not in the dictionary.').count()) > 0) {
    throw new Error(`${RARE_WORD} is missing: the full dictionary was not used offline`);
  }
  log.at('rare character');
  await page.goto(BASE + `char/${encodeURIComponent(RARE_CHAR)}`);
  await page.locator('h1').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  if ((await page.getByText(/Stroke order for this character is in/).count()) > 0) {
    throw new Error(`No stroke order for ${RARE_CHAR}: the stroke pack was not used offline`);
  }
  log.at('word sounds');
  // A recorded reading is played on its own; without the pack it is said in a word.
  await page.goto(BASE + `char/${encodeURIComponent('中')}`);
  const zhong = page.getByRole('button', { name: /^Mandarin · Play zhòng$/ });
  await zhong.waitFor({ timeout: 15_000 });
  await zhong.click();
  await page.waitForTimeout(700);

  // 4. With the real models: translate and read aloud with the network off.
  if (REAL_MODELS) {
    log.at('translator');
    // Models already on the device load by themselves, without the download button.
    await page.goto(BASE + 'translate');
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('button')].some(
          (button) => button.textContent.trim() === 'Start listening' && !button.disabled,
        ),
      null,
      { timeout: 300_000 },
    );
    if (speechSample) {
      await page.getByRole('button', { name: 'Start listening' }).click();
      for (const lang of ['English', 'Mandarin', 'Cantonese']) {
        const row = page
          .locator('.transcript li')
          .filter({ has: page.locator('.badge', { hasText: lang }) })
          .first();
        await row.locator('.english:not(.note), .text.shown').waitFor({ timeout: 90000 });
        const pair = await row.locator('.text, .english, .source').allTextContents();
        if (!pair.some((t) => /\p{Script=Han}/u.test(t)) || !pair.some((t) => /[a-z]/iu.test(t)))
          throw new Error('Missing bilingual output for ' + lang);
        console.log('Offline microphone', lang, pair);
      }
      await page.goto(BASE + 'translate');
      await page.getByRole('button', { name: 'Start listening' }).waitFor({ timeout: 90000 });
    }
    const sentence = 'Where is the train station?';
    await page.getByLabel('Type English to show in Chinese').fill(sentence);
    await page.getByRole('button', { name: 'Show in Chinese', exact: true }).click();
    const chinese = page.locator('.transcript .text.shown').first();
    await chinese.waitFor({ timeout: 180_000 });
    const text = (await chinese.innerText()).trim();
    console.log(`Offline: ${sentence} -> ${text}`);
    if (!/[一-鿿]{2,}/.test(text)) {
      throw new Error(`Unexpected translation: ${text}`);
    }
    await page.getByRole('button', { name: 'Save phrase' }).first().click();
    await page.getByRole('button', { name: 'Save to My words' }).click();
    const saved = page.getByText('Saved · My words');
    const problem = page.getByText('Could not save. Check local storage.');
    await saved.or(problem).waitFor();
    if (await problem.isVisible()) throw new Error('Offline phrase save failed');
    const stored = await page.evaluate(async (word) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('learn');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const request = db.transaction('words').objectStore('words').get(word);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      } finally {
        db.close();
      }
    }, text);
    if (stored?.source !== 'translator' || stored.translation !== sentence)
      throw new Error('Saved phrase did not match the offline translation');
    await page
      .locator('.transcript li')
      .first()
      .getByRole('button', { name: 'Read aloud' })
      .click();
    await page.waitForFunction(() => window.__played.length > 0, null, { timeout: 120_000 });
    console.log(
      `Offline: read aloud ${String((await page.evaluate(() => window.__played[0])).toFixed(1))} s`,
    );
  }

  if (log.problems.length > 0) {
    throw new Error(`Problems in airplane mode:\n${log.problems.join('\n')}`);
  }
  console.log(
    `Airplane mode passed: ${String(pages.length)} pages with no failed or outside requests.`,
  );
} catch (error) {
  failed = true;
  if (log) {
    console.error('Failed while checking:', log.current());
    if (log.problems.length) console.error(log.problems.slice(-30).join('\n'));
  }
  console.error(error);
} finally {
  await context?.close();
  stopPreview();
}
process.exit(failed ? 1 : 0);
