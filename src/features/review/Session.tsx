import { PracticeVoices } from '../words/PracticeVoices';
import { useEffect, useMemo, useEffectEvent, useRef, useState, type JSX } from 'react';
import { clock } from '../../lib/clock';
import { useLocale } from '../../i18n/context';
import { useSettings } from '../../app/settings';
import { db, type CardRow, type SavedWordRow } from '../../data/db';
import { answerCard, suspendWord, undoAnswer, type Undo } from '../../data/review';
import { secondsSpent } from '../../data/stats';
import { GoalRing } from '../../design/charts';
import type { Dictionary } from '../../engines/dictionary/dictionary';
import { nextItem, queueCounts, type QueueItem } from '../../engines/srs/queue';
import {
  formatInterval,
  newCardRow,
  NEW,
  previewIntervals,
  RATINGS,
  type CardSpec,
  type Rating,
} from '../../engines/srs/srs';
import type { WordStatus } from '../words/saved';
import { useActivity } from '../activity/useActivity';
import { useVoice } from '../words/voiceContext';
import { useWords } from '../words/wordsContext';
import { cardInfo } from './cardInfo';
import { reviewQuiz } from './quiz';
import { CardView } from './CardView';
import { useReviewMessages } from './messages';
import { useWriteMessages } from '../write/messages';

/** What a session starts from: a snapshot of the cards, so answers show at once. */
export interface SessionStart {
  cards: CardRow[];
  fresh: CardSpec[];
  newLeft: number;
}

/** New words added when the learner asks for more at the end. */
export const MORE_NEW = 10;

type Attempt = { correct: string; right: boolean } | null;
interface Last {
  attempt: Attempt;
  record: Undo;
  item: QueueItem;
  wasNew: boolean;
  rating: Rating;
}

interface State {
  cards: CardRow[];
  fresh: CardSpec[];
  newLeft: number;
  current: QueueItem | null;
  revealed: boolean;
  attempt: Attempt;
  /** A writing card's rating suggested by its score. */
  suggested: Rating | null;
  shownAt: number;
  answered: number;
  quizCount: number;
  quizRight: number;
  xp: number;
  seconds: number;
  last: Last | null;
  notice: string;
}

function itemCard(item: QueueItem, now: number): CardRow {
  return item.kind === 'card' ? item.card : newCardRow(item.spec, now);
}

function itemKey(item: QueueItem | null): string {
  if (!item) {
    return 'done';
  }
  return item.kind === 'card'
    ? item.card.id
    : `${item.spec.word}|${item.spec.face}|${item.spec.lang}`;
}

