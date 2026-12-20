# Reading translations aloud (text to speech)

Since v0.15.0 the app can read lines aloud: the Chinese for your English (for
the people at the table), and the English for heard Chinese (for you, ideally
through earphones). Everything runs on the device with the
[sherpa-onnx 1.12.20](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.20)
WebAssembly build, the same engine and version as speech recognition.

## Voices

The offline saver includes Mandarin and adds Cantonese for Cantonese learners.
The full language install also includes English (Lessac and Ryan) and Cantonese for
all tracks. Individual voices are available in Settings → Voices. The shared
voice engine is about 11 MB.

| Voice     | Speaks                      | Download | Model                                                                                                                                             |
| --------- | --------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Huayan    | Mandarin, female            | 62 MB    | [Piper zh_CN huayan medium](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-zh_CN-huayan-medium.tar.bz2)            |
| AISHELL-3 | Mandarin, multiple speakers | 31 MB    | [sherpa-onnx voice catalogue](https://k2-fsa.github.io/sherpa/onnx/tts/pretrained_models/vits.html)                                               |
| Xiaomai   | Cantonese, female           | 109 MB   | [VITS Cantonese (xiaomaiiwn)](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-cantonese-hf-xiaomaiiwn.tar.bz2)            |
| Lessac    | English (US), female        | 18 MB    | [Piper en_US lessac medium, int8](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-lessac-medium-int8.tar.bz2) |
| Ryan      | English (US), male          | 18 MB    | [Piper en_US ryan medium, int8](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-en_US-ryan-medium-int8.tar.bz2)     |

### Character voices and pronunciation

The Mandarin pack includes a separate cast model. Each of 33 character IDs
maps to a different speaker index in [cast.ts](../src/features/clips/cast.ts).
Cantonese has one voice, so character differences use pitch and pace.
Both packs run locally. The lower Cantonese comparison is labelled simulated.

The word buttons use Mandarin speakers 6 and 10. In a browser spot check,
the middle pitch estimates for 咖啡 were about 250 Hz and 140 Hz respectively.
These are approximate measurements for that word. The 8 kHz model can soften
consonants, and isolated 妈、麻、马、骂 did not always give distinct tone contours.
Use the syllable drills for tone work. Pitch and level
checks do not establish intelligibility or replace native-speaker review.

### Prerecorded scene dialogue

The app includes 1,748 dialogue recordings, 264 character story lines, 196 isolated word takes and eleven fallback number sounds (about 39 MB in total). These play before the optional speech models load. The [Mandarin](../content/clips/takes.json), [Cantonese](../content/clips/cantonese.json) and [English](../content/clips/english.json) indexes match the exact role and line. A changed script or a decode failure falls back to local synthesis when available. Speed changes preserve pitch.

- **Mandarin** has 836 mono 24 kHz takes created locally with [Qwen3-TTS CustomVoice](https://github.com/QwenLM/Qwen3-TTS). The browser never loads Qwen weights. The 33 characters share base voices with individual direction and register. Qiao uses Sohee and Xiaoming uses Dylan with its dialect override disabled.
- **Cantonese** has 38 takes using Xiaomai with pace and pitch variations. The lexicon includes supplemental readings for eight missing traditional characters.
- **English** has 874 takes using Lessac and Ryan with adjustments per character. Changing the audio keeps the current line. The Chinese caption stays visible without syllable highlighting because word order can differ.
- **Count aloud** uses Mo’s or Lulu’s own number recordings with the Matcha Baker readings as a fallback. No speech model is needed for this drill.

We measured duration, level and approximate pitch and compared local SenseVoice transcriptions of Mandarin takes against the script in pinyin. We rerendered suspect lines and adjusted pace. The recognizer sometimes writes homophones or drops 儿. Recognition and pitch estimates cannot establish tone accuracy or how natural a voice sounds. A fluent listener should review pronunciation before using these as reference recordings.

The [33 character stories](../content/course/stories-cast.json) each have four lines in both Mandarin and Cantonese. The audio filenames combine `lore-`, the cast ID and a zero-based line number, with an extra `hk-` prefix for Cantonese. When editing a line, update the corresponding recording too.

[Isolated Mandarin words](../content/clips/solos.json) reuse the actor’s Qwen CustomVoice settings. They are newly synthesized readings, without waveform cloning. The lookup requires the same actor, text and tonal reading. When no recording matches, the player slows the original performance to at most 0.78× speed.

[Word readings](../content/clips/readings.json) are keyed to the same take IDs. A vertical bar separates words and a space separates syllables in a word. Each reading must cover the exact Chinese text, including repeated words. The player estimates the syllable boundaries of the original Chinese audio from its loudness envelope, extracts the chosen occurrence and tapers both edges before slowing it down. An English dub still replays the Chinese word.

After building, run `npm run e2e:offline` to decode every bundled MP3 in an offline browser and check for silence, sustained clipping and abnormal duration.

## Translation playback

- **Which voice reads what.** Chinese for "Translate my English into
  Mandarin" is read by Huayan. Chinese for "Cantonese" is read by Xiaomai if it
  is downloaded. Without a matching voice the app leaves Cantonese audio
  unavailable. English is read by the chosen English voice.
- **Xiaomai is slow.** It is the only offline Cantonese voice sherpa-onnx
  offers, and needs about 3 seconds of work per second of speech on a desktop
  CPU (a 2 s sentence takes about 6 s before it starts), and about 260 MB of
  memory while loaded. It reads the standard written Chinese the app produces
  in Cantonese pronunciation.
- **One voice in memory at a time.** Each voice runs in its own worker; using
  a different voice replaces it, and a voice unused for 3 minutes is unloaded.
  (sherpa-onnx 1.12.20 also cannot switch espeak-ng languages inside one
  runtime: a Mandarin voice loaded after an English one fails to speak.)
- **The mic ignores the app.** While a line is read, and for half a second
  after, microphone audio is dropped instead of transcribed; speech already
  under way is finished off first. This also means people cannot be heard
  while the app talks.
- **Read my Chinese aloud** (off by default) reads the Chinese for your
  English as soon as it appears. Each line also has a speaker button.
- **Slower and faster speech.** The voices' own speed setting hardly changes
  them: Huayan asked for half speed is only about 1.3 times longer. So a voice
  speaks at its natural pace and the clip is then time-stretched to the speed
  asked for, keeping its pitch (`src/tts/stretch.ts`, overlap-add with a short
  search so the waves line up). A story line that takes 1.9 s at 1× takes
  2.5 s at 0.75× and 1.6 s at 1.25×. Stretching a 4 s clip takes a few
  milliseconds. System voices use the browser's own speech rate.

## Words are recorded, not read (0.32)

Single words and syllables on the learning pages play recordings made ahead of
time with a clearer voice (Matcha Baker), with the dictionary's reading and tone
changes forced and every clip checked by a recogniser and the tone checker.
The in-browser voices still read sentences, stories and translations. See
[learning/word-sounds.md](learning/word-sounds.md).

## How the voices were chosen

Fifteen sherpa-onnx voices were run in the app's WebAssembly build (one thread,
in Node, on a 4-core cloud CPU) on the app's own test sentences (15 Mandarin,
15 Cantonese, 15 English). Intelligibility is the error rate of the app's own
recogniser (SenseVoice) on each voice's speech: character error rate for
Chinese, word error rate for English. Memory is the WebAssembly memory
actually used after loading and after the 15 sentences (each runtime reserves
512 MB of address space, but only touched pages count).

