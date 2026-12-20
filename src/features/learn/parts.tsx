import { PracticeVoices } from '../words/PracticeVoices';
import { useState, type JSX } from 'react';
import { useSettings } from '../../app/settings';
import type { CourseWord, Example, Grammar, Note } from '../../content/course';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import { cardKey, entryOf } from '../../engines/lesson/course';
import { shownReading, readingOf } from '../../engines/lesson/questions';
import { wordIllustration } from '../words/art';
import { Picture } from '../words/Picture';
import { readingsFor } from '../words/reading';
import { RubyText, type WordPreview } from '../words/RubyText';
import { usePictures, valueOf } from '../words/useContent';
import { useVoice } from '../words/voiceContext';
import { useLearnMessages } from './messages';
import type { LessonText } from './useLearn';

/** A play button for Chinese text; disabled when no voice can read the language. */
export function SpeakButton({
  text,
  lesson,
  label,
  rate = 1,
  big = false,
  reading,
}: {
  text: string;
  lesson: LessonText;
  label?: string;
  rate?: number;
  big?: boolean;
  /** The reading in numbered pinyin, so a recording plays the right one. */
  reading?: string | undefined;
}): JSX.Element {
  const voice = useVoice();
  const t = useLearnMessages().lesson;
  const name = label ?? t.play;
  return (
    <button
      type="button"
      className={big ? 'btn big listen-btn' : 'btn speak-btn'}
      onClick={() => {
        voice.speak(text, lesson.voice, rate, undefined, undefined, reading);
      }}
      disabled={!voice.canSpeak(lesson.voice, text, reading)}
      aria-label={big ? undefined : name}
    >
      <SpeakerGlyph size={big ? 28 : 18} />
      {big && name}
    </button>
  );
}

/**
 * A course word in large characters, each over its reading. Readings follow
 * the learner's setting unless `reading` says otherwise; "on tap" shows a
 * button to reveal them.
 */
export function WordFace({
  word,
  lesson,
  reading,
}: {
  word: CourseWord;
  lesson: LessonText;
  /** 'auto' follows the setting; 'hide' keeps the answer hidden. */
  reading: 'auto' | 'show' | 'hide';
}): JSX.Element {
  const settings = useSettings();
  const t = useLearnMessages().lesson;
  const [revealed, setRevealed] = useState(false);
  const show =
    reading === 'show' || (reading === 'auto' && (settings.romanisation === 'always' || revealed));
  const written = lesson.written(word);
  const parts = readingsFor(written, entryOf(word), lesson.kind);
  return (
    <span className="stack tight word-face">
      <span className="hz lesson-word" lang={lesson.markup}>
        {parts.map((part, i) => (
          <ruby
            key={i}
            className={show && settings.toneColours && part.tone > 0 ? `t${String(part.tone)}` : ''}
          >
            {part.text}
            <rt className={show ? 'pinyin' : 'rt-hidden'}>{part.reading}</rt>
          </ruby>
        ))}
      </span>
      {reading === 'auto' && !show && settings.romanisation === 'tap' && (
        <button
          type="button"
          className="btn small-btn ghost"
          onClick={() => {
            setRevealed(true);
          }}
        >
          {t.showReading}
        </button>
      )}
    </span>
  );
}

/** The word's picture, when the content has one. */
export function WordPicture({
  word,
  size = 72,
}: {
  word: CourseWord;
  size?: number;
}): JSX.Element | null {
  const pictures = valueOf(usePictures());
  const image = wordIllustration(cardKey(word));
  if (image)
    return (
      <img className="picture word-art" src={image} alt={word.gloss} width={size} height={size} />
    );
  const code = pictures?.words[cardKey(word)];
  const shapes = code === undefined ? undefined : pictures?.shapes[code];
  return shapes ? <Picture shapes={shapes} label={word.gloss} size={size} /> : null;
}

/** A word to learn: picture, characters with reading, meaning, note and sound. */
export function WordCard({ word, lesson }: { word: CourseWord; lesson: LessonText }): JSX.Element {
  return (
    <div className="panel stack word-card">
      <div className="row word-card-top">
        <WordPicture word={word} />
        <WordFace word={word} lesson={lesson} reading="show" />
        <SpeakButton text={word.word} lesson={lesson} reading={word.pinyin} />
      </div>
      <p className="word-gloss">{word.gloss}</p>
      <PracticeVoices text={word.word} language={lesson.voice} reading={word.pinyin} />
      {word.note && <p className="muted small">{lesson.display(word.note)}</p>}
    </div>
  );
}

