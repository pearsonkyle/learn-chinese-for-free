import { useEffect, useEffectEvent, useMemo, useRef, useState, type JSX } from 'react';
import { Link, useParams } from 'react-router';
import { useSettings } from '../../app/settings';
import type { Exercise, Story, LessonLang } from '../../content/course';
import { db } from '../../data/db';
import { outcomeTally } from '../../data/activity';
import { activitySeconds, finishActivity } from '../../data/lessons';
import { PageHeader, Pills } from '../../design/controls';
import { findStory, progressId, wordPool } from '../../engines/lesson/course';
import { score as scoreOf, type Outcome } from '../../engines/lesson/run';
import { XP } from '../../engines/progress/streak';
import { clock } from '../../lib/clock';
import { useActivity } from '../activity/useActivity';
import { StoryPortrait } from './StoryPortrait';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import { lineSounds } from '../speak/shadowLines';
import { waveLine, type WaveLine } from '../talk/waveLine';
import { speechChars } from '../../engines/align/align';
import { speakerId, deliveryFor } from '../clips/cast';
import { useVoice } from '../words/voiceContext';
import { PracticeVoices } from '../words/PracticeVoices';
import { COURSE } from './courseData';
import { useLearnMessages } from './messages';
import { useLocale } from '../../i18n/context';
import { StoryCover } from './StoryCover';
import { wordIllustration } from '../words/art';
import { ChineseLine, WordTable } from './parts';
import { Practice } from './Practice';
import { useStoryLanguage, useLessonText } from './useLearn';
import '../../design/learn.css';

const SPEEDS = [0.75, 1, 1.25] as const;
type Speed = (typeof SPEEDS)[number];

type Stage = { kind: 'read' } | { kind: 'questions' } | { kind: 'done'; right: number };