| Voice                         | Language  | Download | Memory (load / after) | Speed (RTF) | Recogniser error | Notes                         |
| ----------------------------- | --------- | -------- | --------------------- | ----------- | ---------------- | ----------------------------- |
| **Piper lessac medium int8**  | English   | 18.6 MB  | 53 / 79 MB            | 0.45–0.51   | 2.3%             | chosen                        |
| **Piper ryan medium int8**    | English   | 18.6 MB  | 53 / 75 MB            | 0.46        | 2.3%             | chosen (male)                 |
| Piper amy low int8            | English   | 18.6 MB  | 52 / 77 MB            | 0.34        | 2.3%             | 16 kHz, duller                |
| Piper amy low                 | English   | 61 MB    | 139 MB                | 0.23–0.28   | 3.4%             |                               |
| Kitten nano 0.2 fp16          | English   | 24 MB    | 159 / 177 MB          | 0.65–0.69   | 4.5%             | 8 voices, slower              |
| **Piper huayan medium**       | Mandarin  | 62 MB    | 139 / 153 MB          | 0.33–0.35   | 4.4%             | chosen; reads Traditional too |
| VITS aishell3                 | Mandarin  | 31 MB    | 77 / 115 MB           | 0.21        | 9.8%             | 174 voices, 8 kHz audio       |
| VITS fanchen-C                | Mandarin  | 118 MB   | 270 MB                | 2.6         | 0.0%             | too slow                      |
| Matcha baker + vocos          | Mandarin  | 125 MB   | 326 MB                | 0.39        | 1.6%             | too much memory               |
| Matcha zh-en + vocos          | Mandarin  | 126 MB   | 322 MB                | 0.27        | 1.1%             | too much memory               |
| MeloTTS zh_en                 | Mandarin  | 169 MB   | 369 MB                | 3.0         | 2.2%             | too slow and large            |
| **VITS Cantonese xiaomaiiwn** | Cantonese | 109 MB   | 258 MB                | 2.7–2.8     | 15% / 21%        | chosen: the only one          |
| same, 8-bit (our own)         | Cantonese | 37 MB    | 107 / 148 MB          | 3.2         |                  | smaller but slower; not used  |

