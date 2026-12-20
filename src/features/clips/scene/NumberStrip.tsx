import { useState, type JSX } from 'react';
import { useLocale } from '../../../i18n/context';
import { SpeakerGlyph } from '../../../design/SpeakerGlyph';
import { PracticeVoices } from '../../words/PracticeVoices';
import { useVoice } from '../../words/voiceContext';
import { actorTake } from './WordReplay';

const digits = Array.from('零一二三四五六七八九十');
const reading = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ', 'shí'];
const numbered = [
  'ling2',
  'yi1',
  'er4',
  'san1',
  'si4',
  'wu3',
  'liu4',
  'qi1',
  'ba1',
  'jiu3',
  'shi2',
];

/** Stop the episode before taking over its audio output for a short drill. */
export function NumberStrip({
  actor,
  onListen,
}: {
  actor: 'lu' | 'mo';
  onListen: () => void;
}): JSX.Element {
  const voice = useVoice();
  const locale = useLocale();
  const [selected, setSelected] = useState(0);
  return (
    <details className="number-strip">
      <summary>
        <SpeakerGlyph size={18} />{' '}
        {locale === 'en'
          ? 'Count aloud · 0–10'
          : locale === 'zh-Hans'
            ? '一起数 · 0–10'
            : '一起數 · 0–10'}
      </summary>
      <div className="digit-buttons">
        {digits.map((d, i) => (
          <button
            className="btn"
            type="button"
            aria-pressed={i === selected}
            key={d}
            onClick={() => {
              onListen();
              setSelected(i);
              const file = actorTake(actor, d, reading[i] ?? '');
              const base = import.meta.env.BASE_URL + 'scenes/audio/';
              const src = base + 'digit-' + String(i) + '.mp3';
              const recording = file ? { solo: base + file + '.mp3', src } : src;
              voice.speak(
                d,
                'mandarin',
                1,
                undefined,
                undefined,
                numbered[i],
                undefined,
                undefined,
                recording,
              );
            }}
          >
            <span>{i}</span>
            <ruby lang="zh-Hans">
              {d}
              <rt>{reading[i]}</rt>
            </ruby>
          </button>
        ))}
      </div>
      <div className="number-beads" aria-hidden="true">
        {digits.slice(1).map((d, i) => (
          <span key={d} className={i < selected ? 'filled' : ''} />
        ))}
      </div>
      <PracticeVoices
        text={digits[selected] ?? ''}
        reading={numbered[selected]}
        beforePlay={onListen}
        collapsed
      />
      <p className="small">
        {locale === 'en'
          ? 'Count with 二 (èr). Before a measure word, use 两 (liǎng), as in 两条鱼, two fish.'
          : locale === 'zh-Hans'
            ? '数数用“二”，量词前常用“两”，比如两条鱼。'
            : '數數用「二」，量詞前常用「兩」，比如兩條魚。'}
      </p>
    </details>
  );
}
