import type { Settings } from '../app/settings';
import { toAnkiTsv, type FlashcardWord } from '../data/flashcards';
import type { CardRow, LearnDatabase } from '../data/db';
import { START_KEY } from '../data/lessons';
import { deleteNote, saveNote } from '../data/notes';
import { addToReview } from '../data/review';
import type { Dictionary } from '../engines/dictionary/dictionary';
import { search } from '../engines/dictionary/search';
import { segment } from '../engines/dictionary/segment';
import type { WordEntry } from '../engines/dictionary/types';
import {
  findLesson,
  lessonPlaces,
  nextLesson,
  unitsFor,
  type LearnTrack,
  type LessonPlace,
} from '../engines/lesson/course';
import { markedWord } from '../engines/romanise/pinyin';
import { cardId, isKnownCard, NEW, type CardLang } from '../engines/srs/cards';
import { COURSE } from '../features/learn/courseData';
import { summarise } from '../features/progress/summary';
import { hskWords } from '../features/review/decks';
import { findScenario, scenariosFor } from '../features/talk/scenarios';
import { checkDiagram, type Diagram } from './diagram';
import { guideFor } from './guide';
import { buildPractice, type PracticeKind, type PracticeSet } from './practice';
import { PAGES, toolSpec, type PageName, type ToolName } from './toolspec';
import { loadPlan } from '../features/plan/planLoad';
import { YEAR_WEEKS } from '../engines/plan/yearPlan';

/**
 * What each tool does. The handlers take everything they need from a small
 * context, so the same code runs in the app (on the browser's database) and
 * in the MCP server (on a backup file loaded into an in-memory database).
 */

export interface ToolContext {
  database: LearnDatabase;
  dictionary: () => Promise<Dictionary>;
  settings: () => Pick<Settings, 'track' | 'script'>;
  now: () => number;
  /** Moves the app to a page; absent outside the browser. */
  navigate?: (path: string) => void;
  /** The page the learner is on, to come back to with Undo. */
  currentPath?: () => string;
  source: 'assistant' | 'mcp';
}

/** Something a tool did that the learner should see, with a way to undo it when there is one. */
export type ToolAction =
  | { kind: 'navigated'; path: string }
  | { kind: 'added'; words: string[] }
  | { kind: 'note'; noteId: string; title: string }
  | { kind: 'practice'; practice: PracticeSet }
  | { kind: 'playground'; title: string; html: string };

export interface ToolOutcome {
  ok: boolean;
  /**
   * One or two plain sentences saying what happened, ready to pass on to the
   * learner. Small models relay it well; the app shows it when a model's own
   * reply comes back empty.
   */
  summary: string;
  /** What the model reads back, as JSON (the summary first). */
  result: unknown;
  /** Storage may have partially succeeded. Never automatically retry this write. */
  writeFailed?: boolean;
  /** Arguments were rejected before any handler ran. A corrected call is safe. */
  invalidArguments?: boolean;
  /** A read-only handler failed temporarily and may safely be attempted again. */
  retryableRead?: boolean;
  /** Only a completed dictionary search with no matches, never a validation or storage error. */
  lookupMiss?: boolean;
  action?: ToolAction;
  undo?: () => Promise<void>;
}

const MAX_TOKENS = 60;
const MAX_MEANING = 110;
const HAN_TEXT = /\p{Script=Han}/u;

function learnTrackOf(track: string): LearnTrack {
  return track === 'cantonese' || track === 'both' ? track : 'mandarin';
}

function langOf(track: string): CardLang {
  return track === 'cantonese' ? 'zh-HK' : 'zh-Hans';
}

/**
 * The first senses that fit in MAX_MEANING characters, so a word whose everyday
 * sense is not its first one (想 "to think … to want (to)") still shows it.
 */
function meaning(entry: WordEntry): string {
  const [first = '', ...rest] = entry.definitions;
  if (first.length > MAX_MEANING) {
    return `${first.slice(0, MAX_MEANING - 1)}…`;
  }
  let out = first;
  for (const sense of rest) {
    if (out.length + 3 + sense.length > MAX_MEANING) {
      break;
    }
    out = `${out} / ${sense}`;
  }
  return out;
}

