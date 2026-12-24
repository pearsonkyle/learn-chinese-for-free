/// <reference types="vitest/config" />
import { copyFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { BASE_PATH, pwaManifest } from './src/config/pwa.ts';

/**
 * onnxruntime-web makes Vite emit its 27 MB default WebAssembly binary. The app
 * loads the runtime from mt/ort/ instead (hash-verified, see scripts/fetch-mt-model.mjs),
 * so the bundled copy is dead weight and exceeds Cloudflare's 25 MiB file limit.
 */
function dropBundledOrtWasm(): Plugin {
  let assetsDir = '';
  return {
    name: 'drop-bundled-ort-wasm',
    apply: 'build',
    configResolved(config) {
      assetsDir = join(config.root, config.build.outDir, config.build.assetsDir);
    },
    async closeBundle() {
      const files = await readdir(assetsDir).catch(() => []);
      await Promise.all(
        files
          .filter((file) => /^ort-wasm.*\.wasm$/.test(file))
          .map((file) => rm(join(assetsDir, file))),
      );
    },
  };
}

/**
 * GitHub Pages answers unknown paths with 404.html. A copy of the app there
 * lets deep links such as /learn or /me/offline open on first visit, before
 * the service worker is installed.
 */
function spaFallback(): Plugin {
  let outDir = '';
  return {
    name: 'spa-fallback-404',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    async closeBundle() {
      await copyFile(join(outDir, 'index.html'), join(outDir, '404.html'));
    },
  };
}

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    react(),
    dropBundledOrtWasm(),
    spaFallback(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
      manifest: pwaManifest,
      workbox: {
        importScripts: ['install-retry.js', 'ai-threads.js'],
        // The app, its Latin fonts and the core learning content (everyday dictionary,
        // characters, pictures, common stroke order). Other font subsets load only when
        // a page needs them; the optional packs are downloaded from the Offline library.
        globPatterns: [
          '**/*.{js,css,html,svg,png,webmanifest}',
          '**/*-latin-*.woff2',
          'content/manifest.json',
          'scenes/*.webp',
          'scenes/audio/*.mp3',
          'pronunciation/*.mp3',
          // Keep model metadata available to pages and workers even when the
          // browser reports an online connection with no usable network.
          '{sherpa,mt,tts}/manifest.json',
          'content/core/**/*.{tsv,json,bin}',
          'content/licences/*.txt',
        ],
        // Model files are large and are cached by the model downloader instead.
        // Latin Extended stays: it has the tone marks of pinyin (ā, ǎ, ü).
        globIgnores: ['{sherpa,mt,tts}/**/*.js', '404.html'],
        navigateFallback: `${BASE_PATH}index.html`,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  worker: { format: 'es' },
  define: {
    __APP_VERSION__: JSON.stringify(process.env['npm_package_version'] ?? '0.0.0'),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    // Some tests render the whole app or check the whole course, and CI
    // machines run about 1.5 times slower on some days.
    testTimeout: 15_000,
  },
});
