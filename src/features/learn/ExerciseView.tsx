import { PracticeVoices } from '../words/PracticeVoices';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type SyntheticEvent,
  type JSX,
  type ReactNode,
} from 'react';
import type { Exercise } from '../../content/course';
import { checkJyutping, checkPinyin } from '../../engines/lesson/answers';
import type { WordRef } from '../../engines/lesson/course';
import { wordId } from '../../engines/lesson/course';
import {
  shownReading,
  type MatchQuestion,
  type OrderQuestion,
  type PickQuestion,
  type Question,
} from '../../engines/lesson/questions';
import type { Outcome } from '../../engines/lesson/run';
import { SpeakAnswer } from '../speak/SpeakAnswer';
import { useVoice } from '../words/voiceContext';
import { useLearnMessages, type LearnMessages } from './messages';
import { SpeakButton, ToneContour, WordFace } from './parts';
import type { LessonText } from './useLearn';

interface Result {
  outcome: Outcome;
  /** What to say under "Right!" or "The answer:". */
  message: string;
  answer: string | null;
}

/** Keys are for the page, not for a field being typed in or an open sheet. */
function keysFree(event: KeyboardEvent): boolean {
  const target = event.target;
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  if (document.querySelector('[aria-modal="true"]')) {
    return false;
  }
  return !(
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function ToneLabel({
  tone,
  system,
  t,
}: {
  tone: string;
  system: 'pinyin' | 'jyutping';
  t: LearnMessages['lesson'];
}): JSX.Element {
  // Jyutping writes the tone as a number, so its answers show only the shape and name.
  return (
    <span className="tone-option">
      <ToneContour system={system} tone={tone} />
      <span>
        {system === 'pinyin' && <span className="tone-number">{tone} · </span>}
        {t.toneNames[system][tone] ?? tone}
      </span>
    </span>
  );
}

/** The question at the top: a word, a sound, a sentence with a gap… */
function Prompt({
  exercise,
  lesson,
  word,
  t,
  selected,
}: {
  exercise: Exercise;
  lesson: LessonText;
  word: WordRef | null;
  t: LearnMessages['lesson'];
  selected: string | null;
}): JSX.Element {
  const voice = useVoice();
  const autoPlayed = useRef(false);
  const playListen = useEffectEvent(() => {
    if (
      exercise.type === 'listen' &&
      !autoPlayed.current &&
      voice.canSpeak(lesson.voice, exercise.word, word?.word.pinyin)
    ) {
      autoPlayed.current = true;
      voice.speak(exercise.word, lesson.voice, 1, undefined, undefined, word?.word.pinyin);
    }
  });
  useEffect(() => {
    playListen();
  }, []);

  switch (exercise.type) {
    case 'meaning':
      return word ? (
        <div className="row prompt-word">
          <WordFace word={word.word} lesson={lesson} reading="auto" />
          <SpeakButton
            text={lesson.written(word.word)}
            lesson={lesson}
            reading={word.word.pinyin}
          />
        </div>
      ) : (
        <span />
      );
    case 'reading':
    case 'type':
      return word ? <WordFace word={word.word} lesson={lesson} reading="hide" /> : <span />;
    case 'speak':
      return word ? (
        <div className="row prompt-word">
          <WordFace word={word.word} lesson={lesson} reading="auto" />
          <SpeakButton
            text={lesson.written(word.word)}
            lesson={lesson}
            reading={word.word.pinyin}
          />
        </div>
      ) : (
        <span />
      );
    case 'hanzi':
      // The title already asks for the meaning: "Which is “company”?"
      return <span />;
    case 'tone':
      return (
        <div className="row prompt-word">
          <span className="pinyin prompt-syllable">
            {shownReading(exercise.syllable, lesson.lang)}
          </span>
          {exercise.char && (
            <>
              <span className="hz prompt-char" lang={lesson.markup}>
                {lesson.display(exercise.char)}
              </span>
              <SpeakButton
                text={lesson.display(exercise.char)}
                lesson={lesson}
                reading={lesson.lang === 'zh-HK' ? undefined : exercise.syllable}
              />
            </>
          )}
        </div>
      );
    case 'listen':
      return (
        <div className="row wrap">
          <SpeakButton text={exercise.word} reading={word?.word.pinyin} lesson={lesson} big />
          <SpeakButton
            text={exercise.word}
            reading={word?.word.pinyin}
            lesson={lesson}
            rate={0.7}
            label={t.playSlowly}
          />
        </div>
      );
    case 'fill': {
      const [before = '', after = ''] = exercise.sentence.split('__');
      return (
        <div className="stack tight">
          <p className="hz fill-sentence" lang={lesson.markup}>
            {lesson.display(before)}
            <span className={selected ? 'fill-gap filled' : 'fill-gap'}>
              {selected ? lesson.display(selected) : ' '}
            </span>
            {lesson.display(after)}
          </p>
          <p className="muted">{exercise.translation}</p>
        </div>
      );
    }
    case 'order':
      return <p className="prompt-gloss">{exercise.translation}</p>;
    case 'choice':
      return exercise.zh ? (
        <span className="hz prompt-zh" lang={lesson.markup}>
          {lesson.display(exercise.zh)}
        </span>
      ) : (
        <span />
      );
    case 'match':
      return <span />;
  }
}

function promptTitle(
  exercise: Exercise,
  word: WordRef | null,
  t: LearnMessages['lesson'],
  lesson: LessonText,
): string {
  switch (exercise.type) {
    case 'meaning':
      return t.prompts.meaning;
    case 'hanzi':
      return t.prompts.hanzi(word?.word.gloss ?? exercise.word);
    case 'reading':
      return t.prompts.reading;
    case 'tone':
      return t.prompts.tone;
    case 'listen':
      return t.prompts.listen;
    case 'match':
      return t.prompts.match;
    case 'order':
      return t.prompts.order;
    case 'fill':
      return t.prompts.fill;
    case 'type':
      return lesson.lang === 'zh-HK' ? t.prompts.typeJyutping : t.prompts.typePinyin;
    case 'choice':
      return lesson.display(exercise.prompt);
    case 'speak':
      return t.prompts.speak;
  }
}

function PickAnswers({
  question,
  exercise,
  lesson,
  selected,
  onSelect,
  result,
  t,
}: {
  question: PickQuestion;
  exercise: Exercise;
  lesson: LessonText;
  selected: string | null;
  onSelect: (id: string) => void;
  result: Result | null;
  t: LearnMessages['lesson'];
}): JSX.Element {
  const system = lesson.lang === 'zh-HK' ? 'jyutping' : 'pinyin';
  return (
    <ul className={exercise.type === 'tone' ? 'answers tone-answers' : 'answers'}>
      {question.options.map((option, i) => {
        const state = !result
          ? ''
          : option.id === question.answer
            ? ' answer-right'
            : option.id === selected
              ? ' answer-wrong'
              : '';
        return (
          <li key={option.id}>
            <button
              type="button"
              className={`answer${option.zh ? ' hz' : ''}${state}`}
              lang={option.zh ? lesson.markup : undefined}
              aria-pressed={selected === option.id}
              disabled={result !== null}
              onClick={() => {
                onSelect(option.id);
              }}
            >
              <kbd aria-hidden="true">{i + 1}</kbd>
              {exercise.type === 'tone' ? (
                <ToneLabel tone={option.label} system={system} t={t} />
              ) : (
                <span>{lesson.display(option.label)}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function MatchPairs({
  question,
  lesson,
  done,
  onDone,
  t,
}: {
  question: MatchQuestion;
  lesson: LessonText;
  done: boolean;
  onDone: (mistakes: number) => void;
  t: LearnMessages['lesson'];
}): JSX.Element {
  const [left, setLeft] = useState<string | null>(null);
  const [matched, setMatched] = useState<ReadonlySet<string>>(new Set());
  const [mistakes, setMistakes] = useState(0);
  const [wrong, setWrong] = useState<string | null>(null);

  const choose = (rightId: string): void => {
    if (!left) {
      return;
    }
    if (question.pairs[left] === rightId) {
      const next = new Set(matched).add(left);
      setMatched(next);
      setLeft(null);
      setWrong(null);
      if (next.size === question.left.length) {
        onDone(mistakes);
      }
    } else {
      setMistakes((count) => count + 1);
      setWrong(rightId);
    }
  };
  const matchedRight = new Set([...matched].map((id) => question.pairs[id]));

  return (
    <div className="match-grid">
      <ul className="answers" aria-label={t.matchWords}>
        {question.left.map((option) => (
          <li key={option.id}>
            <button
              type="button"
              className={`answer hz${matched.has(option.id) ? ' answer-right' : ''}`}
              lang={lesson.markup}
              aria-pressed={left === option.id}
              disabled={done || matched.has(option.id)}
              onClick={() => {
                setLeft(option.id);
                setWrong(null);
              }}
            >
              {lesson.display(option.label)}
            </button>
          </li>
        ))}
      </ul>
      <ul className="answers" aria-label={t.matchMeanings}>
        {question.right.map((option) => (
          <li key={option.id}>
            <button
              type="button"
              className={`answer${matchedRight.has(option.id) ? ' answer-right' : ''}${wrong === option.id ? ' answer-wrong' : ''}`}
              disabled={done || matchedRight.has(option.id) || left === null}
              onClick={() => {
                choose(option.id);
              }}
            >
              {option.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function OrderTiles({
  question,
  lesson,
  picked,
  onPick,
  locked,
  t,
}: {
  question: OrderQuestion;
  lesson: LessonText;
  picked: readonly string[];
  onPick: (picked: string[]) => void;
  locked: boolean;
  t: LearnMessages['lesson'];
}): JSX.Element {
  const label = (id: string): string =>
    lesson.display(question.tiles.find((tile) => tile.id === id)?.label ?? '');
  return (
    <div className="stack">
      <div className="order-line" aria-label={t.yourSentence} role="group">
        {picked.map((id) => (
          <button
            key={id}
            type="button"
            className="tile hz"
            lang={lesson.markup}
            disabled={locked}
            onClick={() => {
              onPick(picked.filter((other) => other !== id));
            }}
          >
            {label(id)}
          </button>
        ))}
      </div>
      <div className="order-bank" aria-label={t.tiles} role="group">
        {question.tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            className="tile hz"
            lang={lesson.markup}
            disabled={locked || picked.includes(tile.id)}
            onClick={() => {
              onPick([...picked, tile.id]);
            }}
          >
            {lesson.display(tile.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * One exercise: the question, the answers, Check, then what was right and
 * Continue. The outcome is reported once, at Check.
 */
export function ExerciseView({
  exercise,
  question,
  lesson,
  words,
  retry,
  onAnswer,
  onContinue,
  footer,
}: {
  exercise: Exercise;
  question: Question;
  lesson: LessonText;
  words: ReadonlyMap<string, WordRef>;
  /** Shown again after a miss. */
  retry: boolean;
  onAnswer: (outcome: Outcome) => void;
  onContinue: () => void;
  footer?: ReactNode;
}): JSX.Element {
  const t = useLearnMessages().lesson;
  const [selected, setSelected] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  /** A speaking exercise left for later. */
  const [skipped, setSkipped] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const inputId = useId();
  const word = 'word' in exercise ? (words.get(wordId(lesson.lang, exercise.word)) ?? null) : null;

  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  useEffect(() => {
    if (result) {
      continueRef.current?.focus();
    }
  }, [result]);

  const finish = (next: Result): void => {
    setResult(next);
    onAnswer(next.outcome);
  };

  const canCheck =
    result === null &&
    (question.kind === 'pick'
      ? selected !== null
      : question.kind === 'type'
        ? typed.trim() !== ''
        : question.kind === 'order'
          ? picked.length === question.tiles.length
          : false);

  const check = (): void => {
    if (!canCheck) {
      return;
    }
    if (question.kind === 'pick') {
      const right = selected === question.answer;
      const shown =
        exercise.type === 'tone'
          ? `${lesson.lang === 'zh-HK' ? '' : `${question.answer} · `}${t.toneNames[lesson.lang === 'zh-HK' ? 'jyutping' : 'pinyin'][question.answer] ?? question.answer}`
          : lesson.display(question.answer);
      finish({
        outcome: right ? 'right' : 'wrong',
        message: exercise.explain ? lesson.display(exercise.explain) : '',
        answer: right ? null : shown,
      });
    } else if (question.kind === 'type') {
      const verdict =
        question.system === 'jyutping'
          ? checkJyutping(typed, question.expected)
          : checkPinyin(typed, question.expected);
      const answer = shownReading(question.expected, lesson.lang);
      finish(
        verdict === 'right'
          ? { outcome: 'right', message: answer, answer: null }
          : verdict === 'toneless'
            ? { outcome: 'hinted', message: t.addTones, answer }
            : {
                outcome: 'wrong',
                message: verdict === 'tones' ? t.checkTones : '',
                answer,
              },
      );
    } else if (question.kind === 'order') {
      const labels = picked.map((id) => question.tiles.find((tile) => tile.id === id)?.label ?? '');
      const right = labels.join('') === question.answer.join('');
      finish({
        outcome: right ? 'right' : 'wrong',
        message: right ? lesson.display(question.answer.join('')) : '',
        answer: right ? null : lesson.display(question.answer.join('')),
      });
    }
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!keysFree(event)) {
      return;
    }
    if (event.key === 'Enter') {
      if (event.target instanceof Element && event.target.closest('button, a, summary')) {
        return;
      }
      if (result) {
        event.preventDefault();
        onContinue();
      } else if (canCheck) {
        event.preventDefault();
        check();
      }
      return;
    }
    if (!result && question.kind === 'pick' && /^[1-9]$/.test(event.key)) {
      const option = question.options[Number(event.key) - 1];
      if (option) {
        setSelected(option.id);
      }
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      onKey(event);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);

  const submitTyped = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (result) {
      onContinue();
    } else {
      check();
    }
  };

  return (
    <div className="stack exercise">
      {retry && <span className="chip lapsed">{t.retry}</span>}
      <h2 className="exercise-title" tabIndex={-1} ref={titleRef}>
        {promptTitle(exercise, word, t, lesson)}
      </h2>
      <Prompt exercise={exercise} lesson={lesson} word={word} t={t} selected={selected} />
      {(exercise.type === 'listen' || exercise.type === 'meaning') && (
        <PracticeVoices text={exercise.word} language={lesson.voice} reading={word?.word.pinyin} />
      )}
      {exercise.type === 'tone' && exercise.char && (
        <PracticeVoices text={exercise.char} language={lesson.voice} reading={exercise.syllable} />
      )}

      {question.kind === 'pick' && (
        <PickAnswers
          question={question}
          exercise={exercise}
          lesson={lesson}
          selected={selected}
          onSelect={setSelected}
          result={result}
          t={t}
        />
      )}
      {question.kind === 'match' && (
        <MatchPairs
          question={question}
          lesson={lesson}
          done={result !== null}
          t={t}
          onDone={(mistakes) => {
            finish({
              outcome: mistakes === 0 ? 'right' : mistakes <= 2 ? 'hinted' : 'wrong',
              message: '',
              answer: null,
            });
          }}
        />
      )}
      {question.kind === 'order' && (
        <OrderTiles
          question={question}
          lesson={lesson}
          picked={picked}
          onPick={setPicked}
          locked={result !== null}
          t={t}
        />
      )}
      {question.kind === 'speak' && (
        <SpeakAnswer
          question={question}
          done={result !== null}
          onDone={(said, message) => {
            setSkipped(!said);
            finish({ outcome: 'right', message, answer: null });
          }}
        />
      )}
      {question.kind === 'type' && (
        <form className="stack tight" onSubmit={submitTyped}>
          <label className="field-label" htmlFor={inputId}>
            {t.typeLabel}
          </label>
          <input
            id={inputId}
            className="input type-answer"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={typed}
            readOnly={result !== null}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
          <span className="muted small">{t.typeHint[question.system]}</span>
        </form>
      )}

      <div className="exercise-bar">
        {result ? (
          <div
            className={`feedback stack tight feedback-${result.outcome}`}
            role="status"
            aria-live="polite"
          >
            <strong>
              {question.kind === 'speak'
                ? skipped
                  ? t.speakSkipped
                  : t.spoken
                : result.outcome === 'right'
                  ? t.right
                  : result.outcome === 'hinted'
                    ? t.nearly
                    : t.answerWas}
              {result.outcome === 'wrong' && result.answer && (
                <>
                  {' '}
                  <span className="hz" lang={lesson.markup}>
                    {result.answer}
                  </span>
                </>
              )}
            </strong>
            {result.outcome === 'hinted' && result.answer && (
              <span className="pinyin">{result.answer}</span>
            )}
            {result.message && <span>{result.message}</span>}
            <button
              type="button"
              className="btn primary block"
              ref={continueRef}
              onClick={onContinue}
            >
              {t.continue}
            </button>
          </div>
        ) : (
          question.kind !== 'match' &&
          question.kind !== 'speak' && (
            <button
              type="button"
              className="btn primary block"
              disabled={!canCheck}
              onClick={check}
            >
              {t.check}
            </button>
          )
        )}
        {question.kind === 'order' && !result && picked.length > 0 && (
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => {
              setPicked([]);
            }}
          >
            {t.clear}
          </button>
        )}
        {footer}
      </div>
    </div>
  );
}