function reading(entry: WordEntry): string {
  return markedWord(entry.pinyin);
}

async function cardsOf(database: LearnDatabase): Promise<CardRow[]> {
  return database.cards.toArray();
}

function knownWords(cards: readonly CardRow[]): Set<string> {
  return new Set(cards.filter(isKnownCard).map((card) => card.word));
}

function reviewedWords(cards: readonly CardRow[]): Set<string> {
  return new Set(cards.filter((card) => !card.suspended).map((card) => card.word));
}

export function unconfirmedWrite(name: string): ToolOutcome {
  const message =
    name === 'make_note'
      ? 'I couldn’t confirm that the note was saved. Check Notes before trying again.'
      : 'I couldn’t confirm that the words were saved. Check Review before trying again.';
  return { ...fail(message), writeFailed: true };
}

function fail(message: string, extra: Record<string, unknown> = {}): ToolOutcome {
  return { ok: false, summary: message, result: { error: message, ...extra } };
}

const RETRYABLE_READS = new Set([
  'lookup_word',
  'explain_text',
  'check_sentence',
  'progress_summary',
  'next_step',
]);

function temporaryReadFailure(name: string, error: unknown): boolean {
  return (
    RETRYABLE_READS.has(name) &&
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      error.name === 'NetworkError' ||
      /temporarily (?:busy|unavailable)|timed out/i.test(error.message))
  );
}

/** A successful outcome; the summary goes first in what the model reads. */
function done(
  summary: string,
  result: Record<string, unknown>,
  extra: Pick<ToolOutcome, 'action' | 'undo'> = {},
): ToolOutcome {
  return { ok: true, summary, result: { summary, ...result }, ...extra };
}

/** "我 wǒ = I; 想 xiǎng = to think (about) / … / to desire; to want (to)" */
function glossLine(words: readonly Record<string, unknown>[], cantonese = false): string {
  return words
    .map((word) => {
      const written = cantonese ? (word['traditional'] ?? word['word']) : word['word'];
      const pronunciation = cantonese
        ? (word['jyutping'] ?? '(Jyutping unavailable)')
        : word['pinyin'];
      return `${String(written)} ${String(pronunciation)} = ${String(word['meaning'])}`;
    })
    .join('; ');
}

/**
 * A lesson from its id, or from text that names one: small models sometimes
 * copy the state card's “The sounds of pinyin (id f2-l1)” or just the title.
 */
function lessonFromText(text: string): LessonPlace | null {
  const exact = findLesson(COURSE, text.trim());
  if (exact) {
    return exact;
  }
  const places = lessonPlaces(COURSE.units);
  const lower = text.toLowerCase();
  const byId = places.filter((place) =>
    new RegExp(`(?<![\\w-])${place.lesson.id}(?![\\w-])`).test(lower),
  );
  if (byId.length === 1) {
    return byId[0] ?? null;
  }
  const title = lower.replace(/\(.*?\)/g, '').trim();
  const byTitle = places.filter((place) => place.lesson.title.toLowerCase() === title);
  return byTitle.length === 1 ? (byTitle[0] ?? null) : null;
}

function go(ctx: ToolContext, path: string): ToolOutcome['undo'] {
  if (!ctx.navigate) {
    return undefined;
  }
  const back = ctx.currentPath?.() ?? null;
  ctx.navigate(path);
  return back === null
    ? undefined
    : () => {
        ctx.navigate?.(back);
        return Promise.resolve();
      };
}

/** The words of a text with readings, meanings and levels. */
function wordsOf(
  text: string,
  dictionary: Dictionary,
  known: ReadonlySet<string>,
): { words: Record<string, unknown>[]; unknownCharacters: string[] } {
  const words: Record<string, unknown>[] = [];
  const unknownCharacters: string[] = [];
  for (const token of segment(text, dictionary)) {
    if (!token.han) {
      continue;
    }
    if (!token.entry) {
      unknownCharacters.push(token.text);
      continue;
    }
    if (words.length < MAX_TOKENS) {
      words.push({
        word: token.text,
        pinyin: reading(token.entry),
        ...(token.entry.jyutping ? { jyutping: token.entry.jyutping } : {}),
        meaning: meaning(token.entry),
        hsk: token.entry.hsk || null,
        known: known.has(token.entry.simplified) || known.has(token.text),
      });
    }
  }
  return { words, unknownCharacters };
}

