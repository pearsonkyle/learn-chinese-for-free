import { useState, type JSX } from 'react';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import { useLocale } from '../../i18n/context';
import '../../design/words.css';
import { canCompare, practiceRecording, practiceSpeakers } from './practiceAudio';
import { useVoice, type ChineseVoice } from './voiceContext';

const femaleSpeakers = practiceSpeakers.filter((speaker) => speaker.gender === 'female');
const maleSpeakers = practiceSpeakers.filter((speaker) => speaker.gender === 'male');
const contrastCount = Math.min(femaleSpeakers.length, maleSpeakers.length);

/** Compact comparisons, separate from lesson narration and the learner's recorder. */
export function PracticeVoices({
  text,
  reading,
  language = 'mandarin',
  disabled = false,
  beforePlay,
  collapsed = false,
  summary,
  sequence,
}: {
  text: string;
  reading?: string | undefined;
  language?: ChineseVoice;
  disabled?: boolean;
  beforePlay?: () => void;
  collapsed?: boolean;
  summary?: string;
  sequence?: readonly { text: string; reading: string }[] | undefined;
}): JSX.Element | null {
  const voice = useVoice();
  const locale = useLocale();
  const [slow, setSlow] = useState(false);
  const [playSequence, setPlaySequence] = useState(false);
  const [contrastIndex, setContrastIndex] = useState(0);
  if (language !== 'mandarin' || !text.trim()) return null;
  const bundled = practiceRecording(text, reading);
  if (!canCompare(text, reading, voice.castReady)) return null;
  const en = locale === 'en',
    trad = locale === 'zh-Hant';
  const label = en ? 'Compare Mandarin voices' : trad ? '比較普通話發音' : '比较普通话发音';
  const source = bundled
    ? en
      ? 'Included offline · synthetic voices'
      : trad
        ? '內建離線合成語音'
        : '内置离线合成语音'
    : en
      ? 'Synthesized on device'
      : trad
        ? '本機合成語音'
        : '本地合成语音';
  const slowLabel = en ? 'Slow playback' : '慢速播放';
  const sequenceLabel =
    sequence?.length === 4
      ? en
        ? 'Play all four tones'
        : trad
          ? '播放四個聲調'
          : '播放四个声调'
      : en
        ? 'Play both sounds'
        : trad
          ? '播放兩個音'
          : '播放两个音';
  const contrastLabel = en
    ? 'Play female then male'
    : trad
      ? '先聽女聲，再聽男聲'
      : '先听女声，再听男声';
  const femaleSpeaker = femaleSpeakers[contrastIndex];
  const maleSpeaker = maleSpeakers[contrastIndex];
  const target = { text, reading };
  const play = (example: typeof target, sid: number, onEnd?: () => void): void => {
    const recording = practiceRecording(example.text, example.reading, sid);
    voice.speak(
      example.text,
      language,
      slow ? 0.75 : recording ? 1 : 0.88,
      onEnd,
      undefined,
      example.reading,
      1,
      sid,
      recording,
    );
  };
  const choices = (
    <div className="practice-voices" role="group" aria-label={label}>
      <span className="small muted">{collapsed ? source : `${label} · ${source}`}</span>
      <div className="practice-voice-buttons">
        {practiceSpeakers.map(({ id: sid, gender }, i) => {
          const female = gender === 'female';
          const name = female
            ? en
              ? 'Female'
              : trad
                ? '女聲'
                : '女声'
            : en
              ? 'Male'
              : trad
                ? '男聲'
                : '男声';
          const number = practiceSpeakers.slice(0, i + 1).filter((s) => s.gender === gender).length;
          return (
            <button
              key={sid}
              className="btn ghost"
              type="button"
              disabled={disabled}
              onClick={() => {
                beforePlay?.();
                if (
                  playSequence &&
                  sequence?.length &&
                  sequence.every((example) => practiceRecording(example.text, example.reading, sid))
                ) {
                  const next = (index: number): void => {
                    const example = sequence[index];
                    if (example)
                      play(
                        example,
                        sid,
                        index + 1 < sequence.length
                          ? () => {
                              next(index + 1);
                            }
                          : undefined,
                      );
                  };
                  next(0);
                  return;
                }
                play(target, sid);
              }}
            >
              <SpeakerGlyph size={15} />
              {name} {number}
            </button>
          );
        })}
      </div>
      <div className="row tight wrap practice-voice-options">
        {bundled && !(playSequence && sequence) && femaleSpeaker && maleSpeaker && (
          <button
            className="btn ghost practice-voice-contrast"
            type="button"
            disabled={disabled}
            onClick={() => {
              beforePlay?.();
              setContrastIndex((contrastIndex + 1) % contrastCount);
              play(target, femaleSpeaker.id, () => {
                play(target, maleSpeaker.id);
              });
            }}
          >
            <SpeakerGlyph size={15} />
            {contrastLabel}
          </button>
        )}
        {sequence && (
          <label className="practice-voice-speed small">
            <input
              type="checkbox"
              disabled={disabled}
              checked={playSequence}
              onChange={(event) => {
                setPlaySequence(event.currentTarget.checked);
              }}
            />
            {sequenceLabel}
          </label>
        )}
        <label className="practice-voice-speed small">
          <input
            type="checkbox"
            disabled={disabled}
            checked={slow}
            onChange={(event) => {
              setSlow(event.currentTarget.checked);
            }}
          />
          {slowLabel}
        </label>
      </div>
    </div>
  );
  return collapsed ? (
    <details className="practice-voice-details">
      <summary>{summary ? `${label} · ${summary}` : label}</summary>
      {choices}
    </details>
  ) : (
    choices
  );
}
