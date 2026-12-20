import { screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '../../../src/app/settings';
import type { CourseWord, Exercise, LessonLang } from '../../../src/content/course';
import { START_KEY } from '../../../src/data/lessons';
import { findLesson, findStory, findTest, wordPool } from '../../../src/engines/lesson/course';
import { buildQuestion, type Question } from '../../../src/engines/lesson/questions';
import { playable } from '../../../src/engines/lesson/run';
import { testItems } from '../../../src/engines/lesson/test';
import { cardId } from '../../../src/engines/srs/srs';
import { COURSE, WORDS } from '../../../src/features/learn/courseData';
import { SURVIVAL } from '../../../src/features/review/decks';
import { renderApp } from '../../app/renderApp';
import { learningFixtures } from '../words/learningSetup';

const fixtures = learningFixtures();

/** The questions a page will ask, built the same way it builds them. */
function questionsOf(
  exercises: readonly Exercise[],
  lang: LessonLang,
  pool: readonly CourseWord[],
  seed: string,
): Question[] {
  return exercises.map((exercise, i) =>
    buildQuestion(exercise, { index: WORDS, lang, pool, seed: `${seed}#${String(i)}` }),
  );
}

/** Answers one question right, mostly from the keyboard, then continues. */
async function answerRight(user: UserEvent, question: Question): Promise<void> {
  await screen.findByRole('progressbar');
  switch (question.kind) {
    case 'pick': {
      const at = question.options.findIndex((option) => option.id === question.answer);
      await user.keyboard(String(at + 1));
      await user.keyboard('{Enter}');
      break;
    }
    case 'type':
      await user.type(screen.getByRole('textbox', { name: 'Your answer' }), question.expected);
      await user.keyboard('{Enter}');
      break;
    case 'order': {
      const bank = screen.getByRole('group', { name: 'Words to use' });
      for (const label of question.answer) {
        const tile = within(bank)
          .getAllByRole('button', { name: label })
          .find((button) => !(button as HTMLButtonElement).disabled);
        if (!tile) {
          throw new Error(`no tile ${label}`);
        }
        await user.click(tile);
      }
      await user.click(screen.getByRole('button', { name: 'Check' }));
      break;
    }
    case 'match': {
      const words = screen.getByRole('list', { name: 'Words' });
      const meanings = screen.getByRole('list', { name: 'Meanings' });
      for (const left of question.left) {
        const right = question.right.find((option) => option.id === question.pairs[left.id]);
        await user.click(within(words).getByRole('button', { name: left.label }));
        await user.click(within(meanings).getByRole('button', { name: right?.label ?? '' }));
      }
      break;
    }
    case 'speak':
      // Speaking is practice: skipping it still counts as done.
      await user.click(screen.getByRole('button', { name: 'I can’t speak now' }));
      expect(await screen.findByRole('status')).toHaveTextContent('Skipped.');
      await user.keyboard('{Enter}');
      return;
  }
  expect(await screen.findByRole('status')).toHaveTextContent('Right!');
  const next = screen.getByRole('button', { name: 'Continue' });
  expect(next).toHaveFocus();
  await user.keyboard('{Enter}');
}

describe('onboarding', () => {
  it('asks a few questions, sets the defaults and opens the course', async () => {
    const user = userEvent.setup();
    renderApp('/learn');
    expect(await screen.findByRole('heading', { level: 1, name: 'Learn' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Reading and writing/ }));
    await user.click(screen.getByRole('button', { name: /^Mandarin/ }));
    await user.click(screen.getByRole('button', { name: /^Classic/ }));
    await user.click(screen.getByRole('button', { name: '10 XP' }));
    await user.click(screen.getByRole('button', { name: 'Start from the beginning' }));

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Course' }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(useSettings.getState()).toMatchObject({
      persona: 'eye',
      romanisation: 'tap',
      faceRecall: true,
      experience: 'classic',
      dailyGoal: 10,
      track: 'mandarin',
      onboarded: true,
    });
    // Classic: a table of contents, the first lesson up next.
    const upNext = await screen.findByRole('link', { name: 'Start' }, { timeout: 4000 });
    expect(upNext).toHaveAttribute('href', '/learn/f1-l1');
    expect(
      screen.getByRole('link', { name: /F1\.1\s*Characters, syllables and words/ }),
    ).toHaveAttribute('href', '/learn/f1-l1');
    expect(screen.queryByRole('link', { name: /Y1\.1/ })).toBeNull();
    // Optional stories do not replace the course, its next lesson or its tests.
    expect(screen.getByRole('link', { name: /Orbit Pawn/ })).toHaveAttribute(
      'href',
      '/clips/orbit-01',
    );
    expect(screen.getByRole('link', { name: /River of Names/ })).toHaveAttribute(
      'href',
      '/clips/river-01',
    );
    expect(screen.getByRole('link', { name: /Echo Protocol/ })).toHaveAttribute(
      'href',
      '/clips/echo-01',
    );
    // Offered after the last HSK 1 unit, and among the level checks.
    for (const link of screen.getAllByRole('link', { name: /HSK 1 readiness test/ })) {
      expect(link).toHaveAttribute('href', '/learn/test/hsk1');
    }
  });

  it('starts heritage speakers at characters, even when skipped early', async () => {
    const user = userEvent.setup();
    renderApp('/learn');
    await user.click(await screen.findByRole('button', { name: /^I speak some/ }));
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(async () => {
      expect((await fixtures.database.meta.get(START_KEY))?.value).toBe('f4');
    });
    expect(await screen.findByRole('link', { name: 'Start' }, { timeout: 4000 })).toHaveAttribute(
      'href',
      '/learn/f4-l1',
    );
    // Playful: the path, with the next lesson marked.
    expect(screen.getByRole('link', { name: /Strokes and stroke order/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  it('can go straight to the placement test', async () => {
    const user = userEvent.setup();
    renderApp('/learn');
    await user.click(await screen.findByRole('button', { name: /^I am travelling soon/ }));
    await user.click(screen.getByRole('button', { name: /^Cantonese/ }));
    await user.click(screen.getByRole('button', { name: /^Playful/ }));
    await user.click(screen.getByRole('button', { name: 'None' }));
    await user.click(screen.getByRole('button', { name: 'Take the placement test' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Placement test' }),
    ).toBeInTheDocument();
    expect(useSettings.getState()).toMatchObject({
      persona: 'traveller',
      track: 'cantonese',
      script: 'traditional',
      dailyGoal: 0,
      onboarded: true,
    });
    await waitFor(async () => {
      expect((await fixtures.database.meta.get(START_KEY))?.value).toBe('yue-u1');
    });
  });
});

describe('course path', () => {
  it('folds finished and later units, and opens any of them on request', async () => {
    const user = userEvent.setup();
    useSettings.getState().update({ onboarded: true, experience: 'playful', track: 'mandarin' });
    const first = COURSE.units.find((unit) => unit.id === 'f1');
    const second = COURSE.units.find((unit) => unit.id === 'f2');
    if (!first || !second) {
      throw new Error('missing Foundations units');
    }
    await fixtures.database.progress.bulkPut(
      first.lessons.map((lesson) => ({
        id: `lesson:${lesson.id}`,
        kind: 'lesson' as const,
        status: 'done' as const,
        score: 90,
        best: 90,
        attempts: 1,
        completedAt: 1,
        updatedAt: 1,
      })),
    );
    renderApp('/learn');
    const upNext = await screen.findByRole('link', { name: 'Continue' });
    expect(upNext).toHaveAttribute('href', `/learn/${second.lessons[0]?.id ?? ''}`);

    // The unit with the next lesson is open; the finished one is folded.
    const toggles = await screen.findAllByRole('button', { name: /^(Show|Hide) lessons: / });
    expect(toggles[0]).toHaveTextContent('Show lessons');
    expect(toggles[0]).toHaveAttribute('aria-expanded', 'false');
    expect(toggles[1]).toHaveAttribute('aria-expanded', 'true');
    expect(
      toggles.slice(2).every((toggle) => toggle.getAttribute('aria-expanded') === 'false'),
    ).toBe(true);
    const firstLesson = first.lessons[0];
    expect(screen.queryByRole('link', { name: new RegExp(firstLesson?.title ?? '-') })).toBeNull();

    await user.click(toggles[0] as HTMLElement);
    expect(toggles[0]).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('link', { name: new RegExp(firstLesson?.title ?? '-') }),
    ).toHaveAttribute('href', `/learn/${firstLesson?.id ?? ''}`);

    // Later levels are one line each, drawn only once opened.
    const sceneLinks = (): (string | null)[] =>
      screen
        .queryAllByRole('link', { name: /^Watch the scene: /, hidden: true })
        .map((link) => link.getAttribute('href'));
    expect(sceneLinks()).not.toContain('/clips/taxi');
    await user.click(screen.getByText('HSK 1', { selector: '.level-name' }));
    await user.click(screen.getByText('HSK 3', { selector: '.level-name' }));

    // A unit links to its scene clip, beside its Talk scenario.
    const scenes = sceneLinks();
    expect(scenes).toContain('/clips/taxi');
    expect(scenes).toContain('/clips/plans');
    expect(scenes).not.toContain('/clips/dimsum');
  });
});

describe('lessons', () => {
  it('teaches the words, practises them and saves the result (Playful, keyboard)', async () => {
    const user = userEvent.setup();
    const place = findLesson(COURSE, 'hsk1-u1-l1');
    if (!place) {
      throw new Error('no lesson');
    }
    const { lesson, unit } = place;
    renderApp(`/learn/${lesson.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hello' })).toBeInTheDocument();
    expect(screen.getByText('Why this matters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start' }));
    for (
      let i = 0;
      i < lesson.words.length + lesson.notes.length + (lesson.grammar ? 1 : 0);
      i += 1
    ) {
      const next =
        screen.queryByRole('button', { name: 'Next' }) ??
        screen.getByRole('button', { name: 'Start the practice' });
      await user.click(next);
    }

    // Without a voice the listening question is left out, and the page says so.
    expect(screen.getByText(/Listening questions are left out/)).toBeInTheDocument();
    const exercises = playable(lesson.exercises, false);
    const pool = wordPool(COURSE, lesson.lang, lesson.words, unit);
    for (const question of questionsOf(exercises, lesson.lang, pool, lesson.id)) {
      await answerRight(user, question);
    }

    expect(await screen.findByRole('heading', { name: 'Lesson done' })).toBeInTheDocument();
    expect(screen.getByText('100% right on the first try')).toBeInTheDocument();
    const xp = exercises.length * 2 + 10;
    expect(screen.getByText(`+${String(xp)} XP`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Next lesson' })).toHaveAttribute(
      'href',
      '/learn/hsk1-u1-l2',
    );

    const progress = await fixtures.database.progress.get(`lesson:${lesson.id}`);
    expect(progress).toMatchObject({ status: 'done', score: 100, best: 100, attempts: 1 });
    for (const word of lesson.words) {
      const card = await fixtures.database.cards.get(
        cardId(word.simplified ?? word.word, 'recognise', 'zh-Hans'),
      );
      expect(card?.decks).toEqual(['lessons']);
    }
    const [day] = await fixtures.database.stats.toArray();
    expect(day).toMatchObject({ xp, lessons: 1 });
  });

  it('shows the whole lesson as one page in Classic', async () => {
    const user = userEvent.setup();
    useSettings.getState().update({ experience: 'classic' });
    renderApp('/learn/hsk1-u4-l1');
    expect(
      await screen.findByRole('heading', { level: 1, name: /At work|Work/ }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Words' });
    const work = within(table).getByRole('row', { name: /^工作/ });
    expect(within(work).getByRole('rowheader', { name: '工作' })).toBeInTheDocument();
    await user.click(within(work).getByText('Compare Mandarin voices', { selector: 'summary' }));
    const comparison = within(work).getByRole('group', { name: 'Compare Mandarin voices' });
    expect(within(comparison).getByRole('button', { name: 'Female 3' })).toBeEnabled();
    expect(within(comparison).getByRole('button', { name: 'Male 3' })).toBeEnabled();
    expect(screen.getByText('Grammar')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start the practice' }));
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText(/XP/)).toBeNull();
  });

  it('says so for a lesson that does not exist', async () => {
    renderApp('/learn/no-such-lesson');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'There is no lesson here.' }),
    ).toBeInTheDocument();
  });
});

describe('stories', () => {
  it('reads line by line with translations on request, then asks questions', async () => {
    const user = userEvent.setup();
    const story = findStory(COURSE, 'hsk1-hello');
    if (!story) {
      throw new Error('no story');
    }
    renderApp(`/learn/story/${story.id}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: /Hello, I'm Xiaoming/ }),
    ).toBeInTheDocument();
    const lines = screen.getAllByRole('button', { name: /^Play line/ });
    expect(lines).toHaveLength(story.lines.length);
    expect(screen.queryByText('Hello! My name is Xiaoming.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Translations' }));
    expect(screen.getByText('Hello! My name is Xiaoming.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start the practice' }));
    const exercises: Exercise[] = story.questions.map((question) => ({
      type: 'choice',
      ...question,
    }));
    const pool = wordPool(COURSE, story.lang, story.words, null);
    for (const question of questionsOf(exercises, story.lang, pool, story.id)) {
      await answerRight(user, question);
    }
    expect(await screen.findByRole('heading', { name: 'Story done' })).toBeInTheDocument();
    await waitFor(async () => {
      expect(await fixtures.database.progress.get('story:hsk1-hello')).toMatchObject({
        status: 'done',
        best: 100,
      });
    });
  });
});

describe('story speed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('plays a line, and the whole story, at the chosen speed', async () => {
    const user = userEvent.setup();
    const spoken: { text: string; rate: number }[] = [];
    class FakeUtterance {
      voice: SpeechSynthesisVoice | null = null;
      lang = '';
      rate = 1;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    // A tap wakes the audio output, which the page does before speaking.
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running';
        resume = (): Promise<void> => Promise.resolve();
      },
    );
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [
        { lang: 'zh-CN', localService: true, name: 'Ting', default: false, voiceURI: 'ting' },
      ],
      speak: (utterance: FakeUtterance) => spoken.push(utterance),
      cancel: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const story = findStory(COURSE, 'hsk1-hello');
    if (!story) {
      throw new Error('no story');
    }
    renderApp(`/learn/story/${story.id}`);
    const speeds = await screen.findByRole('group', { name: 'Speed' });
    await user.click(within(speeds).getByRole('button', { name: '0.75×' }));
    await user.click(screen.getByRole('button', { name: /^Play line 1/ }));
    expect(spoken.at(-1)).toMatchObject({ rate: 0.75 });

    await user.click(within(speeds).getByRole('button', { name: '1.25×' }));
    await user.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken.at(-1)).toMatchObject({ rate: 1.25 });
  });
});