/** The lesson to do next on the learner's track, as Learn shows it. */
async function nextPlace(ctx: ToolContext): Promise<ReturnType<typeof nextLesson>> {
  const [progress, start] = await Promise.all([
    ctx.database.progress.toArray(),
    ctx.database.meta.get(START_KEY),
  ]);
  const finished = new Set(
    progress
      .filter((row) => row.kind === 'lesson' && row.status === 'done')
      .map((row) => row.id.replace(/^lesson:/, '')),
  );
  const units = unitsFor(COURSE, learnTrackOf(ctx.settings().track));
  return nextLesson(units, finished, typeof start?.value === 'string' ? start.value : null);
}

type Handler = (args: never, ctx: ToolContext) => Promise<ToolOutcome>;

const handlers: Record<ToolName, Handler> = {
  navigate: ({ page, word }: { page: PageName; word?: string | undefined }, ctx) => {
    let path: string = PAGES[page];
    if (page === 'dictionary' && word) {
      path = `/dictionary/${encodeURIComponent(word)}`;
    } else if (page === 'write') {
      const char = Array.from(word ?? '')[0];
      if (!char) {
        return Promise.resolve(fail('write needs a character, e.g. {"page":"write","word":"好"}'));
      }
      path = `/write/${encodeURIComponent(char)}`;
    }
    const undo = go(ctx, path);
    return Promise.resolve(
      done(
        `Opened the ${page} page${word ? ` for ${word}` : ''}.`,
        { opened: path },
        { action: { kind: 'navigated', path }, ...(undo ? { undo } : {}) },
      ),
    );
  },

  lookup_word: async ({ word }: { word: string }, ctx) => {
    const dictionary = await ctx.dictionary();
    const cards = await cardsOf(ctx.database);
    const cantonese = ctx.settings().track === 'cantonese';
    if (!HAN_TEXT.test(word)) {
      // English or pinyin ("good morning", "nihao"): find the Chinese words for it.
      const found = search(dictionary, word, 5).map(({ entry }) => ({
        word: entry.simplified,
        traditional: entry.traditional,
        pinyin: reading(entry),
        ...(entry.jyutping ? { jyutping: entry.jyutping } : {}),
        meaning: meaning(entry),
        hsk: entry.hsk,
      }));
      return found.length > 0
        ? done(`Chinese words for “${word}”: ${glossLine(found, cantonese)}.`, {
            query: word,
            words: found,
          })
        : { ...fail(`Nothing in the dictionary matches “${word}”.`), lookupMiss: true };
    }
    const entries = dictionary.lookup(word).slice(0, 3);
    if (entries.length === 0) {
      const { words, unknownCharacters } = wordsOf(word, dictionary, knownWords(cards));
      return words.length > 0
        ? done(
            `${word} is not a word in the dictionary, so it has no meaning of its own: tell the learner that. Its characters: ${glossLine(words, cantonese)}.`,
            { word, notAWord: word, words },
          )
        : { ...fail(`${word} is not in the dictionary.`, { unknownCharacters }), lookupMiss: true };
    }
    const first = entries[0] as WordEntry;
    const inReview = reviewedWords(cards);
    const known = knownWords(cards).has(first.simplified);
    const level = first.hsk && first.hsk <= 6 ? ` (HSK ${String(first.hsk)})` : '';
    const written = cantonese ? first.traditional : first.simplified;
    const pronunciation = cantonese ? first.jyutping || '(Jyutping unavailable)' : reading(first);
    return done(
      `${written} ${pronunciation}: ${first.definitions.slice(0, 2).join('; ')}${level}.${known ? ' The learner knows it.' : ''}`,
      {
        word,
        simplified: first.simplified,
        traditional: first.traditional,
        readings: entries.map((entry) => ({
          pinyin: reading(entry),
          ...(entry.jyutping ? { jyutping: entry.jyutping } : {}),
          meanings: entry.definitions.slice(0, 4),
        })),
        hsk: first.hsk || null,
        known,
        inReview: inReview.has(first.simplified) || inReview.has(first.traditional),
        characters:
          Array.from(first.simplified).length > 1
            ? Array.from(first.simplified).map((char) => {
                const entry = dictionary.first(char);
                return {
                  char,
                  pinyin: entry ? reading(entry) : '',
                  ...(entry?.jyutping ? { jyutping: entry.jyutping } : {}),
                  meaning: entry ? meaning(entry) : '',
                };
              })
            : undefined,
      },
    );
  },

  explain_text: async ({ text }: { text: string }, ctx) => {
    const dictionary = await ctx.dictionary();
    const { words, unknownCharacters } = wordsOf(
      text,
      dictionary,
      knownWords(await cardsOf(ctx.database)),
    );
    if (words.length === 0) {
      return fail('No Chinese words found in that text.');
    }
    return done(`${text}: ${glossLine(words, ctx.settings().track === 'cantonese')}.`, {
      text,
      words,
      ...(unknownCharacters.length ? { unknownCharacters } : {}),
    });
  },

  check_sentence: async ({ sentence }: { sentence: string }, ctx) => {
    const dictionary = await ctx.dictionary();
    const { words, unknownCharacters } = wordsOf(
      sentence,
      dictionary,
      knownWords(await cardsOf(ctx.database)),
    );
    const levels = words
      .map((word) => word['hsk'])
      .filter((hsk): hsk is number => typeof hsk === 'number');
    const problems = unknownCharacters.length
      ? ` These are not words: ${unknownCharacters.join(', ')}.`
      : ' Every word is a real word.';
    return done(`Words: ${glossLine(words, ctx.settings().track === 'cantonese')}.${problems}`, {
      sentence,
      words,
      notWords: unknownCharacters,
      hardestHsk: levels.length ? Math.max(...levels) : null,
      next: 'Now judge the grammar and word order, and suggest one better version if needed.',
    });
  },

  add_to_review: async ({ words }: { words: string[] }, ctx) => {
    const dictionary = await ctx.dictionary();
    const lang = langOf(ctx.settings().track);
    const now = ctx.now();
    const accepted: string[] = [];
    const unknown: string[] = [];
    for (const raw of words) {
      const entry = dictionary.first(raw);
      if (!entry) {
        unknown.push(raw);
        continue;
      }
      const form = lang === 'zh-HK' ? entry.traditional : entry.simplified;
      if (!accepted.includes(form)) {
        accepted.push(form);
      }
    }
    if (accepted.length === 0) {
      return fail(`None of those are dictionary words: ${unknown.join(', ')}.`, { unknown });
    }
    const ids = accepted.map((form) => cardId(form, 'recognise', lang));
    const before = new Set(
      (await ctx.database.cards.bulkGet(ids)).filter(Boolean).map((card) => card?.id),
    );
    await addToReview(
      ctx.database,
      accepted.map((form) => ({ word: form, lang, decks: ['saved'] })),
      now,
    );
    const created = ids.filter((id) => !before.has(id));
    const added = accepted.filter((_, i) => !before.has(ids[i]));
    const already = accepted.filter((form) => !added.includes(form));
    const parts = [
      added.length ? `Added ${added.join(', ')} to review.` : '',
      already.length
        ? `${already.join(', ')} ${already.length > 1 ? 'were' : 'was'} already in review.`
        : '',
      unknown.length
        ? `${unknown.join(', ')} ${unknown.length > 1 ? 'are' : 'is'} not in the dictionary.`
        : '',
    ];
    return done(
      parts.filter(Boolean).join(' '),
      {
        added,
        alreadyInReview: already,
        ...(unknown.length ? { notInDictionary: unknown } : {}),
        next: 'Confirm the review result to the learner. Continue only if they requested another action.',
      },
      {
        action: { kind: 'added', words: added },
        ...(created.length
          ? {
              undo: async () => {
                await ctx.database.cards.bulkDelete(created);
              },
            }
          : {}),
      },
    );
  },

  progress_summary: async (_args: Record<string, never>, ctx) => {
    const now = ctx.now();
    const [cards, stats, progress, dictionary] = await Promise.all([
      cardsOf(ctx.database),
      ctx.database.stats.toArray(),
      ctx.database.progress.toArray(),
      ctx.dictionary(),
    ]);
    const totals = summarise(cards, stats, now);
    const lessons = lessonPlaces(unitsFor(COURSE, learnTrackOf(ctx.settings().track)));
    const finished = new Set(
      progress.filter((row) => row.kind === 'lesson' && row.status === 'done').map((row) => row.id),
    );
    const lessonsDone = lessons.filter((place) => finished.has(`lesson:${place.lesson.id}`)).length;
    const hsk1 = hskWords(dictionary, 1);
    const hsk1Known = hsk1.filter((w) => totals.known['zh-Hans'].has(w)).length;
    const due = totals.forecast[0] ?? 0;
    return done(
      `The learner knows ${String(totals.wordsKnown)} words (${String(hsk1Known)} of the ${String(hsk1.length)} HSK 1 words), has studied on ${String(totals.studyDays)} days for ${String(totals.minutes)} minutes, finished ${String(lessonsDone)} of ${String(lessons.length)} lessons, and has ${String(due)} reviews due today.`,
      {
        wordsKnown: totals.wordsKnown,
        charactersKnown: totals.charsKnown,
        studyDays: totals.studyDays,
        minutesStudied: totals.minutes,
        streakDays: totals.streak.current,
        reviewsDueToday: due,
        lessonsDone,
        lessonsInCourse: lessons.length,
        hsk1WordsKnown: hsk1Known,
        hsk1Words: hsk1.length,
      },
    );
  },

  next_step: async (_args: Record<string, never>, ctx) => {
    const now = ctx.now();
    const [cards, next, plan] = await Promise.all([
      cardsOf(ctx.database),
      nextPlace(ctx),
      loadPlan(ctx.database, now),
    ]);
    const due = cards.filter(
      (card) => !card.suspended && card.state !== NEW && card.due <= now,
    ).length;
    const lesson = next
      ? {
          id: next.lesson.id,
          title: next.lesson.title,
          unit: `${next.unit.label} ${next.unit.title}`,
          why: next.lesson.why,
        }
      : null;
    const reviews = due > 0 ? `${String(due)} reviews are due.` : 'No reviews are due.';
    const summary = lesson
      ? due >= 10
        ? `${reviews} Do them first, then the next lesson: “${lesson.title}”.`
        : `${reviews} The next lesson is “${lesson.title}” (${lesson.unit}).`
      : `${reviews} Every lesson is done: read, review or practise talking.`;
    const { state } = plan;
    const pace =
      state.daysAhead >= 1
        ? `${String(state.daysAhead)} days ahead`
        : state.daysAhead <= -1
          ? `${String(-state.daysAhead)} days behind`
          : 'on track';
    const year =
      ctx.settings().track === 'cantonese'
        ? ''
        : state.week > YEAR_WEEKS
          ? ' The year plan is done; every lesson stays open.'
          : ` Year plan: week ${String(state.week)} of 52, ${pace}.`;
    return done(`${summary}${year}`, {
      reviewsDue: due,
      nextLesson: lesson,
      yearPlan: {
        week: state.week,
        part: state.phase.id,
        daysAhead: state.daysAhead,
        lessonsDone: state.done,
        lessonsPlanned: state.total,
        lessonsPerDay: Math.round(state.target.lessons * 10) / 10,
        newWordsPerDay: Math.round(state.target.words),
        page: 'plan',
      },
    });
  },

  open_lesson: async ({ id }: { id?: string | undefined }, ctx) => {
    // Small models often write "next" (or similar) for "the next lesson".
    const wantsNext = !id || /^(the )?(next|current|upcoming)( lesson)?$/i.test(id.trim());
    const place = wantsNext ? await nextPlace(ctx) : lessonFromText(id);
    if (!place) {
      return id && !wantsNext
        ? fail(`There is no lesson “${id}”. Call open_lesson without an id for the next lesson.`)
        : fail('Every lesson is done.');
    }
    const path = `/learn/${place.lesson.id}`;
    const undo = go(ctx, path);
    return done(
      `Opened the lesson “${place.lesson.title}” (${place.unit.label} ${place.unit.title}).`,
      { opened: place.lesson.id },
      { action: { kind: 'navigated', path }, ...(undo ? { undo } : {}) },
    );
  },

  quiz_me: async ({ count }: { count?: number | undefined }, ctx) => {
    const dictionary = await ctx.dictionary();
    const cards = (await cardsOf(ctx.database)).filter(
      (card) => !card.suspended && card.state !== NEW,
    );
    // Weakest first: words forgotten most, then those due soonest.
    cards.sort((a, b) => b.lapses - a.lapses || a.due - b.due);
    const items: { word: string; pinyin: string; meaning: string }[] = [];
    const seen = new Set<string>();
    for (const card of cards) {
      if (items.length >= (count ?? 5)) {
        break;
      }
      const entry = dictionary.first(card.word);
      if (!entry || seen.has(entry.simplified)) {
        continue;
      }
      seen.add(entry.simplified);
      items.push({ word: card.word, pinyin: reading(entry), meaning: meaning(entry) });
    }
    const first = items[0];
    if (!first) {
      return fail('The learner has not studied any words yet. Suggest the first lesson.');
    }
    const question = `What does ${first.word} mean?`;
    return done(
      `Ask the learner only this: “${question}” Keep the answer secret until they reply.`,
      {
        ask: question,
        secretAnswer: `${first.word} ${first.pinyin} = ${first.meaning}`,
        // Words for later questions, without their answers, so none is given away.
        nextWords: items.slice(1).map((item) => item.word),
      },
    );
  },

  start_talk: ({ id }: { id?: string | undefined }, ctx) => {
    const list = scenariosFor(ctx.settings().track).map((scenario) => ({
      id: scenario.id,
      title: scenario.title.en,
      goal: scenario.goal,
    }));
    if (!id) {
      const undo = go(ctx, '/talk');
      return Promise.resolve(
        done(
          `Opened the conversations: ${list.map((item) => item.title).join(', ')}.`,
          { conversations: list },
          { action: { kind: 'navigated', path: '/talk' }, ...(undo ? { undo } : {}) },
        ),
      );
    }
    const scenario = findScenario(id);
    if (!scenario) {
      // Often a lesson id from the state card: show the conversations instead.
      const undo = go(ctx, '/talk');
      return Promise.resolve(
        done(
          `There is no conversation “${id}”, so I opened the list of conversations: ${list.map((item) => item.title).join(', ')}.`,
          { conversations: list },
          { action: { kind: 'navigated', path: '/talk' }, ...(undo ? { undo } : {}) },
        ),
      );
    }
    const path = `/talk/${scenario.id}`;
    const undo = go(ctx, path);
    return Promise.resolve(
      done(
        `Opened the conversation “${scenario.title.en}”: ${scenario.goal}.`,
        { opened: scenario.id },
        { action: { kind: 'navigated', path }, ...(undo ? { undo } : {}) },
      ),
    );
  },

  make_note: async (
    { title, body, diagrams }: { title: string; body: string; diagrams?: unknown[] | undefined },
    ctx,
  ) => {
    const kept: Diagram[] = [];
    const problems: string[] = [];
    for (const [index, value] of (diagrams ?? []).entries()) {
      const checked = checkDiagram(value);
      if (checked.ok) {
        kept.push(checked.diagram);
      } else {
        problems.push(`diagram ${String(index + 1)}: ${checked.problem}`);
      }
    }
    const note = await saveNote(
      ctx.database,
      { title, body, diagrams: kept, source: ctx.source },
      ctx.now(),
    );
    const pictures = kept.length
      ? ` with ${String(kept.length)} diagram${kept.length > 1 ? 's' : ''}`
      : '';
    return done(
      `Saved the note “${note.title}”${pictures}. It is in Notes.${problems.length ? ` Left out: ${problems.join('; ')}.` : ''}`,
      { saved: note.id, diagrams: kept.length, ...(problems.length ? { leftOut: problems } : {}) },
      {
        action: { kind: 'note', noteId: note.id, title: note.title },
        undo: () => deleteNote(ctx.database, note.id),
      },
    );
  },

  app_guide: ({ topic }: { topic?: string | undefined }) => {
    const entries = guideFor(topic);
    const pages = entries.map((entry) => ({ page: entry.page, what: entry.what, how: entry.how }));
    const first = entries[0];
    const summary =
      topic && first && entries.length < 5
        ? `For “${topic}”: the ${first.page} page. ${first.what} ${first.how}`
        : `The app has ${String(entries.length)} pages: ${entries.map((entry) => entry.page).join(', ')}.`;
    return Promise.resolve(
      done(summary, { pages, open: 'Call navigate with the page name to take the learner there.' }),
    );
  },

  make_practice: async (
    args: {
      kind: PracticeKind;
      words?: string[] | undefined;
      sentence?: string | undefined;
      translation?: string | undefined;
      title?: string | undefined;
    },
    ctx,
  ) => {
    const dictionary = await ctx.dictionary();
    const cards = (await cardsOf(ctx.database)).filter(
      (card) => !card.suspended && card.state !== NEW,
    );
    cards.sort((a, b) => b.lapses - a.lapses || a.due - b.due);
    const hsk1 = hskWords(dictionary, 1);
    const fallback = [...new Set([...cards.map((card) => card.word), ...hsk1])].slice(0, 6);
    const built = buildPractice(args, dictionary, fallback, hsk1);
    if (!built.ok) {
      return fail(built.problem);
    }
    const { practice, leftOut } = built;
    const count = practice.kind === 'order' ? practice.tokens.length : practice.items.length;
    const unit = practice.kind === 'order' ? 'words' : 'questions';
    return done(
      `Showed the learner the exercise “${practice.title}” (${String(count)} ${unit}). Tell them to try it below; the app checks the answers.${leftOut.length ? ` Left out (not words): ${leftOut.join(', ')}.` : ''}`,
      { shown: practice.kind, ...(leftOut.length ? { leftOut } : {}) },
      { action: { kind: 'practice', practice } },
    );
  },

  make_playground: ({ title, html }: { title: string; html: string }) =>
    Promise.resolve(
      done(
        `Showed “${title}” in a sealed box under the chat. Tell the learner how to use it in one sentence.`,
        { shown: title },
        { action: { kind: 'playground', title, html } },
      ),
    ),

  export_deck: async (_args: Record<string, never>, ctx) => {
    const dictionary = await ctx.dictionary();
    const words = new Map<string, FlashcardWord>();
    for (const card of await cardsOf(ctx.database)) {
      if (card.suspended || words.has(card.word)) {
        continue;
      }
      const entry = dictionary.first(card.word);
      words.set(card.word, {
        simplified: entry?.simplified ?? card.word,
        traditional: entry?.traditional ?? card.word,
        pinyin: entry ? reading(entry) : '',
        jyutping: entry?.jyutping ?? '',
        gloss: entry ? entry.definitions.slice(0, 3).join('; ') : '',
        sentence: '',
        source: 'free-live-translator',
        tags: card.decks,
      });
    }
    return done(
      `Exported ${String(words.size)} words as an Anki file (in the tsv field; import it in Anki with File → Import).`,
      { words: words.size, tsv: toAnkiTsv([...words.values()]) },
    );
  },
};

