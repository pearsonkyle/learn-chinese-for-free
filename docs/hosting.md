# Hosting the translator

[GitHub](https://github.com/pearsonkyle/learn-chinese-for-free) is the only source repository.
[Pages](https://pearsonkyle.github.io/learn-chinese-for-free/) publishes from main.
The [Space](https://huggingface.co/spaces/pearsonkyle/Learn-Chinese-For-Free) uses the same pinned model revisions as Pages. Open [the standalone app](https://pearsonkyle-learn-chinese-for-free.static.hf.space/) for full-screen use.

## One build process

The [Actions workflow](../.github/workflows/deploy.yml) installs dependencies, checks formatting, runs unit tests, and prepares the pinned speech, translation and lesson assets once. It runs [the same production checks](../scripts/check-site.sh) for each distinct mount. Project Pages uses the repository name and the Space uses `/`. With a root custom domain the two deployments reuse the very same build. Space metadata and four screenshots are added after testing. The optional GGUF assistant models stay in their [Gemma](https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf) and [LFM](https://huggingface.co/pearsonkyle/lfm3-omni-2b-translator-iq4-xs-gguf) repositories. Both sites use the same pinned [model catalog](../src/ai/browser/catalog.ts).

Local development still defaults to `/free-live-translator/`. To reproduce production on a machine with Chrome, run these commands from the checkout.

```sh
npm ci
npm run models
npm run content
BASE_PATH=/learn-chinese-for-free/ bash scripts/check-site.sh
BASE_PATH=/ bash scripts/check-site.sh
bash scripts/package-space.sh dist .cache/space.tar
```

## Check the mirror before launch

Every build runs [the packager](../scripts/package-space.sh) on the tested root site. It checks the app mount, commit revision, service worker, story entry, static Space metadata and screenshots, and rejects symlinks and GGUF files. On main, [GitHub Actions](https://github.com/pearsonkyle/learn-chinese-for-free/actions/workflows/deploy.yml) retains the `static-space` artifact for one day even when publishing is disabled. Download the artifact and unpack `space.tar` to inspect the exact files. For a local check, serve the extracted folder over localhost. Opening index.html as a file will bypass the normal browser origin and service worker.

## Activate the mirror once

1. Use the deployed model catalog until new model revisions pass evaluation. Training runs do not change the deployed models.
2. Create a dedicated **public Static HTML** Space at `pearsonkyle/Learn-Chinese-For-Free` with free hardware and `index.html` at the root. Use [the Space card](../deploy/space/README.md). Keep edits in GitHub. The uploader compares Git blob IDs and large file SHA-256 hashes, then publishes changed files and removes obsolete ones in a single commit. It preserves Hub-managed .gitattributes. Never use this target for unrelated files.
3. Create a [fine-grained Hugging Face token](https://huggingface.co/settings/tokens/new) with write access only to this Space. Save it as the `HF_SPACE_TOKEN` secret in the [hugging-face environment](https://github.com/pearsonkyle/learn-chinese-for-free/settings/environments), which allows only the main branch. In [Actions variables](https://github.com/pearsonkyle/learn-chinese-for-free/settings/variables/actions), set the repository variable `HF_SPACE_ENABLED=true`. Set this on GitHub. A public Space variable cannot enable the GitHub job. Use **Run workflow** on main. Future pushes publish both artifacts. Pull requests run checks without publishing.
4. Link the Space from the two model cards and check both the embedded page and the standalone URL. To pause publication unset the variable. For rollback revert the source commit in GitHub and deploy the revert. The upload checks for concurrent edits after reading the Hub revision. Older Hub edits are overwritten. Inspect a conflict before retrying. Each successful deployment gets a live check even if the other publisher fails.

## Domain cutover

When `baobao.talk` is ready, verify domain ownership in GitHub and follow [GitHub's DNS instructions](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site). Configure the Pages custom domain, set the Actions variable `PAGES_BASE_PATH=/`, enable HTTPS when available, update public links in the README, Space and model cards, then rerun the workflow. Leave the Space mount at root. The Pages project path works without any variable until cutover.

## What to verify

The release check waits for the deployed revision, opens a story directly in a phone-sized Chrome viewport, checks microphone capture with a fake input and granted permission, reports GPU adapter availability, checks worker scope and caches, and opens Learn and the isolated AI tab offline at desktop width. Run it manually with `node scripts/verify-host.mjs https://pearsonkyle.github.io/learn-chinese-for-free/` or the direct Space URL. Build checks use local Chrome with real speech and translation packs. Neither check proves a particular device can load an optional multi-gigabyte assistant.

- Test physical Android and iOS devices and desktop browsers. Try both allowing and denying microphone access. Check live speech, typed translation, playback, Mo chat and an anime lesson in airplane mode after downloads finish. A browser or embedding page can limit microphone access, GPU access, workers or storage. Try the standalone HTTPS site if the embedded version is restricted.
- Sites on different origins have separate permissions, downloads and progress. Export progress before switching hosts, import it on the new site and download offline packs again. Private browsing or storage pressure can remove cached files.
- Static entry files cover known lessons, conversations and stories. The worker handles navigation once installed. Cold links to arbitrary words, characters and local files still depend on the host serving the generated 404 shell. A local file must be available on that device.
- The Space is a [static deployment](https://huggingface.co/docs/hub/spaces-sdks-static). Only the built site is uploaded. Keep secrets out of browser assets.

## Optional faster local AI

The regular app works without cross-origin isolation. Neither deployment relies on the host interpreting `public/_headers`.

On devices reporting four or more logical cores, **Settings → AI → In this browser**
offers **Open faster AI in a new tab** once the service worker controls the page.
The Workbox worker imports `ai-threads.js` before registering its default routes.
Navigating to `me/ai?threads=1` or its directory form `me/ai/?threads=1` receives the cached shell with
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. This lets wllama use shared memory
where the browser supports it. Model files stay in the same origin's storage.

The original tab keeps its chat. The new tab starts a separate conversation.
Use the original tab for external embeds that do not permit isolated pages.
The accelerated tab stays isolated during client-side navigation. Opening a
regular URL or reloading another route restores the host's normal policy.
The offline browser test checks both tabs in Chromium. iOS standalone mode
and performance on individual devices still need testing.

## Large model files

Keep the Pages artifact under 1 GB. The build prepares the 240 MB SenseVoice package locally on the runner.

- `npm run models` (`scripts/fetch-models.mjs`) downloads the pinned sherpa-onnx
  release, verifies its SHA-256, and writes `public/sherpa/`: the runtime, the
  model package split into 20 MiB parts, and a `manifest.json` with the size and
  SHA-256 of every file.
- The deploy workflow runs it before `npm run build` and caches the download.
- In the app, the speech worker fetches the parts, verifies each hash, stores
  them in the Cache API (`sherpa-models-v1`) and joins them in memory. Later
  starts read from the cache and work offline.
- Downloads resume. Each finished part stays in the cache, so a failed load
  only fetches the parts it is missing. A part that is cut off keeps its bytes:
  the retry asks for the rest with `Range` and `If-Range` (the part's ETag), and
  the bytes received so far are written to the cache as `<part>?partial` every
  4 MiB and when an attempt fails, so a new load after closing the app also
  continues. If the server sends the whole file instead of a range, or the
  joined bytes fail the SHA-256 check (for example after a new model was
  deployed), the part starts again from zero. A part gives up only after three
  attempts in a row that bring no new bytes. Check range handling again after a host change.

Git LFS is not served by Pages, so it is not an option.

The translation model follows the same pattern under `public/mt/`
(`scripts/fetch-mt-model.mjs`): the pinned `Xenova/opus-mt-zh-en` files, the pinned
`Xenova/opus-mt-en-zh` files (English to Chinese for typed text, downloaded by
the browser only on first use) and the
ONNX Runtime WebAssembly binary from `node_modules`, with files over 20 MiB
split into `.partNNN` pieces. transformers.js is given a custom `fetch`
(`src/mt/modelFetch.ts`) that only serves files listed in that manifest, so it
cannot contact Hugging Face or a CDN at runtime.

## Your own AI on a static host

Everything AI-related works on GitHub Pages, because it all runs in the browser:
the helper, notes, exercises, Chat freely and the in-browser models. Details are
in [ai.md](ai.md). Things to know about Pages:

- **In-browser models** download from huggingface.co at run time, after the
  learner agrees. The files are pinned to a revision and SHA-256, never stored
  in the repository, and do not count towards the Pages size limit.
- **One thread.** Without cross-origin isolation (above) wllama runs on one
  CPU thread. The optional isolated tab can use more threads on supported devices.
- **Model servers on the learner's network.** The site is https, so a plain
  http server on another computer is blocked as mixed content. Exceptions:
  `localhost`, and Chrome's local network access prompt for private addresses.
  The ways round it are `tailscale serve` (an https address) or running the app
  locally. Settings → AI explains this when a connection test fails.
- **The app's content security policy** (`index.html`) allows frames only from
  youtube-nocookie.com. That is what keeps the model's sealed interactive pages
  from loading other sites. Keep it when changing hosts.
- **The MCP server** is not part of the site; it runs on the learner's computer
  from a checkout (`mcp/README.md`).