/** The lesson's words as a table: for the one-page (Classic) lesson and the intro. */
export function WordTable({
  words,
  lesson,
}: {
  words: readonly CourseWord[];
  lesson: LessonText;
}): JSX.Element {
  const t = useLearnMessages().lesson;
  return (
    <table className="word-table">
      <caption className="visually-hidden">{t.words}</caption>
      <tbody>
        {words.map((word) => (
          <tr key={word.word}>
            <th scope="row" className="hz" lang={lesson.markup}>
              {lesson.written(word)}
            </th>
            <td className="pinyin">{shownReading(readingOf(word, lesson.lang), lesson.lang)}</td>
            <td>
              {word.gloss}
              <PracticeVoices
                text={word.word}
                language={lesson.voice}
                reading={word.pinyin}
                collapsed
              />
            </td>
            <td>
              <SpeakButton text={word.word} lesson={lesson} reading={word.pinyin} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Chinese with tappable words and readings, in the lesson's script and romanisation. */
export function ChineseLine({
  text,
  lesson,
  source,
  translation,
  readingsVisible,
  replayBeforeOpen,
  onOpenWord,
  preview,
}: {
  text: string;
  lesson: LessonText;
  source: string;
  translation?: string;
  preview?: WordPreview | undefined;
  readingsVisible?: boolean;
  onOpenWord?: () => void;
  replayBeforeOpen?: ((word: string, offset: number, open: () => void) => void) | undefined;
}): JSX.Element {
  const shown = lesson.display(text);
  if (!lesson.dictionary) {
    return (
      <span className="hz" lang={lesson.markup}>
        {shown}
      </span>
    );
  }
  return (
    <RubyText
      text={shown}
      dictionary={lesson.dictionary}
      source={source}
      lang={lesson.markup}
      kind={lesson.kind}
      translation={translation}
      preview={preview}
      readingsVisible={readingsVisible}
      onOpenWord={onOpenWord}
      replayBeforeOpen={replayBeforeOpen}
    />
  );
}

function Examples({
  examples,
  lesson,
  source,
}: {
  examples: readonly Example[];
  lesson: LessonText;
  source: string;
}): JSX.Element | null {
  if (examples.length === 0) {
    return null;
  }
  return (
    <ul className="examples">
      {examples.map((example) => (
        <li key={example.zh} className="stack tight">
          <span className="row tight wrap">
            <ChineseLine
              text={example.zh}
              lesson={lesson}
              source={source}
              translation={example.en}
            />
            <SpeakButton text={example.zh} lesson={lesson} />
          </span>
          <span className="muted small">{example.en}</span>
          <PracticeVoices text={example.zh} language={lesson.voice} collapsed />
        </li>
      ))}
    </ul>
  );
}

function Paragraphs({ text, lesson }: { text: string; lesson: LessonText }): JSX.Element {
  return (
    <>
      {lesson
        .display(text)
        .split(/\n\s*\n/)
        .map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
    </>
  );
}

export function NoteCard({
  note,
  lesson,
  source,
}: {
  note: Note;
  lesson: LessonText;
  source: string;
}): JSX.Element {
  return (
    <section className="panel stack note-card">
      <h3 className="field-label">{lesson.display(note.title)}</h3>
      <Paragraphs text={note.body} lesson={lesson} />
      <Examples examples={note.examples} lesson={lesson} source={source} />
    </section>
  );
}

export function GrammarCard({
  grammar,
  lesson,
  source,
}: {
  grammar: Grammar;
  lesson: LessonText;
  source: string;
}): JSX.Element {
  const t = useLearnMessages().lesson;
  return (
    <section className="panel stack note-card grammar-card">
      <span className="mono-label">{t.grammar}</span>
      <h3 className="field-label">{lesson.display(grammar.title)}</h3>
      <p className="grammar-pattern hz" lang={lesson.markup}>
        {lesson.display(grammar.pattern)}
      </p>
      <Paragraphs text={grammar.body} lesson={lesson} />
      <Examples examples={grammar.examples} lesson={lesson} source={source} />
    </section>
  );
}

/** Pitch shapes of the tones, on a 1 (low) to 5 (high) scale, Chao numbers. */
const CONTOURS: Record<string, Record<string, readonly number[]>> = {
  pinyin: { '1': [5, 5], '2': [3, 5], '3': [2, 1, 4], '4': [5, 1] },
  jyutping: {
    '1': [5, 5],
    '2': [3, 5],
    '3': [3, 3],
    '4': [2, 1],
    '5': [2, 3],
    '6': [2, 2],
  },
};

/** A tone's pitch shape as a small line drawing. */
export function ToneContour({
  system,
  tone,
}: {
  system: 'pinyin' | 'jyutping';
  tone: string;
}): JSX.Element {
  const points = CONTOURS[system]?.[tone] ?? [3, 3];
  const step = 40 / Math.max(1, points.length - 1);
  const path = points
    .map(
      (level, i) => `${i === 0 ? 'M' : 'L'}${String(4 + i * step)} ${String(30 - (level - 1) * 6)}`,
    )
    .join(' ');
  return (
    <svg className="tone-contour" viewBox="0 0 48 34" width="48" height="34" aria-hidden="true">
      <line x1="2" y1="32" x2="46" y2="32" stroke="var(--c-line)" strokeWidth="1" />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