- RTF is seconds of computing per second of speech; below 1 is faster than
  real time. A phone's single core is in the same range as this CPU, so expect
  similar or slightly slower numbers on an iPhone.
- The two Cantonese error rates are for colloquial Cantonese sentences and for
  the app's own output (standard written Chinese in Hong Kong characters).
  Part of it is the recogniser: SenseVoice itself makes 5.7% errors on
  recorded Cantonese.
- Loading a voice takes about 2 s (the engine plus the model), then the
  first sentence about 0.5 to 1 s for the Piper voices. In headless Chrome
  the build loaded Huayan in 2.4 s and spoke a 1.8 s sentence in 0.75 s.

## Build

`scripts/fetch-tts.mjs` (part of `npm run models`) downloads the pinned
archives (`scripts/tts-config.mjs`, SHA-256 checked), keeps only the files
each voice needs (the espeak-ng data is cut to one language, about 1 MB),
joins them into one bundle per voice and splits it into 20 MiB parts for the
resumable downloader. The runtime's glue script normally loads a voice baked
into a data package; that loader is cut out, checked against exact markers,
so voices are written into its file system at run time instead.

Licences: the Piper voices come from the Piper project (Lessac: Blizzard 2013
data; Ryan: RyanSpeech), Huayan's training data has no stated licence, and
Xiaomai is a community VITS model. They are fine for personal use; check
before any public or commercial release.

## Mandarin practice voices

The Pinyin and tone drills use eight AISHELL-3 speakers, four female and four
male. The labels follow the [AISHELL-3 speaker metadata](https://huggingface.co/datasets/AISHELL/AISHELL-3/blob/main/spk-info.txt).
The app caches the MP3s with its service worker. Lesson cards, story lines,
exercises, shadowing, review answers, writing practice, the counting drill and word details
reuse a file only for a matching reading when one is shown.
**Slow playback** keeps the speaker's pitch while playing their example at 0.75×.
In **Pinyin sounds**, turn on **Play both sounds** to hear a sound pair in the
same voice and at the same rate. Try **zǎo / zhǎo** for the initial consonant
or **mǎi / mài** for the difference between tones three and four. In **Single tones**, turn on **Play all four
tones** to hear the current syllable in tone order from the selected speaker.
Open the voice comparison under a syllable in **Sound by sound** to hear its
pronunciation in that word.
The optional Mandarin cast provides live synthesis for other text.
The examples are synthetic. Tone changes apply to the spoken form while
the lookup key retains the dictionary reading.
The bundled lesson vocabulary covers the Pinyin foundations and HSK 1 words that
the renderer can pronounce from the course pinyin. Fused erhua and isolated neutral particles
use the app's other pronunciation sources when available.
Every HSK 2 and HSK 3 unit has a selection of bundled practice words. The voice picker follows
the lesson reading when the app includes multiple pronunciations, such as
**xué sheng** and **xué shēng** for 学生.
The HSK 2 travel unit includes every vocabulary word and grammar example.
Character pages offer comparison audio for supported individual readings, such as
**xíng** and **háng** for 行, so learners can hear each one beside its meaning.
The café, dates, talent show, Great Wall and basketball stories include
comparison audio for every line. The lost-phone story includes comparison
audio for nine lines. Its line with 哪儿 keeps the original narration for
the fused **nǎr** sound. The same comparison recordings are available in shadowing.
The generator converts the lesson's pinyin directly to the model's sound
tokens, so words with multiple readings use the reading taught in context,
such as **shuì jiào** for 睡觉 and **yín háng** for 银行. Open **Compare Mandarin
voices** below a supported story line to listen to the same phrase in different
voices. **Play female then male** plays two takes in sequence at the selected
speed and selects a different pair each time. Story narration keeps its
character voice.

To rebuild from the repository root, use Python 3.10+, NumPy, sherpa-onnx,
praat-parselmouth and ffmpeg with an extracted vits-icefall-zh-aishell3 model.

```sh
python scripts/sounds/drill-voices.py /path/to/vits-icefall-zh-aishell3 --resume
```

With `--resume`, the script checks existing files and renders missing ones.
Use `--missing-only` to add takes without decoding files that already exist.
Omit it to regenerate all takes when changing the lexicon, tones or speakers.
Commit the MP3s and `src/features/words/drillReadings.json` together.
The script checks decoded levels and duration, then measures the isolated
syllables' pitch contours after [Praat pitch adjustment](https://parselmouth.readthedocs.io/en/stable/examples/pitch_manipulation.html).
Listen to connected speech separately to assess diction, rhythm and tone changes.