describe('readiness test', () => {
  it('leaves listening out without a voice and gives a verdict per part', async () => {
    const user = userEvent.setup();
    const test = findTest(COURSE, 'hsk1');
    if (!test) {
      throw new Error('no test');
    }
    renderApp('/learn/test/hsk1');
    expect(await screen.findByRole('heading', { level: 1, name: test.title })).toBeInTheDocument();
    expect(screen.getByText(/listening part needs a voice/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Begin' }));
    const { exercises } = testItems(test, false);
    const pool = wordPool(COURSE, test.lang, [], null);
    for (const question of questionsOf(exercises, test.lang, pool, `${test.id}:0`)) {
      await answerRight(user, question);
    }
    expect(
      await screen.findByRole('heading', { name: 'Ready for the next level' }),
    ).toBeInTheDocument();
    const reading = test.sections.find((section) => section.id === 'reading');
    expect(screen.getByRole('meter', { name: 'Reading' })).toHaveAttribute(
      'aria-valuenow',
      String(reading?.items.length),
    );
    expect(screen.queryByRole('meter', { name: 'Listening' })).toBeNull();
    await waitFor(async () => {
      expect(await fixtures.database.progress.get('test:hsk1')).toMatchObject({ best: 100 });
    });
  });
});

describe('placement', () => {
  it('finds where to start and seeds the words already known', async () => {
    const user = userEvent.setup();
    useSettings.getState().update({ track: 'cantonese', onboarded: true });
    const glossOf = new Map(
      SURVIVAL.map((word) => [word.traditional, word.gloss.split('; ')[0] ?? word.gloss]),
    );
    renderApp('/learn/placement');
    await user.click(await screen.findByRole('button', { name: 'Begin' }));
    for (let i = 0; i < 5; i += 1) {
      const word = await screen.findByRole('heading', { level: 2 });
      const gloss = glossOf.get(word.textContent) ?? 'missing';
      await user.click(screen.getByRole('button', { name: gloss }));
    }
    expect(
      await screen.findByRole('heading', { name: 'You know the first words' }),
    ).toBeInTheDocument();
    await waitFor(async () => {
      expect((await fixtures.database.meta.get(START_KEY))?.value).toBe('yue-u1');
    });
    const cards = await fixtures.database.cards.toArray();
    expect(cards).toHaveLength(5);
    expect(cards.every((card) => card.decks.includes('placement') && card.lang === 'zh-HK')).toBe(
      true,
    );
    await user.click(screen.getByRole('button', { name: 'Start here' }));
    expect(await screen.findByRole('link', { name: 'Start' }, { timeout: 4000 })).toHaveAttribute(
      'href',
      '/learn/yue-u1-l1',
    );
  });
});

it('switches the same illustrated story between languages and remembers reading aids', async () => {
  const user = userEvent.setup();
  renderApp('/learn/story/hsk1-saturday');
  const pinyin = await screen.findByRole('button', { name: 'Pinyin' });
  await user.click(pinyin);
  expect(pinyin).toHaveAttribute('aria-pressed', 'false');
  await user.click(screen.getByRole('button', { name: 'Translations' }));
  await user.click(screen.getByText('Cantonese'));
  expect(screen.getByRole('button', { name: 'Jyutping' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('Xiaohong gets up at seven every morning.')).toBeInTheDocument();
  expect(useSettings.getState().storyTranslations).toBe(true);
});
