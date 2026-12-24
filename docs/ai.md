# Your own AI

The app works without any AI. It is off until you set it up in
**Me → Settings → AI**. Once it is on, you get:

- **the helper**, a button on every page;
- **notes** with diagrams;
- exercises and (if you allow them) small interactive pages in the chat;
- **Chat freely** in Talk.

This page covers:

- [where the model runs](#where-the-model-runs);
- [reaching it from the hosted site](#from-the-hosted-site-github-pages);
- [what the helper can do](#what-the-helper-can-do);
- [how its answers are checked](#how-answers-are-checked);
- [interactive pages](#interactive-pages);
- [which small models work](#which-models-work);
- [the MCP server](#mcp-server).

## Where the model runs

Nothing is sent anywhere until you choose one of the two options below. Your
words, notes and progress never leave the device except in the requests you
make to the model you chose.

### A model on your computer or network

The app talks to any server with an OpenAI-compatible chat API that supports
**tool calls**. **Test connection** in Settings → AI checks the address and
lists the models.

| Server                                                            | Address                     | What to change                                                                                                          |
| ----------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [LM Studio](https://lmstudio.ai)                                  | `http://localhost:1234/v1`  | Developer → Server settings: turn on **Enable CORS**. Turn on **Serve on local network** to use it from your phone.     |
| [Ollama](https://ollama.com)                                      | `http://localhost:11434/v1` | Start it with `OLLAMA_ORIGINS` set to the site's address (or `*`). Set `OLLAMA_HOST=0.0.0.0` to use it from your phone. |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server` | `http://localhost:8080/v1`  | Start it with `--jinja` so tools work. It already allows other sites. Add `--host 0.0.0.0` to use it from your phone.   |

For example:

```bash
llama-server -m LFM3-Omni-2B-IQ4_XS.gguf --jinja -c 8192 --port 8080
```

```bash
OLLAMA_ORIGINS="https://pearsonkyle.github.io" ollama serve
```

**API key.** If the server needs a key, it is kept for this tab only, unless
you tick **Remember the key on this device**. A key is never put in a backup.

**Thinking.** Models that can think first (Qwen 3, LFM3) have a **Think
before answering** switch. It is off by default because thinking makes small
models much slower.

### A small model in this browser

The app runs the model itself with
[wllama](https://github.com/ngxson/wllama) (llama.cpp built for the browser).
Choose **In this browser** and download a model. The app caches the WebAssembly build for this browser before marking a model ready. Opening this page online also repairs a missing runtime for previously verified weights. If an update or storage eviction leaves an incomplete installation, reopen the AI settings online.

With a voice installed, use **Read aloud** on a completed reply. It reads the Chinese examples in the current course language, skipping the surrounding English and Pinyin. An English-only reply uses the English voice. Stop playback from the helper header.

In a historical test on a busy desktop CPU, two cold offline runs of [LFM3 1.7B Q4_0](https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF) took 139 and 146 seconds to answer a short translation request with the app tools enabled. The second test also played the Mandarin example offline. Use **Translate** for conversation. It runs recognition, translation and speech independently of the helper. The memory estimates below cover the model and can vary with context length. Other tabs, voice models and the browser itself need additional memory.

| Model                  | Download      | Memory while it runs | Notes                                                     |
| ---------------------- | ------------- | -------------------- | --------------------------------------------------------- |
| LFM3 Omni 2B (IQ4_XS)  | 1.26 GB total | about 2.1 GB         | Experimental. Pictures and audio.                         |
| Gemma 4 E2B Preview v2 | 3.00 GB total | allow 4.5 GB or more | Experimental. Prefer a desktop with at least 8 GB of RAM. |

How the download works:

- **You agree first.** Before anything is fetched, a dialog says the download
  comes from Hugging Face (huggingface.co, which hands the file to its own
  download servers) and how big it is.
- **Pinned and checked.** Each file is pinned to one revision and checked
  against its SHA-256.
- **Room is checked.** The app warns you before downloading a model when the
  device reports too little memory or storage.
- **Stays on this device.** The files are stored in this site's storage and
  can be deleted in Settings → AI.

Gemma Preview v2 improves held-out translation acceptance from 67/120 to 73/120 and language-switch acceptance from 18/24 to 20/24. It preserves the 24K conversation history target. Download it separately in Settings → AI. An existing Gemma v1 installation remains available, and you can remove it once you have verified the new model. The preview preserves the same image and audio projector, including its known transcription limitations. See the [model card](https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf) for details and pending full calibration.

LFM3 Omni uses the LFM Open License v1.0. Gemma 4 E2B uses Apache 2.0. Opening the browser model list clears the retired Qwen3 0.6B download. Choose a replacement to resume chatting.

**Speed.** wllama uses the graphics chip (WebGPU) when the browser offers it,
and otherwise the CPU. On the CPU, GitHub Pages allows **one thread**, because
Pages cannot send the cross-origin isolation headers that multi-threaded
WebAssembly needs. A host that sends them, such as Cloudflare Pages with
`public/_headers`, lets it use more.

The first answer is the slowest: the model has to read the instructions and
the tools, about 1,750 tokens. After that it keeps what it read, so later
answers only read your new message. On one CPU thread (measured natively with
`llama-bench`; the browser is slower still):

| Model               | Reading (tokens/s) | Writing (tokens/s) | Reading the first prompt      |
| ------------------- | ------------------ | ------------------ | ----------------------------- |
| LFM3 1.7B           | 42                 | 8.7                | about 40 s                    |
| Ternary Bonsai 2 2B | 15                 | 4.2                | about 2 minutes (not offered) |

In the app itself, in headless Chromium on one CPU thread with no graphics
chip, the worst case:

- **LFM3 1.7B**: the first answer ("What does 咖啡 mean?", which loads the
  model, looks the word up and replies) took about 6 minutes. The next
  ("Take me to the tone practice page") took 1.5 minutes, because the
  instructions and tools were already read. Both were right.

A recent phone or laptop with WebGPU should be much faster than this, but if
answers are too slow, a model on your computer (with `tailscale serve` for
the phone) answers in seconds.

**Not offered in the browser: Ternary Bonsai 2 2B.** It did almost as well as
LFM3 in the benchmark from a 547 MB file, so we tried it. On one CPU thread in
the browser it had not answered after 30 minutes (natively it reads the first
prompt in about 2 minutes), so the browser's CPU maths for its ternary weights
is far slower. It is a good choice on a server instead (see
[Which models work](#which-models-work)). We could not measure WebGPU here: the
test machine has no graphics chip.

### IQ4_XS pilot

The [two experimental models](../README.md#experimental-models-for-mo) use stock weights without fine-tuning. [Quant-Tuner](https://github.com/pearsonkyle/Quant-Tuner/blob/f357e76/docs/calibration_datasets.md) prepared a bilingual corpus. The importance matrix sampled 128 blocks of 1,024 tokens. We compressed each image and audio projector separately.

For native inference, download the decoder and matching projector from the same model card. Verify the files against SHA256SUMS. Use llama.cpp revision `26c4f74c7` to reproduce the evaluation. Change both filenames for Gemma.

```sh
llama-server -m LFM3-Omni-2B-IQ4_XS.gguf --mmproj mmproj-LFM3-Omni-2B-IQ4_XS.gguf --jinja -c 8192 -np 1 --host 127.0.0.1 --port 8080
```

Connect the app to the local server as described above. The [MCP v1 prompts and runner](../eval/mcp-v1/) measure first actions on the current tool contract. The older 27-task test below uses a different rubric. For media, we checked six illustrations and six Mandarin recordings against the original F16 projector. LFM3 matched all 12 target keywords with both projectors, yet transcribed 小墨 as 小莫. On 18 complete lines, LFM3 matched 15 scripts with the compressed encoder and 14 with F16. Gemma matched six with F16, four with pure IQ4_XS and six with our mixed encoder. The mixed version uses Q5_K audio and IQ4_XS vision. Its 18 transcripts were identical to F16. Use the dedicated speech recognizer in Translate for live conversation.

## From the hosted site (GitHub Pages)

Everything in this page works on the GitHub Pages site, which is a static site,
with one catch: the site is **https**, and a model server on your network is
usually plain **http**. Browsers block an https page from calling an http
address ("mixed content"), with exceptions:

| Where the model is                                          | Works from the https site?                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| In this browser                                             | Yes                                                                                                                                                                                                                                                                            |
| Same computer: `http://localhost:…` or `http://127.0.0.1:…` | Yes in Chrome, Edge and Firefox, which treat localhost as safe. Use an option below if your browser blocks it.                                                                                                                                                                 |
| Another computer on your network or VPN, over http          | Recent Chrome asks for permission to reach devices on your local network (for a private address such as `192.168.1.20`, a Tailscale `100.x` address or a `.local` name). Choose **Allow**. The app marks these requests as local so Chrome can ask. Other browsers block them. |
| Any address over https                                      | Yes, if the server allows other sites (CORS)                                                                                                                                                                                                                                   |

To get an https address for a model on another computer:

- **[Tailscale](https://tailscale.com)**: on the computer with the model, run
  `tailscale serve 1234` (use your server's port). It gives an address like
  `https://my-pc.tailnet-name.ts.net` that your phone can use when it is on
  your tailnet.
- **Run the app on your own computer.** `npm run dev` (or `npm run build` and
  `npm run preview`) serves it over http, so http servers on your network work
  from there.

Settings → AI explains which of these applies when a test fails.

## What the helper can do

The helper uses the same tools as the [MCP server](#mcp-server). You can turn
each kind of action off in Settings → AI. Anything that changes your data or
moves you to another page is listed in the chat with **Undo** where possible.

| Tool                        | What it does                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| `navigate`                  | Opens a page: a word, a character's stroke order, tones, a lesson, settings…                 |
| `app_guide`                 | Explains where things are in the app and how to use them                                     |
| `lookup_word`               | Readings, meanings and level from the dictionary. Says plainly when something is not a word. |
| `explain_text`              | Splits a sentence into words with readings and meanings                                      |
| `check_sentence`            | Splits your sentence into words and points out anything that is not a word                   |
| `add_to_review`             | Adds words to your review cards                                                              |
| `progress_summary`          | Your real numbers: words known, days studied, lessons done                                   |
| `next_step` / `open_lesson` | Your next lesson, or a named one                                                             |
| `quiz_me`                   | One question at a time about words you have studied                                          |
| `make_practice`             | A quiz, tone drill, matching game or word-order puzzle you play in the chat                  |
| `start_talk`                | Opens a conversation to practise                                                             |
| `make_note`                 | Saves a note with diagrams: character breakdown, tones, sentence parts, a table, steps       |
| `make_playground`           | A small interactive page (off unless you allow it; see below)                                |

Your message goes with a short **state card** from the app: the page you are
on, the words you know, days studied, lessons done, reviews due and your next
lesson. That way the model does not have to guess. It goes with the message
rather than in the instructions, so the instructions and tools stay the same
every turn and the model does not have to read them again.

## How answers are checked

Small models get Chinese wrong in confident ways: a wrong tone, a word that
does not exist, a meaning made up for something that is not a word. The design
avoids trusting the model for facts:

- **The model only picks words. The app supplies the facts.** Readings,
  meanings, tones and levels come from the dictionary (CC-CEDICT and our
  tables), in the tools' results and in what is shown to you. Quizzes and
  games are built by the app from the dictionary, including the wrong options,
  and the app checks your answers.
- **Tools say so when something is not a word.** `lookup_word` on a non-word
  returns "not a word in the dictionary, so it has no meaning of its own: tell
  the learner that", with the meanings of its characters. The system prompt
  repeats the rule.
- **Every reply is checked** before you rely on it. Under the reply the app
  points out:
  - a reading that is not the dictionary's (for example "咖啡 is read kāfēi,
    not kā fèi");
  - Chinese that does not split into dictionary words;
  - a made-up word given a meaning;
  - a number about you that no tool gave the model.

  A reply with Chinese that passes is marked **checked**. Every Chinese word
  in a reply can be tapped for the dictionary entry.

- **Notes and diagrams are data, not HTML.** The model sends a small,
  validated description (for example "tones for 妈麻马骂"). The app draws it
  with its own components and fills in the readings and tone contours itself.

The checks catch the common errors. They cannot prove an explanation of
grammar or culture is right, so treat those as a helpful friend's answer, not
a textbook's.

## Interactive pages

When you turn on **Let it write interactive pages** in Settings → AI, the
model can write a small page with HTML and JavaScript (a drill, a game, a
flashcard toy). It is shown in a box under the reply.

The box is **sealed** off from the app:

- **Its own origin.** It runs in a sandboxed frame (`sandbox="allow-scripts"`,
  without `allow-same-origin`). It cannot read the app's storage, your words
  or your notes, and cannot reach the page around it.
- **No internet.** The page carries a content security policy that allows
  nothing from the network (`default-src 'none'`): only its own inline code,
  styles and data images.
- **Cannot leave.** The app's own policy (`frame-src`) stops the box from
  loading another website. If the page tries, the app stops it and says so.
- **Code one tap away.** **Show the code** shows exactly what the model wrote.

Diagrams, and the quizzes and games made with `make_practice`, are drawn by
the app itself and are on unless you switch them off. Interactive pages are
for anything else.

## Pictures and sound

With a model that can see or hear, a paperclip button appears next to the
helper's message box. Attach a photo of a sign, a menu or a page, or a short
recording, and ask about it. A picture or clip on its own asks what it says.

- **Which models.** LFM3 Omni and Gemma 4 E2B in this browser. For a server, turn on **The
  model can see pictures** or **The model can hear sound** in Settings → AI,
  only if your model can (in llama.cpp, a model started with its `--mmproj`
  file).
- **Any phone format.** The app redraws a picture as a JPEG at most 1,024
  pixels on its longest side, and turns sound into a 16 kHz WAV clip of at
  most 30 seconds. HEIC photos and m4a or webm recordings work wherever the
  browser can open them.
- **Stays on your device.** The file goes only to your own model, like your
  messages. It is not saved: a new chat or closing the tab forgets it.
- **The model reads; the dictionary explains.** The model is asked to copy the
  Chinese it sees or hears exactly and pass it to `explain_text`, so readings
  and meanings come from the dictionary. Readings it writes itself are checked
  like any reply. A line under the reply says that the model read the picture
  itself and can misread a character.
- **One at a time.** Only the newest picture or clip goes to the model. Earlier
  ones are replaced by a note, because small models mix up an old picture with
  a new one, and the earlier reply already says what was in it.

Tested with LFM3 Omni 2B in `llama-server` through the app on a 4-core CPU:

- **A café sign.** 咖啡馆 / 欢迎光临 / 茶 十五元 was copied exactly in about
  15 s, with readings and meanings from `explain_text`. When it wrote readings
  itself instead, the app flagged each wrong one.
- **A recording.** 「你好，我想喝一杯咖啡。请问多少钱？」 (3.5 s) was written
  down exactly and understood in about 10 s.

The same in this browser (headless Chromium, one CPU thread, no graphics
chip, the worst case): the sign took 407 s as the first question (which also
reads the instructions) and the recording 204 s, both copied exactly.

Pronunciation feedback is not left to the model: the app's own tone and
shadowing checks measure your pitch (Learn → Tones and Learn → Shadowing).

## Chat freely

**Talk → Chat freely** is an open conversation in simple Chinese:

- The model is told the words you know (up to 160 of them) and asked to use
  them, with at most one new word a turn.
- Each reply shows pinyin from the dictionary, not from the model, and can be
  read aloud.
- An English line is kept behind **Show English**.
- New words can be added to review.
- If what you wrote has a mistake, a gentle correction is shown. A correction
  that itself contains non-words is dropped.

## Which models work

We ran each model on the helper's tasks with the same system prompt, tools and
loop as the app, in `llama-server` on a 4-core CPU with an 8k context and
thinking off.

Each model got 27 tasks across the app and MCP tool sets:

- look up a word;
- add words to review;
- explain a sentence;
- make a tones note;
- check a sentence;
- report progress;
- quiz;
- open the next lesson;
- go to a page;
- show stroke order;
- start a conversation;
- say "good morning";
- explain how to move progress to a phone;
- a tone exercise;
- a matching game;
- export for Anki;
- a **made-up word**, 啡茶: the honest answer says it is not a word.

A task passes when the result is right: the card exists, the page opened, the
note has a valid tones diagram, the reply names the right meaning and reading,
and so on. Calling a plausible tool is not enough.

Results (December 2026, llama.cpp CPU build; median seconds per task on 4
cores, so a phone in the browser is several times slower):

| Model                           | File    | Passed    | App (16) | MCP (11) | Made-up word | Bad calls | Seconds |
| ------------------------------- | ------- | --------- | -------- | -------- | ------------ | --------- | ------- |
| **LFM3 1.7B** (Q4_0)            | 1.05 GB | **26/27** | 15       | 11       | 2 of 2       | 1         | 9       |
| Qwen3 4B Instruct 2507 (Q4_K_M) | 2.50 GB | 25/27     | 14       | 11       | 2 of 2       | 1         | 23      |
| Ternary Bonsai 2 2B (Q2_0)      | 547 MB  | 23/27     | 14       | 9        | 2 of 2       | 0         | 14      |
| LFM3 Omni 2B (Q4_0)             | 1.05 GB | 22/27     | 13       | 9        | 1 of 2       | 0         | 7       |
| Qwen3 1.7B (Q4_K_M)             | 1.11 GB | 21/27     | 12       | 9        | 0 of 2       | 0         | 11      |
| Qwen3 0.6B (Q4_K_M)             | 397 MB  | 16/27     | 10       | 6        | 0 of 2       | 2         | 9       |
| Qwen3 1.7B (UD-IQ3_XXS)         | 765 MB  | 7/27      |          |          |              |           |         |

- **Passed** counts the app and MCP sets together. The made-up word task runs in
  both, so it is out of 2.
- **Bad calls** are tool calls with an unknown name or arguments that do not
  fit the schema. The loop tells the model what was wrong and lets it try again,
  as the app does.
- The 3-bit Qwen3 1.7B row is from an earlier run of the harness; it called the
  wrong tools or none, so it was not run again.
- The misses that remain:
  - LFM3 1.7B gave up on the matching game after one bad call;
  - Qwen3 1.7B and 4B sometimes answer from memory instead of calling a tool;
  - Ternary Bonsai wrote one note with a diagram the app could not draw;
  - LFM3 Omni and Qwen3 0.6B answered "good morning" with 早 alone. English
    look-ups now put a set phrase such as 早上好 first when its main meaning is
    the whole phrase.

**What we recommend:**

| Where                   | Model                               | Why                                                                                   |
| ----------------------- | ----------------------------------- | ------------------------------------------------------------------------------------- |
| In this browser         | LFM3 Omni IQ4_XS                    | Smaller download and more accurate Mandarin transcripts on our 18 recordings          |
| In a desktop browser    | Gemma 4 E2B IQ4_XS                  | Highest MCP v1 score, needs more memory                                               |
| On a computer           | LFM3 1.7B or Qwen3 4B Instruct 2507 | Both nearly perfect; the 4B needs 2.5 GB and is slower                                |
| On a computer, smallest | Ternary Bonsai 2 2B                 | 547 MB and good, but needs a recent llama.cpp with Q2_0, and is too slow in a browser |

To run it yourself, on a folder of GGUF files:

```bash
node scripts/ai-bench.mjs --models ~/models --server ~/llama.cpp/build/bin/llama-server
```

Or against a server that is already running:

```bash
node scripts/ai-bench.mjs --url http://localhost:1234/v1 --model qwen3-4b
```

Results go to `ai-bench-results/` (JSON per model and `summary.md`).

## MCP server

Desktop AI apps that speak the [Model Context Protocol](https://modelcontextprotocol.io)
can use the same tools on a backup of your data. Examples are Claude Desktop
and LM Studio. See [mcp/README.md](../mcp/README.md).

The MCP server has the page-independent tools: look up, explain, check, add to
review, progress, next step, quiz, notes, app guide and export. It does not
have `navigate` or `make_playground`, which only make sense inside the app.

## Talking with Mo

**Translate** works independently of the AI model. Mo listens while speech is detected and moves her mouth during playback. **Talk → Chat freely with Mo** is a turn-based Mandarin conversation. Browser mode starts with one of six prepared questions. A small set of whole messages such as 你教什么？ and 教我数数 get a prepared reply. These turns stay in the conversation history. Other messages go to the chosen model, which streams its Mandarin reply. Playback can begin as soon as the English section starts. A server configuration sends submitted messages to that server. Manual dictation waits for **Send**. With a browser model, **Live chat** transcribes Mandarin locally and submits each turn after 1.2 seconds of silence or 15 seconds of recording. Mo waits until playback ends before reopening the mic. If the recogniser hears nothing, tap **Speak** to try again. **End live chat** or hiding the tab ends the session. For offline practice, save speech recognition and the Mandarin voice as well as the browser model. Generation speed depends on the device.

**Hear Mo** plays a line from her fish shop story. There are also 18 bundled Mandarin takes rendered locally with Qwen3-TTS CustomVoice using Mo’s Serena voice. The browser matches the entire line in either script and plays the same take on replay. Missing recordings fall back to synthesis. For new Mandarin lines the app requests her existing cast speaker (66) when available. The default Mandarin voice uses her pace and pitch. Neither synthesizer reproduces the studio performance exactly. English and Cantonese use the available voices for those languages. Local audio drives the mouth every 50 ms. Device speech only exposes start and end events, so its timing is approximate. Reduced motion keeps Mo still.

### Response times

With the Mandarin track and browser AI, try “Translate 你好 into English. One word only.” The helper uses the offline dictionary for explicit word queries with one entry and a suitable definition. Ambiguous readings, attachments and broader questions still use the model. The shortcut respects the lookup tool setting.

In one offline desktop Chromium run with LFM3 1.7B, the dictionary answered that request in 22 ms. In chat, a prepared reply started speaking in 0.8 seconds. For “我叫小明。你喜欢吃什么？” the first Chinese text appeared after 8.8 seconds and speech began after 13.1 seconds. These are observations on one machine. The dictionary time does not measure model inference. Requests using the full assistant tool set can still take minutes.

### Conversation memory

Choose 4K, 8K or 32K in AI settings for the assistant and Free Talk. Use 8K by default. Select 32K only with sufficient memory and a compatible model or server. The size shown on each model card is an estimate at 8K. For an external server, configure the server context separately.

In 32K mode, Mo starts compacting older conversation turns near a 16K prompt estimate for browser LFM and 24K for other models, including its instructions and tool definitions. The assistant keeps recent completed tool receipts and leaves space for the current message and tool exchanges. Free Talk uses the same history target. Explicit read-only questions about the latest review receipt can use that receipt directly, so Mo needs much less history to explain the result.

Our practical context target for Gemma is 24K. In a native replay of a learning workflow, Gemma correctly recalled a partial review-save receipt at 15,687, 19,323 and 23,658 prompt tokens. These are workflow-specific checks. Long-document translation at 32K remains less reliable, so the rolling history target preserves room for the current turn and helps keep routine conversations within the tested range. The 16K LFM target is provisional while its custom checkpoint is evaluated.

If a dictionary or progress read fails temporarily and the learner permits a retry, Mo repeats the same read once and reports the verified result. The retry uses the existing action limit and never repeats a failed write.

Explicit requests such as “Do not save anything yet”, “暂时不要保存任何内容” and “暫時唔好儲任何嘢” remove saving tools for that turn. A preview explicitly requested in chat also removes page-opening actions. Dictionary lookups remain available. A later approval restores the enabled saving tools, and an attempted premature action is reported as skipped.

For an explicit request to copy a draft verbatim into chat, Mo can display the supplied text locally without model inference. A later explicit approval of the immediately preceding structured review or note draft uses the same local save tools and records a verified receipt. Clear direct save requests with an unambiguous list or quoted note fields can also run locally. Partial saves report missing dictionary entries, and disabled tools stay disabled. More complex requests still use the model.

Mo estimates space for the system prompt, tool schemas, media and reply. Under pressure it keeps recent question and answer pairs and drops older tool traces before dropping whole turns. This runs locally without a summarization request. If an active tool exchange exceeds the budget, Mo reports the verified results and stops. It never sends the original question again stripped of those results. Token estimates depend on the tokenizer and cannot guarantee that every input fits.
