// Run after Workbox builds its manifest. Route copies are for cold navigation
// on static servers and must not turn into hundreds of duplicate cache entries.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROUTES } from './app-pages.mjs';

const out = process.argv[2] || 'dist';
const base = process.env.BASE_PATH;
const html = await readFile(join(out, 'index.html'), 'utf8');
const manifest = JSON.parse(await readFile(join(out, 'manifest.webmanifest'), 'utf8'));
if (
  !base ||
  manifest.scope !== base ||
  manifest.start_url !== base ||
  !html.includes(`src="${base}assets/`) ||
  !html.includes(`src="${base}registerSW.js"`)
) {
  throw new Error('Unexpected application mount or missing service worker');
}
const paths = new Set(
  ROUTES.filter(([name]) => name !== 'missing')
    .map(([, path]) => path.split('?')[0])
    .filter(Boolean)
    .map(decodeURIComponent),
);
for (const folder of ['clips', 'course', 'talk']) {
  for (const file of await readdir(join('content', folder))) {
    if (!file.endsWith('.json')) continue;
    const data = JSON.parse(await readFile(join('content', folder, file), 'utf8'));
    const groups =
      folder === 'talk'
        ? [['talk', [data]]]
        : folder === 'clips'
          ? [['clips', data.clips]]
          : [
              ['learn', data.lessons],
              ['learn', data.sets],
              ['learn/test', data.tests],
              ['learn/story', data.stories],
            ];
    for (const [prefix, rows] of groups) {
      for (const { id } of rows ?? []) {
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id))
          throw new Error(`Invalid id in ${file}`);
        paths.add(`${prefix}/${id}`);
      }
    }
  }
}
for (const path of paths) {
  const dir = join(out, path);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), html);
}
console.log(`Prepared ${paths.size} deep links at ${base}`);

// Workbox installs sequentially. A distant CDN can exceed the browser's
// install lifetime on thousands of small scene and pronunciation assets. Pass the
// actual precache order to the bounded read-ahead in install-retry.js.
const workerPath = join(out, 'sw.js');
const worker = await readFile(workerPath, 'utf8');
const media = Array.from(
  worker.matchAll(/\burl:"((?:scenes|pronunciation)\/[\w./-]+\.(?:mp3|webp))"/g),
  (m) => m[1],
);
if (
  !media.some((path) => path.startsWith('scenes/')) ||
  !media.some((path) => path.startsWith('pronunciation/'))
)
  throw new Error('Missing learning media in service worker');
await writeFile(workerPath, 'self.precacheOrder=' + JSON.stringify(media) + ';\n' + worker);