/**
 * Runs one tool call from a model. Arguments are checked against the tool's
 * schema first; a mistake comes back as a result the model can read and fix,
 * never as an exception.
 */
export async function runTool(
  name: string,
  rawArguments: string,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const spec = toolSpec(name);
  if (!spec) {
    return fail(`There is no tool called ${name}.`);
  }
  if (spec.place === 'app' && !ctx.navigate) {
    return fail(`${name} only works inside the app.`);
  }
  let value: unknown;
  try {
    value = rawArguments.trim() === '' ? {} : JSON.parse(rawArguments);
  } catch {
    return { ...fail('The arguments were not valid JSON.'), invalidArguments: true };
  }
  const parsed = spec.args.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      ...fail(
        `Bad arguments${issue ? ` (${issue.path.join('.') || 'value'}: ${issue.message})` : ''}.`,
      ),
      invalidArguments: true,
    };
  }
  try {
    return await (
      handlers[name as ToolName] as (args: unknown, ctx: ToolContext) => Promise<ToolOutcome>
    )(parsed.data, ctx);
  } catch (error) {
    if (spec.writes) return unconfirmedWrite(name);
    const message = error instanceof Error ? error.message : 'The tool failed.';
    return temporaryReadFailure(name, error)
      ? { ...fail(message, { retryable: true }), retryableRead: true }
      : fail(message);
  }
}
