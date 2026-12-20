import type { JSX } from 'react';
import { useSettings } from '../../app/settings';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import type { ReadingGroup } from '../../engines/dictionary/readings';
import type { WordEntry } from '../../engines/dictionary/types';
import { ToneContour } from '../learn/parts';
import { useWordsMessages } from '../words/messages';
import { PracticeVoices } from '../words/PracticeVoices';
import { practiceRecording } from '../words/practiceAudio';
import { displayPinyin, writtenForm } from '../words/reading';
import { useVoice, type ChineseVoice } from '../words/voiceContext';
import { useWords } from '../words/wordsContext';

/**
 * A reading as a coloured bubble, Mandarin or Cantonese, with its tone's
 * pitch shape. A tap says it: a Mandarin reading plays an exact recording
 * when available (中 zhòng on its own). Otherwise the
 * character alone for its usual reading, and a word for another reading,
 * since a voice reads a lone character the usual way (中 alone is always
 * zhōng, so zhòng is said in 看中).
 */
function ReadingChip({
  language,
  reading,
  numbered,
  char,
  text,
  word,
}: {
  language: ChineseVoice;
  reading: string;
  /** The reading in numbered pinyin or jyutping (zhong4). */
  numbered: string;
  char: string;
  text: string;
  word: string | null;
}): JSX.Element {
  const t = useWordsMessages().char;
  const voice = useVoice();
  const recorded =
    language === 'mandarin' &&
    (voice.hasRecording(char, numbered) || !!practiceRecording(char, numbered));
  const label = t.playReading(reading, recorded ? null : word);
  return (
    <button
      type="button"
      className={`reading-chip ${language}`}
      aria-label={`${language === 'mandarin' ? t.mandarin : t.cantonese} · ${label}`}
      title={label}
      disabled={!recorded && !voice.canSpeak(language)}
      onClick={() => {
        if (recorded) {
          voice.speak(char, language, 1, undefined, undefined, numbered);
        } else {
          voice.speak(text, language);
        }
      }}
    >
      <span className="reading-chip-lang" aria-hidden="true">
        {language === 'mandarin' ? t.mandarin : t.cantonese}
      </span>
      <span
        className="reading-chip-text"
        lang={language === 'mandarin' ? 'zh-Latn-pinyin' : 'yue-Latn'}
      >
        {reading}
      </span>
      <ToneContour
        system={language === 'mandarin' ? 'pinyin' : 'jyutping'}
        tone={toneOf(numbered)}
      />
      <SpeakerGlyph size={13} />
    </button>
  );
}

function toneOf(syllable: string): string {
  return /([1-6])$/.exec(syllable)?.[1] ?? '5';
}

/**
 * The ways to say a character, each with its own meanings and an example
 * word, so that 中 zhōng "middle; China" and 中 zhòng "to hit (a target)" do
 * not run together in one list.
 */
export function CharReadings({
  char,
  groups,
  lang,
}: {
  char: string;
  groups: readonly ReadingGroup[];
  lang: string;
}): JSX.Element {
  const t = useWordsMessages().char;
  const settings = useSettings();
  const words = useWords();
  const cantoneseFirst = settings.track === 'cantonese';
  const spoken = (
    example: WordEntry | null,
    index: number,
    script: 'simplified' | 'traditional',
  ) => (index === 0 || example === null ? char : writtenForm(example, script));

  return (
    <ol className="reading-groups" aria-label={t.readings}>
      {groups.map((group, index) => {
        const word =
          index === 0 || group.example === null
            ? null
            : writtenForm(group.example, settings.script);
        const mandarin = (
          <ReadingChip
            key="m"
            language="mandarin"
            reading={displayPinyin(group.pinyin)}
            numbered={group.pinyin}
            char={char}
            text={spoken(group.example, index, 'simplified')}
            word={word}
          />
        );
        const cantonese = group.jyutping.map((reading) => (
          <ReadingChip
            key={reading}
            language="cantonese"
            reading={reading}
            numbered={reading}
            char={char}
            text={spoken(group.example, index, 'traditional')}
            word={word}
          />
        ));
        return (
          <li key={group.pinyin} className="reading-group">
            <div className="row tight wrap">
              {cantoneseFirst ? [...cantonese, mandarin] : [mandarin, ...cantonese]}
            </div>
            <p className="reading-meanings">{group.definitions.join('; ')}</p>
            {groups.length > 1 && practiceRecording(char, group.pinyin) && (
              <PracticeVoices
                text={char}
                reading={group.pinyin}
                collapsed
                summary={displayPinyin(group.pinyin)}
              />
            )}
            {group.example && (
              <p className="small muted reading-example">
                {t.asIn}{' '}
                <button
                  type="button"
                  className="word-chip"
                  onClick={() => {
                    if (group.example) {
                      words.open({ word: group.example.simplified, source: 'dictionary' });
                    }
                  }}
                >
                  <span className="hz" lang={lang}>
                    {writtenForm(group.example, settings.script)}
                  </span>{' '}
                  <span className="small muted">{displayPinyin(group.example.pinyin)}</span>
                </button>{' '}
                {group.example.definitions[0]}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
