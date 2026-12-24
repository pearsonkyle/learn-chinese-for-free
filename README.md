# Free Live Translator

Learn Chinese for free, right in your browser. Mandarin first, Cantonese too.
It also has a live translator for when you talk with real people.

No account, no ads, no tracking. Download the language packs once, then use the app offline.

[Open the web app](https://pearsonkyle.github.io/learn-chinese-for-free/) · [Hosting guide](docs/hosting.md) · [Hugging Face mirror](https://huggingface.co/spaces/pearsonkyle/Learn-Chinese-For-Free)

<p align="center">
  <img src="docs/images/learn.png" alt="Learn: the next lesson, the year plan and the course by level" width="195">
  <img src="docs/images/lesson.png" alt="A lesson question: what does 爸爸 mean? dad is picked and marked right" width="195">
  <img src="docs/images/review.png" alt="Choosing the meaning of 了 from four options during review" width="195">
  <img src="docs/images/talk.png" alt="Talk: ordering coffee from a barista, with Speak, Help me say it and Type instead" width="195">
</p>

## Find a tool in two taps

Open **Explore** from the bottom bar on a phone or the sidebar on a computer.
Choose a tool directly or search for a goal like “pronunciation”, “writing”
or “download”. **For you** opens first on phones and computers. **Translate** is the next tab. Tap Mo’s portrait there to chat with her.

<p align="center">
  <img src="docs/images/explore.png" alt="Explore with a search field and practice tools grouped by task" width="195">
  <img src="docs/images/interactive.png" alt="Interactive Pages with Mo and an offline space vocabulary game" width="195">
  <img src="docs/images/clips.png" alt="The searchable clip library and language filters" width="195">
  <img src="docs/images/clips-taxi.png" alt="A taxi conversation with a line of Mandarin and its English translation" width="195">
  <img src="docs/images/tones-sounds.png" alt="Pinyin sound pairs and pronunciation hints" width="195">
</p>

## What you can do

- **Learn.** A course from your very first sounds up to HSK 3: 244 short lessons
  and all 2,237 HSK 1–3 words. A year plan tells you what to do each week.
- **Hear every word clearly.** Each HSK 1–3 word and each syllable has a
  recording with the right tones. Play a word sound by sound, slowly.
- **Review.** Choose an answer before revealing the card. A miss or **I don’t know** leaves only **Again** available. The session summary shows how many you got right. Writing cards and cards without enough distinct choices keep their usual practice format.
- **Speak.** Practise tones and see your pitch as a line. Have short
  conversations (32 role-plays) by speaking or typing.
- **Write.** Draw characters with your finger and get a score.
- **Watch and read.** 82 illustrated conversations, graded stories, a dictionary and
  a reader for any Chinese text. You can study your own videos too.
- **Interactive Pages.** Open **Explore → Interactive Pages** for offline word matching. Set up Mo to draft a quiz on a topic you choose. Custom games require **Let it write interactive pages** in AI settings. Check the prompt before sending. Pages from the current chat can be reopened here until you clear the chat or reload. Custom code runs inside an isolated frame.
- **For you.** Each visit mixes scenes, words and quick quizzes. Tap **Shuffle** for a fresh selection. Back returns to the same mix. Nothing plays by itself.
- **Translate.** Choose Mandarin or Cantonese for English replies. Speak
  English, Mandarin or Cantonese to see both sides of the conversation.
  Type or paste Chinese for English, or English for Chinese. The Mandarin cast pack adds female and male playback. Replay at normal or slow speed, then check and save a phrase
  to My words for review. Cantonese output uses standard written Chinese
  with a Cantonese reading.
- **Your own AI (optional).** Connect a model on your computer, or download a
  small one to your phone. It can explain sentences, quiz you and make notes.
  Tap **Read aloud** on a reply to hear Chinese examples with an available voice.
  For a live conversation use **Translate**. A local model can take minutes to answer.

<p align="center">
  <img src="docs/images/clip.png" alt="A café conversation with animated speakers and tone colours" width="195">
  <img src="docs/images/feed.png" alt="For you: an illustrated word with a Save button, the next lesson and a scene" width="195">
  <img src="docs/images/me.png" alt="Me: days studied, words and characters known, minutes, the daily goal and a study calendar" width="195">
  <img src="docs/images/app.png" alt="The translator: Mandarin and Cantonese speech with English under it, and a typed English sentence shown in Chinese" width="195">
</p>

## Chat with Mo

Meet the cat who teaches Star Cat Maths in [Chat with Mo](https://pearsonkyle.github.io/learn-chinese-for-free/talk/free).
Choose **Hear Mo** for her recorded story voice. For conversation, set up a model in
**Settings → AI** and choose a topic. With a browser model, tap **Live chat** and speak Mandarin when you see **Listening**. Pause for a reply. **End live chat** closes the mic and keeps the transcript on screen.
For manual turns, tap **Start**. Type a message or choose
**Enable mic → Speak**, check the transcript and send it. Tap a word for its
meaning, reveal the English translation or replay a reply. Mo also appears in
**Translate** and reads examples in the AI helper.

[See Mo on desktop](docs/images/mo-desktop.png) · [See Mo on mobile](docs/images/mo-phone.png)

For offline chat, download the browser model, speech recognition and Mandarin
voice before going offline. Try **你教什么？** (What do you teach?) or **教我数数** (Teach me to count).
Mo has 18 recorded Mandarin lines for topic openings and common replies.
Open-ended answers appear as the model writes them and may contain mistakes. [Voice and model details](docs/ai.md#talking-with-mo).

For faster local replies on supported devices, go to **Settings → AI → In this browser**
and choose **Open faster AI in a new tab**. It can use several CPU cores and shares
your downloaded models. Your current conversation stays in the original tab.

### Experimental models for Mo

Try [Settings → AI](https://pearsonkyle.github.io/learn-chinese-for-free/me/ai). Choose LFM3 Omni for a smaller download or Gemma 4 E2B Preview v2 for desktop translation and tool use. Previously downloaded Gemma v1 remains usable offline. The IQ4_XS releases add a compact image and audio encoder. Each model card links to the exact prompts, outputs and file checksums.

| Model                                                                                  | Decoder + encoder |      Evaluation | Download                                                                                       |
| -------------------------------------------------------------------------------------- | ----------------: | --------------: | ---------------------------------------------------------------------------------------------- |
| [LFM3 Omni 2B](https://huggingface.co/pearsonkyle/lfm3-omni-2b-translator-iq4-xs-gguf) |           1.26 GB |           21/24 | [GitHub](https://github.com/pearsonkyle/learn-chinese-for-free/releases/tag/mo-lfm-iq4xs-v1)   |
| [Gemma 4 E2B](https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf)    |           3.00 GB | 12/12 workflows | [GitHub](https://github.com/pearsonkyle/learn-chinese-for-free/releases/tag/mo-gemma-iq4xs-v2) |

[Model picker on desktop](docs/images/mo-models-desktop.png) · [Model picker on mobile](docs/images/mo-models-phone.png)

The [MCP v1 evaluation](eval/mcp-v1/) checks which tool and arguments a model proposes for synthetic requests in English, Mandarin and Cantonese. The LFM score is from the original first-action suite. Gemma Preview v2 passed 12/12 current website workflows and improved held-out translation acceptance from 67/120 to 73/120. [Full evaluation and preview limitations](https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf). Download sizes exclude working memory and speech packs. [Setup and limitations](docs/ai.md#iq4_xs-pilot).

## Practise a sound

Open **Explore → Pinyin sounds**. Pick a pair such as **lù / lǜ**, **zhā / zā**
or **zhēn / zhēng**.
Use **Compare Mandarin voices** to listen to three female and three male examples.
Turn on **Slow playback** to hear the same speaker at 0.75× with their pitch preserved.
All Mandarin drill words, the numbers from zero to ten, and selected beginner
words, story lines and grammar examples include six synthesized voices. They work
offline after the app finishes caching. Look for **Compare Mandarin voices**
under a lesson example, story line, writing exercise or counting drill.
In Classic lessons and story vocabulary tables, open it below the word's meaning. In
**Pinyin sounds**, compare pairs such as d/t, g/k and n/l across speakers.
In **Shadowing**, listen to the bundled beginner lines at either speed before
recording yourself. Install
the AISHELL-3 voice pack to compare speakers on more vocabulary and sentences.
In the drills, read the mouth-position tip, then choose **Say it**.
Replay your recording and compare your pitch with the dashed target. The
score measures tone shape only. **Spectrogram** shows the energy in each
frequency band over time. Move the slider to inspect your pitch in Hz.
Recordings stay in memory for the current attempt.

[Preview the Pinyin trainer](docs/images/pinyin-practice.png) · [See a recorded example](docs/images/pronunciation-spectrum.png)

In Translate, hover over or tap a reading for a short definition. Tap the
characters to open the word sheet. Choose **Save phrase** to correct the
text and meaning before adding it to My words.

## Read an illustrated story

Open **Learn → Stories** and pick one of 64 short stories. Switch between Mandarin
and Cantonese, show Pinyin or Jyutping, and turn English translations on or off.
The reader remembers both display choices. Tap a speaker to hear one line, or
choose **Read aloud** to listen at the selected speed. Vocabulary and questions
follow the original course language. [See the larger desktop readings](docs/images/story-work.png).

Open **Compare Mandarin voices** below any line in the HSK 1 greeting, family,
work, Saturday and café stories or the HSK 2 Great Wall story. Hear four female
and four male synthetic voices offline. The same comparison and slow playback
controls are available in Pinyin practice, shadowing and on supported lesson
vocabulary, including every word and grammar example in the HSK 2 travel unit.
In Pinyin practice, turn on **Play both sounds** to hear a contrast in the same
voice. Try **mǎi / mài** to hear how the tone changes “buy” to “sell.” On a
character page, open a comparison beside a specific reading to hear it on its own.

For a character’s backstory, open **Learn → Character stories → All 33** and
search by name or title in English or Chinese. Start with
[Mo’s first class](https://pearsonkyle.github.io/learn-chinese-for-free/learn/story/lore-mo)
to find out how a fish shop taught a cat to count. Listen to the character
narrate in either language, then use **Watch clip** to see them in action.
[Browse the cast](docs/images/character-stories.png) · [Compare portraits and voice samples](docs/cast-audit.md) · [Preview the reader](docs/images/character-reader.png)

**Explore → Shadowing** shows Pinyin or Jyutping above the prompt, even when
readings are hidden elsewhere. [Preview speaking practice](docs/images/shadowing.png).

<p align="center">
  <img src="docs/images/story.png" alt="A school day with Pinyin, English and illustrated lines" width="245">
  <img src="docs/images/story-yue.png" alt="The same story in Cantonese with Jyutping" width="245">
</p>

## Follow a character through the clips

**Learn → Anime shorts** opens the first unfinished episode of each series.
The course, its graded reading stories and the 21 conversations linked to units
remain available. Watching a short leaves the next HSK lesson unchanged.
[See the desktop course and story shelf](docs/images/learn1280.png).

Open **Explore → Anime clips**. Filter by language or search by scene or
speaker. Choose a name under **Meet the cast** to see that character’s
other appearances. Replay one line, slow it down, or hide the translation
and try to say the line yourself.

Tap a number above the picture to jump to that line. If you pause first,
you can browse lines silently. During playback, tap the current number to
hear the line again. The backgrounds move gently during dialogue and
freeze on pause. Turn on reduced motion to keep them still.

<p>
  <img src="docs/images/echo-seek.png" alt="Echo Protocol on desktop with line five selected above the city skyline" width="490">
  <img src="docs/images/orbit-seek.png" alt="Orbit Pawn on mobile with 30 numbered lines in three rows" width="246">
</p>

On desktop, [hover over a word or focus it with Tab](docs/images/orbit-gloss.png)
to see its English meaning alongside the sentence. On a phone, tap the
Chinese word to pause and open its dictionary entry.
The player uses lesson hints when available and otherwise gives a dictionary
meaning. **Hide translation** turns off the hover hints.

All 82 scenes include local English playback alongside their original
audio (78 Mandarin, four Cantonese). Change **Audio** above the picture
to hear the same line in English. [Chinese captions stay visible](docs/images/english.png).
The recordings come with the app. Larger voice packs are for reading new text.

### Star Cat Maths 小猫学数学

Start with **One missing cat** in Learn → Anime shorts. Lulu thinks Mo
is lost. Mo thinks Lulu is lost. Only one of them can explain where the fish went.

1. Count from zero to five, then [meet the cat king](docs/images/count-02.png) and count to ten.
2. Bargain with Granny Hex for a dishwashing spell. [Group stars and divide raindrops](docs/images/count-04.png) among three bottles.
3. [Compare planetary diameters](docs/images/count-05.png) and work out what a 1% drop in starlight means. Watch out for paws on the telescope.

Open **Count aloud · 0–10** under the line to hear each number, see the pinyin and
count the beads. Each episode ends with a four-panel manga recap and a short
question. The first attempt reveals a way to solve it. Try again as often as you like.

Maths starts at **0.85×**. A short pause separates lines, with about two
seconds to think after questions. Use the speed button to cycle through
0.75×, 0.5× and 1×. Other stories start at 1×.

<p align="center">
  <img src="docs/images/count-01.png" alt="Mo on the roof above the market" width="245">
  <img src="docs/images/count-03.png" alt="An illustrated recap of Granny Hex’s discount" width="245">
  <img src="docs/images/count-06.png" alt="A planet passes across a star in the transit lesson" width="245">
</p>

### Professor Mo’s classroom

The 13 lessons use 23 painted story shots. Mo takes you to the board for
the calculation, then back into the story for the payoff. In the last
lesson, stretching a circle gives Mo room for a second fish.

<p align="center">
  <img src="docs/images/mo-stargazing.png" alt="Lulu and Mo spot a planet from the observatory" width="310">
  <img src="docs/images/mo-feast.png" alt="The oval plate holds two fish after the matrix transformation" width="310">
</p>

In chapters 7–9, Mo stands on Lulu’s books to reach the board. Count past ten
with fish, split a fish cake into halves and quarters, then use the length of a
year to work out how many birthdays Mo could celebrate on another planet.

<p align="center">
  <img src="docs/images/count-07.png" alt="Professor Mo introduces himself at the chalkboard" width="245">
  <img src="docs/images/count-08.png" alt="Two quarters make a half" width="245">
</p>

[See the orbital period lesson on desktop](docs/images/count-09.png)

In chapters 10–13, use [a number line](docs/images/count-10.png) to cross zero,
[solve for the fish in a box](docs/images/count-11.png) and add two delivery
vectors. Mo then introduces a two-by-two matrix. Multiply the rows by a
column vector to see why doubling just the horizontal coordinate turns a
circle into an ellipse. [Watch the matrix lesson on desktop](docs/images/count-13.png).

<p align="center">
  <img src="docs/images/count-12.png" alt="Mo adds two vectors on a coordinate grid" width="270">
</p>

### More series

Each of these series has 15 Mandarin chapters and one Cantonese bonus scene.

- **Orbit Pawn 星际当铺** follows a space pirate working at a pawnshop. Ask about prices, negotiate a trade and catch the next ship.
- **River of Names 小河记事** follows a student who helps ghosts piece together their past. Practise asking who, where and when.
- **Echo Protocol 回声档案** follows a detective questioning an AI companion about a researcher's murder. Reconstruct a timeline and compare accounts.

<p align="center">
  <img src="docs/images/orbit-01.png" alt="A space pirate asks about work at an alien pawnshop" width="245">
  <img src="docs/images/river-01.png" alt="A schoolgirl meets a ghost in a classroom" width="245">
  <img src="docs/images/echo-01.png" alt="Detective An interviews Unit Seven" width="245">
</p>

### Three longer stories

Chapter 15 in each series has 30 lines, four new illustrations and an ending
that follows up on the original mystery. The Mandarin dialogue runs about 88 seconds
for Orbit Pawn, 102 seconds for River of Names and 72 seconds for Echo Protocol
at normal speed. Use **Lines** to revisit a conversation.

- **The moon on the scale** — Ning runs the asteroid pawnshop for a day. A customer's family heirloom brings the Moon down through the floor.
- **A bell at low tide** — Tao spots a word on a bridge inscription that changes her history homework. Two holes in an old ferry ticket help Teacher Lin find out what happened to his sister.
- **The hand that signed** — Seven goes on the run, repairs its damaged software, and confronts Raven about the night Dr Chen died.

<p align="center">
  <img src="docs/images/orbit-15.png" alt="The Moon falls through the pawnshop floor" width="245">
  <img src="docs/images/river-15.png" alt="A bell beneath the village bridge" width="245">
  <img src="docs/images/echo-15.png" alt="Raven appears on the city screens" width="245">
</p>

The four series have 61 episodes with 711 lines in all. Press
**Play** after the final line to start again. **Start over** jumps back during
an episode. **Replay line** repeats just the current sentence. To keep watching,
check **Play next episode**. The next chapter keeps your audio language, speed
and caption choice. Playback stops at the end of the series in that language.

Each of the 48 portrait-based episodes cuts to a wider view and shows a detail from the dialogue in a
second panel. Reduced motion skips both cuts. [Teacher Lin and Xiaoyu](docs/images/river-12.png)
keep their ghostly glow even with motion off. Save the highlighted word to
keep its meaning and pronunciation with the example sentence.

<p align="center">
  <img src="docs/images/wide-orbit-04.png" alt="A view of the spaceport in Orbit Pawn" width="245">
  <img src="docs/images/wide-river-01.png" alt="Ghost lights rise from a notebook in River of Names" width="245">
  <img src="docs/images/wide-echo-03.png" alt="A recording from the investigation in Echo Protocol" width="245">
</p>

<p align="center">
  <img src="docs/images/cut-orbit-02.png" alt="Ning and the star map for sale" width="245">
  <img src="docs/images/cut-river-04.png" alt="Tao asks about the red kite" width="245">
  <img src="docs/images/cut-echo-01.png" alt="Unit Seven recalls the lab" width="245">
</p>

**Make study clips** on the Clips page accepts local audio or video in Mandarin, Cantonese or English. Trim recordings to 5 minutes and 100 MB before opening. Optional SRT or VTT subtitles can be up to 1 MB. The app keeps timestamps for replay in the original file and groups a transcript into up to ten parts. Choose a browser AI model to draft a vocabulary quiz from a short excerpt. Use **Check or edit captions** to fix either language or switch between pinyin and Jyutping. A similar line from a lesson is a suggestion you can accept or ignore. File corrections persist on this device. Online corrections last for the current video session. The original file stays on the device. For YouTube or Bilibili use **Online video** with timed subtitles or listen along to audio you have permission to use. Embedded players need a connection and may restrict playback or audio capture.

The pronunciation under the picture stays visible on pause. Tap an underlined
word in either pronunciation row to pause and hear it with the animation.
Mandarin checks for a standalone recording matching the actor, word and pronunciation. Other words
replay a slowed excerpt from the conversation. The line card groups Chinese, pinyin (Jyutping for Cantonese)
and English. Word cuts follow estimated syllable boundaries and can include
a little of the next sound in fast speech.
Use **Hide translation** to practise with Chinese alone. All 33 characters have
[locally generated dialogue](docs/tts.md). Several characters share a synthetic
voice model with different delivery, pace or pitch. [See the paused clinic scene on a phone](docs/images/paused-390.png).

The browser draws the animation over local illustrations. The characters
blink, shape vowels and turn their heads while their shoulders stay in place.
Reduced motion keeps the scene still. All scenes use the retro anime renderer.

<p align="center">
  <img src="docs/images/clips-family.png" alt="A three-person family scene" width="245">
  <img src="docs/images/clips-metro.png" alt="A conversation at a metro station" width="245">
  <img src="docs/images/clips-canyou.png" alt="Mark and Teacher Wang in class" width="245">
</p>

[Browse all 82 scenes](docs/images/series.webp) · [Desktop pronunciation practice](docs/images/pinyin-practice.png)

## Listen, write and check

Look up **咖啡** to hear all six bundled voices. **Save word** puts the word in
My Words, where you can schedule review.
Synthetic voices can flatten individual tones or choose a different reading for
a character in isolation. Cantonese uses one speaker with a simulated lower
option. Words outside the bundled drills use this fallback while the Mandarin cast downloads.

In [Guided writing](https://pearsonkyle.github.io/learn-chinese-for-free/write/好), draw the strokes in any order. A miss shows the closest unfinished stroke for one second. Miss it again and the guide stays until you draw it correctly. [Start at the dot](docs/images/guided-writing.png). **Trace** and **From memory** still grade stroke order.

Open a character and tap **Clear & practise** beside **Play strokes**.
Use a finger, mouse or pressure-sensitive pen, then tap **Check** to see
shape, order, direction, placement and overlap. Try **Write it again** to retry.

<p align="center">
  <img src="docs/images/pair.png" alt="Coffee with a painted word card and two Mandarin voices" width="245">
  <img src="docs/images/brush.png" alt="Writing ten with a tapered brush on a phone" width="245">
  <img src="docs/images/grade.png" alt="A practice score with stroke feedback" width="245">
</p>

[Preview 36 of the 187 vocabulary illustrations](docs/images/vocabulary.webp) · [See the desktop clip player](docs/images/wide.png)

## Your data stays with you

- Everything runs on your phone or computer. Your voice, your text and your
  progress stay there.
- The default offline download is about 660 MB. In Explore → Offline library, choose
  **Install all three languages** to include all three
  voices (allow about 880 MB total). Wait for the items to show Saved before
  disconnecting. Browser storage can be cleared or evicted.
- No notifications, no streak guilt, no leaderboards.
- The app only loads files from its own site. Three things can reach other
  sites, and all three are off until you turn them on: online videos (YouTube
  or Bilibili), a phone AI model from Hugging Face, and your own AI server.

## Getting started

1. Open the link on your phone: Safari on iPhone, Chrome on Android.
2. Tap **Share → Add to Home Screen**. Now it opens like an app.
3. Go to **Learn** and start the first lesson. Or open **Translate**, tap
   **Start listening** and put the phone on the table.

The app itself can also be in 简体中文 or 繁體中文: **Me → Settings**.

<details>
<summary>More screenshots</summary>
<p align="center">
  <img src="docs/images/app-zh-hant.png" alt="The translator with the app in Traditional Chinese" width="195">
  <img src="docs/images/settings.png" alt="Translator settings: app language, translate my English into Mandarin, Chinese only and battery saver" width="195">
  <img src="docs/images/voices.png" alt="Voices: the Mandarin voice downloaded; Cantonese and two English voices ready to download" width="195">
</p>
</details>

## Good to know

- Cantonese translations use written Chinese with Hong Kong characters. Cantonese
  speakers read this, but it is not how they talk (no 佢哋, 係 or 唔).
- Noisy rooms, or people talking at the same time, cause more mistakes.
- The Cantonese voice is slow to start and sounds less natural than the Mandarin
  one.

## How well does it work?

We tested it on 400 recorded sentences from
[FLEURS](https://huggingface.co/datasets/google/fleurs) (200 Mandarin, 200
Cantonese).

| Test                             | Result                                 |
| -------------------------------- | -------------------------------------- |
| Speech to text, quiet room       | 5% of characters wrong                 |
| Speech to text, noise or a crowd | 7–19% wrong                            |
| Translation, everyday sentences  | right meaning 12 times out of 15       |
| Speed on a laptop (one core)     | text in about ¼ of the speech's length |
| Translation speed                | 0.1–0.3 s per sentence                 |

Real conversations will be a bit worse than these tests. All the numbers are in
[docs/benchmarks.md](docs/benchmarks.md).

## Thanks

This app is built on open models and open data.

- **Models**, run in the browser with
  [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) and
  [transformers.js](https://github.com/huggingface/transformers.js):
  [Silero VAD](https://github.com/snakers4/silero-vad) (hears when someone
  talks), [SenseVoice small](https://github.com/FunAudioLLM/SenseVoice) (speech
  to text), [Opus-MT zh-en](https://huggingface.co/Xenova/opus-mt-zh-en) and
  [en-zh](https://huggingface.co/Xenova/opus-mt-en-zh) (translation),
  [OpenCC](https://github.com/BYVoid/OpenCC) (Hong Kong characters) and Piper
  and VITS voices from
  [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models)
  (reading aloud, see [docs/tts.md](docs/tts.md)). The 836 prerecorded Mandarin scene lines were made
  locally with [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS). The word recordings were made
  on a computer with the Matcha Baker voice from sherpa-onnx (Apache-2.0; its
  training data is for non-commercial use, see
  [docs/learning/word-sounds.md](docs/learning/word-sounds.md)), and the few
  that Baker says wrong with
  [Kokoro v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)
  (Apache-2.0).
- **Data:** [CC-CEDICT](https://cc-cedict.org/wiki/) (CC BY-SA 4.0), the
  [HSK 3.0 list](https://github.com/ivankra/hsk30) (MIT),
  [jieba](https://github.com/fxsjy/jieba) word frequencies (MIT),
  [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) (LGPL-3.0+),
  [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) stroke order
  and the look-alike shapes made from it (Arphic PL),
  [OpenMoji](https://openmoji.org) pictures (CC BY-SA 4.0) and
  [to-jyutping](https://github.com/CanCLID/to-jyutping) (BSD-2-Clause).

Every model file is pinned by SHA-256 and served from this site. The full
licences are under **About** in the app, and in `content/licences/` in the
build.

## For developers

```sh
npm ci
npm run models       # once: download the speech, translation and voice models
npm run content      # once: build the dictionary, strokes and course
npm run dev          # http://localhost:5173/free-live-translator/
npm run test         # unit tests
npm run lint         # ESLint + Prettier
npm run build        # production build in dist/
npm run e2e          # check the build in headless Chrome
npm run mcp:build    # MCP server for desktop AI apps (see mcp/README.md)
```

Each push to `main` is tested and published to GitHub Pages
(`.github/workflows/deploy.yml`). The screenshots come from the real app. To take
them again, run the **README screenshot** workflow in the Actions tab, or
`npm run screenshot` and `npm run readme-shots` on your computer.

Where things are: `src/features` has one folder per screen, `src/engines` has
the logic with tests (dictionary, word splitting, tones, writing scores),
`src/data` is storage and backups, and `content/` is the course.

See the [design and character guide](docs/design-guide.md) before changing a screen, story or recording.

More docs: [learning app](docs/learning/README.md),
[your own AI](docs/ai.md), [hosting](docs/hosting.md),
[benchmarks](docs/benchmarks.md), [voices](docs/tts.md) and the first
[plan](PLAN.md).