function replace(cards: readonly CardRow[], card: CardRow): CardRow[] {
  const out = cards.filter((row) => row.id !== card.id);
  out.push(card);
  return out;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

export function Session({
  start,
  startedAt,
  dictionary,
  saved,
  statuses,
  xpToday,
  onExit,
}: {
  start: SessionStart;
  startedAt: number;
  dictionary: Dictionary | null;
  saved: ReadonlyMap<string, SavedWordRow> | undefined;
  statuses: ReadonlyMap<string, WordStatus>;
  xpToday: number;
  onExit: () => void;
}): JSX.Element {
  const t = useReviewMessages();
  const w = useWriteMessages();
  const locale = useLocale();
  const settings = useSettings();
  const voice = useVoice();
  const words = useWords();
  const playful = settings.experience === 'playful';
  const goal = playful ? settings.dailyGoal : 0;
  const activity = useActivity('review', '');
  const tally = useRef({ answers: 0, mistakes: 0 });
  const [state, setState] = useState<State>(() => ({
    cards: start.cards,
    fresh: start.fresh,
    newLeft: start.newLeft,
    current: nextItem({ ...start, now: startedAt }),
    revealed: false,
    attempt: null,
    suggested: null,
    shownAt: startedAt,
    answered: 0,
    quizCount: 0,
    quizRight: 0,
    xp: 0,
    seconds: 0,
    last: null,
    notice: '',
  }));
  const busy = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const current = state.current;
  const currentCard = current ? itemCard(current, state.shownAt) : null;
  const { info, quiz } = useMemo(() => {
    if (!current) return { info: null, quiz: null };
    const card = itemCard(current, state.shownAt);
    const details = cardInfo(
      card.word,
      card.lang,
      dictionary,
      saved?.get(card.word),
      settings.script,
    );
    return {
      info: details,
      quiz: reviewQuiz(
        details,
        card.face,
        dictionary,
        saved,
        settings.script,
        card.id + '-' + String(state.shownAt) + '-' + String(state.answered),
      ),
    };
  }, [current, state.shownAt, state.answered, dictionary, saved, settings.script]);
  const missed = state.attempt?.right === false;
  const choose = (answer: string | null): void => {
    if (!quiz || busy.current) return;
    const attempt = { correct: quiz.correct, right: answer === quiz.correct };
    setState((now) => (now.revealed ? now : { ...now, revealed: true, attempt }));
  };
  const voiceFor = currentCard?.lang === 'zh-HK' ? 'cantonese' : 'mandarin';
  const reviewReading = info?.romanisation || undefined;
  const canSpeak = voice.canSpeak(voiceFor, info?.spoken, reviewReading);
  const counts = queueCounts({ ...state, now: state.shownAt });
  const left = counts.learning + counts.due + counts.fresh;
  const intervals = currentCard ? previewIntervals(currentCard, state.shownAt) : null;
  const isAhead =
    currentCard !== null && currentCard.state !== NEW && currentCard.due > state.shownAt;
  const key = itemKey(current);

  const speak = (): void => {
    if (info) {
      voice.speak(info.spoken, voiceFor, 0.9, undefined, undefined, reviewReading);
    }
  };

  const reveal = (): void => {
    if (quiz) return;
    setState((now) => ({ ...now, revealed: true }));
  };

  const written = (rating: Rating): void => {
    setState((now) => ({ ...now, revealed: true, suggested: rating }));
  };

  const rate = async (rating: Rating): Promise<void> => {
    if (!current || !state.revealed || (missed && rating !== 1) || busy.current) {
      return;
    }
    busy.current = true;
    voice.stop();
    const now = clock.now();
    const wasNew = current.kind === 'new' || current.card.state === NEW;
    try {
      const record = await answerCard(db(), {
        item: current,
        rating,
        now,
        source: 'review',
        seconds: secondsSpent(state.shownAt, now),
        goal,
      });
      tally.current = {
        answers: tally.current.answers + 1,
        mistakes: tally.current.mistakes + (rating === 1 ? 1 : 0),
      };
      setState((previous) => {
        const cards = replace(previous.cards, record.after);
        const newLeft = previous.newLeft - (wasNew ? 1 : 0);
        return {
          ...previous,
          cards,
          newLeft,
          current: nextItem({ cards, fresh: previous.fresh, newLeft, now }),
          revealed: false,
          attempt: null,
          suggested: null,
          shownAt: now,
          answered: previous.answered + 1,
          quizCount: previous.quizCount + Number(!!previous.attempt),
          quizRight: previous.quizRight + Number(!!previous.attempt?.right),
          xp: previous.xp + record.xp,
          seconds: previous.seconds + record.seconds,
          last: { record, item: current, wasNew, rating, attempt: previous.attempt },
          notice: '',
        };
      });
    } finally {
      busy.current = false;
    }
  };

  const undo = async (): Promise<void> => {
    const last = state.last;
    if (!last || busy.current) {
      return;
    }
    busy.current = true;
    const now = clock.now();
    try {
      await undoAnswer(db(), last.record, goal, now);
      tally.current.answers -= 1;
      if (last.rating === 1) tally.current.mistakes -= 1;
      setState((previous) => {
        const without = previous.cards.filter((card) => card.id !== last.record.after.id);
        return {
          ...previous,
          cards: last.record.before ? [...without, last.record.before] : without,
          newLeft: previous.newLeft + (last.wasNew ? 1 : 0),
          current: last.item,
          attempt: last.attempt,
          revealed: true,
          suggested: null,
          shownAt: now,
          answered: Math.max(0, previous.answered - 1),
          quizCount: previous.quizCount - Number(!!last.attempt),
          quizRight: previous.quizRight - Number(!!last.attempt?.right),
          xp: Math.max(0, previous.xp - last.record.xp),
          seconds: Math.max(0, previous.seconds - last.record.seconds),
          last: null,
          notice: '',
        };
      });
    } finally {
      busy.current = false;
    }
  };

  const stopWord = async (): Promise<void> => {
    if (!currentCard || busy.current) {
      return;
    }
    busy.current = true;
    const now = clock.now();
    const { word, lang } = currentCard;
    try {
      await suspendWord(db(), word, lang, now);
      setState((previous) => {
        const cards = previous.cards.map((card) =>
          card.word === word && card.lang === lang ? { ...card, suspended: true } : card,
        );
        const fresh = previous.fresh.filter((spec) => !(spec.word === word && spec.lang === lang));
        return {
          ...previous,
          cards,
          fresh,
          current: nextItem({ cards, fresh, newLeft: previous.newLeft, now }),
          revealed: false,
          attempt: null,
          suggested: null,
          shownAt: now,
          last: null,
          notice: t.session.stopped,
        };
      });
    } finally {
      busy.current = false;
    }
  };

  const more = (): void => {
    const now = clock.now();
    setState((previous) => {
      const newLeft = previous.newLeft + MORE_NEW;
      return {
        ...previous,
        newLeft,
        current: nextItem({ cards: previous.cards, fresh: previous.fresh, newLeft, now }),
        revealed: false,
        attempt: null,
        suggested: null,
        shownAt: now,
      };
    });
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isTyping(event.target) ||
      document.querySelector('[aria-modal="true"]')
    ) {
      return;
    }
    const onControl =
      event.target instanceof Element && event.target.closest('button, a, summary') !== null;
    if (event.key === ' ' || event.key === 'Enter') {
      if (onControl || !current) {
        return;
      }
      event.preventDefault();
      if (state.revealed) {
        void rate(missed ? 1 : (state.suggested ?? 3));
      } else {
        reveal();
      }
    } else if (/^[1-4]$/.test(event.key) && quiz && !state.revealed) {
      event.preventDefault();
      const option = quiz.options[Number(event.key) - 1];
      if (option) choose(option);
    } else if (/^[1-4]$/.test(event.key) && state.revealed) {
      event.preventDefault();
      void rate(Number(event.key) as Rating);
    } else if (event.key === 'z' || event.key === 'Z') {
      event.preventDefault();
      void undo();
    } else if (
      (event.key === 'r' || event.key === 'R') &&
      current &&
      (state.revealed || currentCard?.face !== 'recall')
    ) {
      event.preventDefault();
      speak();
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

  // A new card or its answer takes the focus, so keys and screen readers follow along.
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [key, state.revealed]);

  const speakOnShow = useEffectEvent(() => {
    if (currentCard?.face === 'listen' && !state.revealed) {
      speak();
    }
  });
  useEffect(() => {
    speakOnShow();
  }, [key]);

  useEffect(
    () => () => {
      voice.stop();
    },
    [voice],
  );

  // The queue ran out: the session counts as finished in the activity log.
  const sessionDone = !current;
  useEffect(() => {
    if (sessionDone && tally.current.answers > 0) {
      activity.finish(tally.current);
    }
  }, [sessionDone, activity]);

  if (!current || !currentCard || !info || !intervals) {
    const minutes = Math.max(state.answered > 0 ? 1 : 0, Math.round(state.seconds / 60));
    return (
      <section className="panel review-done stack" aria-label={t.session.doneTitle}>
        <h2 className="section-title">{t.session.doneTitle}</h2>
        <p>{t.session.doneDetail(state.answered, minutes)}</p>
        {state.quizCount > 0 && (
          <strong>
            {t.session.correct} · {state.quizRight} / {state.quizCount}
          </strong>
        )}
        {playful && (
          <div className="row">
            <span className="chip accent">{t.session.xpEarned(state.xp)}</span>
            {settings.dailyGoal > 0 && (
              <GoalRing
                value={xpToday}
                goal={settings.dailyGoal}
                label={t.progress.goalRing(xpToday, settings.dailyGoal)}
              />
            )}
          </div>
        )}
        {state.notice !== '' && <p className="muted">{state.notice}</p>}
        <div className="row wrap">
          {counts.waiting > 0 && (
            <button type="button" className="btn" onClick={more}>
              {t.moreNew(Math.min(MORE_NEW, counts.waiting))}
            </button>
          )}
          <button type="button" className="btn primary" onClick={onExit}>
            {t.session.back}
          </button>
          {state.last && (
            <button type="button" className="btn ghost" onClick={() => void undo()}>
              {t.session.undo}
            </button>
          )}
        </div>
      </section>
    );
  }

  const total = state.answered + left;
  return (
    <section className="review-session stack" aria-label={t.session.label}>
      <div className="review-top">
        <div className="meter learning" aria-hidden="true">
          <span style={{ width: `${String(total === 0 ? 0 : (state.answered / total) * 100)}%` }} />
        </div>
        <div className="row tight review-top-row">
          <span className="mono-label">{t.session.progress(state.answered, left)}</span>
          {playful && <span className="chip accent">{t.session.xpEarned(state.xp)}</span>}
          <span className="spacer" />
          {state.last && (
            <button type="button" className="btn ghost small-btn" onClick={() => void undo()}>
              {t.session.undo}
            </button>
          )}
          <button type="button" className="btn ghost small-btn" onClick={onExit}>
            {t.session.finish}
          </button>
        </div>
      </div>

      <div className="panel review-card" ref={cardRef} tabIndex={-1} aria-live="polite">
        {state.attempt && (
          <div role="status" className={'review-result ' + (missed ? 'missed' : 'right')}>
            {missed ? t.session.retry(state.attempt.correct) : t.session.correct}
          </div>
        )}
        <CardView
          info={info}
          face={currentCard.face}
          revealed={state.revealed}
          isNew={currentCard.state === NEW}
          canSpeak={canSpeak}
          onSpeak={speak}
          dictionary={dictionary}
          statuses={statuses}
          onBeforeOpen={voice.stop}
          onWritten={written}
        />
        {state.revealed && (
          <PracticeVoices text={info.spoken} language={voiceFor} reading={reviewReading} />
        )}
        {state.revealed && (
          <div className="row tight wrap review-card-actions">
            <button
              type="button"
              className="btn ghost small-btn"
              onClick={() => {
                voice.stop();
                words.open({ word: currentCard.word, source: 'review' });
              }}
            >
              {t.session.details}
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => void stopWord()}>
              {t.session.stop}
            </button>
          </div>
        )}
        {isAhead && <p className="muted small">{t.session.aheadNote}</p>}
      </div>
      {state.notice !== '' && (
        <p className="muted small" role="status">
          {state.notice}
        </p>
      )}

      <div className="review-answer-bar">
        {!state.revealed && quiz ? (
          <div className="stack tight">
            <span className="mono-label">{t.session.quiz}</span>
            <div className="review-options" role="group" aria-label={t.session.quiz}>
              {quiz.options.map((option, i) => (
                <button
                  type="button"
                  key={option}
                  className="btn"
                  onClick={() => {
                    choose(option);
                  }}
                >
                  <kbd aria-hidden="true">{i + 1}</kbd>
                  <span
                    lang={quiz.chinese ? info.lang : 'en'}
                    className={quiz.chinese ? 'hz' : undefined}
                  >
                    {option}
                  </span>
                </button>
              ))}
            </div>
            <button
              className="btn ghost"
              type="button"
              onClick={() => {
                choose(null);
              }}
            >
              {t.session.unsure}
            </button>
          </div>
        ) : !state.revealed ? (
          <button type="button" className="btn primary big block" onClick={reveal}>
            {t.session.show}
          </button>
        ) : (
          <div className="rating-row" role="group" aria-label={t.session.label}>
            {state.suggested !== null && (
              <p className="small rating-suggestion" role="status">
                {w.suggests(t.session.ratings[state.suggested])}
              </p>
            )}
            {RATINGS.filter((rating) => !missed || rating === 1).map((rating) => {
              const interval = formatInterval(intervals[rating], locale);
              return (
                <button
                  key={rating}
                  type="button"
                  className={`btn rating r${String(rating)}${state.suggested === rating ? ' suggested' : ''}`}
                  aria-label={t.session.rateWith(t.session.ratings[rating], interval)}
                  onClick={() => void rate(rating)}
                >
                  <span className="rating-name">{t.session.ratings[rating]}</span>
                  <span className="rating-when">{interval}</span>
                  <kbd aria-hidden="true">{rating}</kbd>
                </button>
              );
            })}
          </div>
        )}
        <p className="muted small review-keys">
          {missed
            ? ''
            : state.revealed
              ? t.session.ratingKeys
              : quiz
                ? t.session.quizKeys
                : t.session.keys}
        </p>
      </div>
    </section>
  );
}
