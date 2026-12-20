import { useState, type JSX } from 'react';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import { useLocale } from '../../i18n/context';
import '../../design/words.css';
import { canCompare, practiceRecording, practiceSpeakers } from './practiceAudio';
import { useVoice, type ChineseVoice } from './voiceContext';

/** Compact comparisons, separate from lesson narration and the learner's recorder. */
export function PracticeVoices({
  text,
  reading,
  language = 'mandarin',
  disabled = false,
  beforePlay,
  collapsed = false,
}: {
  text: string;
  reading?: string | undefined;
  language?: ChineseVoice;
  disabled?: boolean;
  beforePlay?: () => void;
  collapsed?: boolean;
}): JSX.Element | null {
  const voice = useVoice();
  const locale = useLocale();
  const [slow, setSlow] = useState(false);
  if (language !== 'mandarin' || !text.trim()) return null;
  const bundled = practiceRecording(text, reading);
  if (!canCompare(text, reading, voice.castReady)) return null;
  const en = locale === 'en',
    trad = locale === 'zh-Hant';
  const label = en ? 'Compare Mandarin voices' : trad ? '比較普通話發音' : '比较普通话发音';
  const source = en ? 'Synthesized offline' : trad ? '本機合成語音' : '本地合成语音';
  const slowLabel = en ? 'Slow playback' : '慢速播放';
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
                voice.speak(
                  text,
                  language,
                  slow ? 0.75 : bundled ? 1 : 0.88,
                  undefined,
                  undefined,
                  reading,
                  1,
                  sid,
                  practiceRecording(text, reading, sid),
                );
              }}
            >
              <SpeakerGlyph size={15} />
              {name} {number}
            </button>
          );
        })}
      </div>
      <label className="practice-voice-speed small">
        <input
          type="checkbox"
          checked={slow}
          onChange={(event) => setSlow(event.currentTarget.checked)}
        />
        {slowLabel}
      </label>
    </div>
  );
  return collapsed ? (
    <details className="practice-voice-details">
      <summary>{label}</summary>
      {choices}
    </details>
  ) : (
    choices
  );
}