function StoryRun({ story }: { story: Story }): JSX.Element {
  const messages = useLearnMessages();
  const t = messages.story;
  const initial = useStoryLanguage(story.lang);
  const [language, setLanguage] = useState<LessonLang>(initial);
  const lesson = useLessonText(language);
  const original = useLessonText(story.lang);
  const locale = useLocale();
  const en = locale === 'en';
  const traditional = locale === 'zh-Hant';
  const { storyTranslations: translations, storyReadings, romanisation, update } = useSettings();
  const readings =
    storyReadings === 'default' ? romanisation === 'always' : storyReadings === 'show';
  const alternate = story.lang !== language;
  const voice = useVoice();
  const goal = useSettings((settings) => settings.dailyGoal);
  const [stage, setStage] = useState<Stage>({ kind: 'read' });

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [speed, setSpeed] = useState<Speed>(1);
  const startedAt = useRef(clock.now());
  const actor = story.character;
  const [wave, setWave] = useState<WaveLine | null>(null);
  const source = `story:${story.id}`;
  const activity = useActivity('story', story.id);

  const exercises = useMemo<Exercise[]>(
    () => story.questions.map((question) => ({ type: 'choice', ...question })),
    [story],
  );
  const pool = useMemo(() => wordPool(COURSE, story.lang, story.words, null), [story]);

  // While reading aloud, speak the current line; when it ends by itself, go on to the next.
  const { speak, stop } = voice;
  const lines = useMemo(
    () => (alternate ? story.lines.map((l) => ({ ...l, zh: l.alternate })) : story.lines),
    [story, alternate],
  );
  const canSpeak = !!actor || lines.every((line) => voice.canSpeak(lesson.voice, line.zh));
  const narrate = (index: number, done?: () => void) => {
    const line = lines[index];
    if (!line) return;
    const text = lesson.display(line.zh);
    const file = actor
      ? import.meta.env.BASE_URL +
        'scenes/audio/' +
        (language === 'zh-HK' ? 'hk-' : '') +
        story.id +
        '-' +
        String(index) +
        '.mp3'
      : undefined;
    speak(
      line.zh,
      lesson.voice,
      speed,
      () => {
        setWave(null);
        done?.();
      },
      (timing) => {
        if (actor) {
          const sounds = lesson.dictionary
            ? lineSounds(text, lesson.dictionary, lesson.kind)
            : speechChars(text).map(() => null);
          setWave(waveLine(sounds, lesson.kind, timing));
        }
      },
      undefined,
      deliveryFor(actor?.id)[1],
      language === 'zh-Hans' ? speakerId(actor?.id) : undefined,
      file,
      () => {
        setWave(null);
        setPlaying(false);
      },
    );
  };
  const interrupt = () => {
    setWave(null);
    setPlaying(false);
    stop();
  };
  const readCurrent = useEffectEvent(narrate);
  useEffect(() => {
    if (!playing) {
      return;
    }
    const line = lines[current];
    if (!line) {
      return;
    }
    readCurrent(current, () => {
      if (current + 1 < lines.length) {
        setCurrent(current + 1);
      } else {
        setPlaying(false);
      }
    });
  }, [playing, current, lines, speed]);

  useEffect(
    () => () => {
      stop();
    },
    [stop],
  );

  const finish = (first: readonly (Outcome | null)[]): void => {
    const right = first.filter((outcome) => outcome === 'right').length;
    const now = clock.now();
    setStage({ kind: 'done', right });
    activity.finish(outcomeTally(first));
    void finishActivity(db(), {
      id: progressId.story(story.id),
      kind: 'story',
      score: scoreOf(first),
      xp: XP.story,
      seconds: activitySeconds(startedAt.current, now),
      words: [],
      deck: 'lessons',
      source,
      countsAsLesson: false,
      goal,
      now,
    }).catch(() => undefined);
  };

  return (
    <main className="page narrow story-page">
      <PageHeader
        title={
          <>
            {story.title}{' '}
            <span className="hz" lang={lesson.markup}>
              {lesson.display(alternate ? story.alternateTitle : story.zh)}
            </span>
          </>
        }
        tabTitle={story.title}
      >
        <Link className="btn ghost small-btn" to="/learn">
          {messages.lesson.backToLearn}
        </Link>
      </PageHeader>
      {actor && (
        <div className="row wrap">
          <strong>
            {actor.name} · {actor.zh}
          </strong>
          <Link className="btn small-btn ghost" to={'/clips/' + actor.clip}>
            {en ? 'Watch clip' : traditional ? '觀看短片' : '观看短片'} →
          </Link>
        </div>
      )}
      <div className="story-tools">
        <div className="story-hero" aria-hidden="true">
          {actor ? (
            <StoryPortrait actor={actor} wave={wave} />
          ) : (
            <StoryCover story={story} width={384} />
          )}
        </div>
        <div className="story-bar panel">
          <Pills<LessonLang>
            label={en ? 'Story language' : traditional ? '故事語言' : '故事语言'}
            value={language}
            options={[
              { value: 'zh-Hans', label: en ? 'Mandarin' : traditional ? '普通話' : '普通话' },
              { value: 'zh-HK', label: en ? 'Cantonese' : traditional ? '廣東話' : '粤语' },
            ]}
            onChange={(value) => {
              interrupt();
              setLanguage(value);
            }}
          />
          <button
            type="button"
            className="pill"
            aria-pressed={readings}
            onClick={() => {
              update({ storyReadings: readings ? 'hide' : 'show' });
            }}
          >
            {language === 'zh-HK'
              ? en
                ? 'Jyutping'
                : traditional
                  ? '粵拼'
                  : '粤拼'
              : en
                ? 'Pinyin'
                : '拼音'}
          </button>
          <button
            type="button"
            className="pill"
            aria-pressed={translations}
            onClick={() => {
              update({ storyTranslations: !translations });
            }}
          >
            {t.translations}
          </button>
          <div className="row wrap">
            {playing ? (
              <button type="button" className="btn primary" onClick={interrupt}>
                {t.stop}
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={!canSpeak}
                onClick={() => {
                  interrupt();
                  setCurrent(0);
                  setPlaying(true);
                }}
              >
                {t.readAll}
              </button>
            )}

            <span className="row tight">
              <Pills
                label={t.speed}
                value={speed}
                options={SPEEDS.map((value) => ({ value, label: `${String(value)}×` }))}
                onChange={setSpeed}
              />
            </span>
          </div>
        </div>
      </div>
      {!canSpeak && <p className="muted small">{t.noVoice}</p>}
      <ol className="story-lines panel">
        {lines.map((line, i) => (
          <li
            key={`${String(i)}:${line.zh}`}
            className={playing && i === current ? 'story-line reading' : 'story-line'}
            aria-current={playing && i === current ? 'true' : undefined}
          >
            <img
              className="story-picture"
              loading="lazy"
              width={82}
              height={82}
              alt=""
              src={wordIllustration(line.picture)}
            />
            <button
              className="btn speak-btn"
              type="button"
              aria-label={t.playLine(i + 1)}
              disabled={!actor && !voice.canSpeak(lesson.voice, line.zh)}
              onClick={() => {
                interrupt();
                setCurrent(i);
                narrate(i);
              }}
            >
              <SpeakerGlyph />
            </button>
            <div className="stack tight">
              <ChineseLine
                onOpenWord={interrupt}
                readingsVisible={readings}
                text={line.zh}
                lesson={lesson}
                source={source}
                translation={line.en}
              />
              {translations && <span className="muted">{line.en}</span>}
              <PracticeVoices
                text={line.zh}
                language={lesson.voice}
                beforePlay={() => {
                  interrupt();
                  setCurrent(i);
                }}
                collapsed
              />
            </div>
          </li>
        ))}
      </ol>
      {story.words.length > 0 && (
        <section className="stack tight" aria-labelledby="story-words">
          <h2 className="section-title" id="story-words">
            {t.newWords}
          </h2>
          <WordTable words={story.words} lesson={original} />
        </section>
      )}
      <section className="stack" aria-labelledby="story-questions">
        <h2 className="section-title" id="story-questions">
          {t.questions}
        </h2>
        {stage.kind === 'read' && (
          <button
            type="button"
            className="btn primary block"
            onClick={() => {
              interrupt();
              setStage({ kind: 'questions' });
            }}
          >
            {messages.lesson.startPractice}
          </button>
        )}
        {stage.kind === 'questions' && (
          <Practice
            exercises={exercises}
            lesson={original}
            pool={pool}
            seed={story.id}
            retryMissed={false}
            onFinish={finish}
          />
        )}
        {stage.kind === 'done' && (
          <div className="panel stack recap">
            <h3 className="display" tabIndex={-1}>
              {t.doneTitle}
            </h3>
            <p>{t.doneDetail(stage.right, exercises.length)}</p>
            <div className="row wrap">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  startedAt.current = clock.now();
                  setStage({ kind: 'questions' });
                }}
              >
                {messages.lesson.again}
              </button>
              <Link className="btn primary" to="/learn">
                {messages.lesson.backToLearn}
              </Link>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export default function StoryPage(): JSX.Element {
  const messages = useLearnMessages();
  const { id = '' } = useParams();
  const story = findStory(COURSE, id);
  if (!story) {
    return (
      <main className="page narrow">
        <PageHeader title={messages.story.notFound} />
        <Link className="btn" to="/learn">
          {messages.lesson.backToLearn}
        </Link>
      </main>
    );
  }
  return <StoryRun key={story.id} story={story} />;
}
