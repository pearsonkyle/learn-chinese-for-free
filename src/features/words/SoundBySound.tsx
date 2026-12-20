import { useEffect, useRef, useState, type JSX } from 'react';
import { soundParts, type SoundPart } from '../../engines/sounds/parts';
import { ToneContour } from '../learn/parts';
import { useWordsMessages } from './messages';
import { PracticeVoices } from './PracticeVoices';
import { practiceRecording } from './practiceAudio';
import { displayPinyin } from './reading';
import { useVoice } from './voiceContext';

/** Syllables are played this much slower than normal speech. */
const SLOW = 0.75;
/** The pause between syllables, in ms. */
const GAP_MS = 250;

type Rule = 'third' | 'bu' | 'yi';

function ruleFor(part: SoundPart): Rule {
  return part.char === '不' ? 'bu' : part.char === '一' ? 'yi' : 'third';
}

function toneOf(syllable: string): string {
  return /([1-5])$/.exec(syllable)?.[1] ?? '5';
}

/**
 * A word sound by sound: each syllable as it is said in this word, after
 * tone changes, to hear one at a time, slowly, and then the whole word. Only
 * shown when every syllable has a recording, so each one is said exactly.
 */
export function SoundBySound({
  word,
  pinyin,
  lang,
  toneColours,
}: {
  word: string;
  pinyin: string;
  lang: string;
  toneColours: boolean;
}): JSX.Element | null {
  const messages = useWordsMessages();
  const t = messages.sounds;
  const voice = useVoice();
  const parts = soundParts(word, pinyin);
  /** The syllable playing, parts.length for the whole word, null when quiet. */
  const [current, setCurrent] = useState<number | null>(null);
  const runRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const quiet = (): void => {
    runRef.current += 1;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCurrent(null);
  };

  useEffect(
    () => () => {
      runRef.current += 1;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    },
    [],
  );

  if (
    parts.length < 2 ||
    !parts.every(
      (part) => voice.hasRecording(part.char, part.said) || practiceRecording(part.char, part.said),
    )
  ) {
    return null;
  }

  const sayOne = (i: number): void => {
    quiet();
    const part = parts[i];
    if (!part) {
      return;
    }
    const run = runRef.current;
    setCurrent(i);
    voice.speak(
      part.char,
      'mandarin',
      SLOW,
      () => {
        if (runRef.current === run) {
          setCurrent(null);
        }
      },
      undefined,
      part.said,
    );
  };

  const playAll = (): void => {
    if (current !== null) {
      quiet();
      voice.stop();
      return;
    }
    quiet();
    const run = runRef.current;
    const step = (i: number): void => {
      if (runRef.current !== run) {
        return;
      }
      setCurrent(i);
      const next = (): void => {
        if (runRef.current === run) {
          timerRef.current = setTimeout(() => {
            step(i + 1);
          }, GAP_MS);
        }
      };
      const part = parts[i];
      if (part) {
        voice.speak(part.char, 'mandarin', SLOW, next, undefined, part.said);
      } else {
        voice.speak(
          word,
          'mandarin',
          1,
          () => {
            if (runRef.current === run) {
              setCurrent(null);
            }
          },
          undefined,
          pinyin,
        );
      }
    };
    step(0);
  };

  const changed = parts.filter((part) => part.said !== part.written);

  return (
    <section className="sound-by-sound stack tight" aria-label={t.title}>
      <div className="row tight wrap sound-by-sound-head">
        <span className="mono-label">{t.title}</span>
        <button
          type="button"
          className="btn small-btn"
          aria-pressed={current !== null}
          onClick={playAll}
        >
          {current !== null ? messages.stopListening : t.playSlowly}
        </button>
      </div>
      <ol className="syllable-row">
        {parts.map((part, i) => {
          const tone = toneOf(part.said);
          const shown = `${displayPinyin(part.said)}${part.suffix}`;
          const on = current === i || current === parts.length;
          return (
            <li key={`${part.char}-${String(i)}`}>
              <button
                type="button"
                className={on ? 'syllable-chip on' : 'syllable-chip'}
                aria-label={t.playSyllable(shown)}
                aria-current={current === i ? 'true' : undefined}
                onClick={() => {
                  sayOne(i);
                }}
              >
                <span className="hz" lang={lang}>
                  {part.char}
                </span>
                <span
                  className={toneColours && tone !== '5' ? `pinyin t${tone}` : 'pinyin'}
                  lang="zh-Latn-pinyin"
                >
                  {shown}
                </span>
                <ToneContour system="pinyin" tone={tone} />
              </button>
            </li>
          );
        })}
      </ol>
      {parts.map((part, i) => (
        <PracticeVoices
          key={i}
          text={part.char}
          reading={part.said}
          collapsed
          summary={displayPinyin(part.said)}
          beforePlay={quiet}
        />
      ))}
      {changed.map((part) => (
        <p key={part.written + part.char} className="small muted">
          {t.change(
            part.char,
            displayPinyin(part.written),
            displayPinyin(part.said),
            ruleFor(part),
          )}
        </p>
      ))}
    </section>
  );
}
