import { useRef, useState, type JSX } from 'react';
import { Link, useParams } from 'react-router';
import { useSettings } from '../../app/settings';
import { db } from '../../data/db';
import { activitySeconds } from '../../data/lessons';
import { useActivity } from '../activity/useActivity';
import { saveWriting } from '../../data/writing';
import { PageHeader, Pills } from '../../design/controls';
import { XP } from '../../engines/progress/streak';
import { clock } from '../../lib/clock';
import { chineseLang } from '../words/reading';
import { PracticeVoices } from '../words/PracticeVoices';
import { StrokePlayer } from '../words/StrokePlayer';
import { useChars, useContent, valueOf } from '../words/useContent';
import { useWordsMessages } from '../words/messages';
import { useWriteMessages } from './messages';
import { charModel, PAD_MODES, type PadMode, type PadResult } from './model';
import { ScoreView } from './ScoreView';
import { WritingPad } from './WritingPad';

export default function WritePage(): JSX.Element {
  const { char = '' } = useParams();
  const t = useWriteMessages();
  const words = useWordsMessages();
  const settings = useSettings();
  const lang = chineseLang(settings);
  const info = valueOf(useChars())?.get(char) ?? null;
  const loaded = useContent(async (store) => {
    const data = await store.strokes(char);
    return data ? charModel(char, data) : null;
  }, `strokes:${char}`);
  const model = valueOf(loaded);
  const [mode, setMode] = useState<PadMode>('guided');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PadResult | null>(null);
  const [notice, setNotice] = useState('');
  const [showOrder, setShowOrder] = useState(false);
  const startedAt = useRef(clock.now());
  const activity = useActivity('write', char);
  const tally = useRef({ answers: 0, mistakes: 0 });
  const playful = settings.experience === 'playful';

  const restart = (next: PadMode = mode): void => {
    setMode(next);
    setAttempt((n) => n + 1);
    setResult(null);
    setNotice('');
    startedAt.current = clock.now();
  };

  const onResult = (padResult: PadResult): void => {
    setResult(padResult);
    tally.current = {
      answers: tally.current.answers + 1,
      mistakes: tally.current.mistakes + (padResult.rating === 1 ? 1 : 0),
    };
    activity.finish(tally.current);
    const now = clock.now();
    void saveWriting(db(), {
      char,
      lang: settings.track === 'cantonese' ? 'zh-HK' : 'zh-Hans',
      score: padResult.score.score,
      rating: padResult.rating,
      fromMemory: padResult.mode === 'free',
      xp: XP.writing,
      seconds: activitySeconds(startedAt.current, now),
      goal: playful ? settings.dailyGoal : 0,
      now,
    }).then(
      () => {
        setNotice(playful ? t.saved(XP.writing) : '');
      },
      () => {
        setNotice('');
      },
    );
  };

  const nextMode = PAD_MODES[PAD_MODES.indexOf(mode) + 1];

  return (
    <main className="page">
      <PageHeader
        title={
          <>
            {t.title}{' '}
            <span className="hz" lang={lang}>
              {char}
            </span>
          </>
        }
        tabTitle={t.pageTitle(char)}
      >
        <Link className="btn ghost" to={`/char/${encodeURIComponent(char)}`}>
          {t.aboutChar}
        </Link>
      </PageHeader>
      {info && (
        <div className="stack tight">
          <p className="lead">
            <span className="pinyin">{info.pinyin.join(', ')}</span> · {info.definition}
          </p>
          <PracticeVoices
            text={char}
            language={settings.track === 'cantonese' ? 'cantonese' : 'mandarin'}
            reading={info.pinyin[0]}
            collapsed
          />
        </div>
      )}

      <div className="write-layout">
        <section className="panel stack write-main" aria-label={t.pad(char)}>
          <div className="stack tight">
            <Pills
              label={t.mode}
              options={PAD_MODES.map((value) => ({ value, label: t.modes[value] }))}
              value={mode}
              onChange={(value) => {
                restart(value);
              }}
            />
            <span className="muted small">{t.modeDetail[mode]}</span>
          </div>
          {loaded.status === 'loading' && <p className="muted">{t.loading}</p>}
          {loaded.status !== 'loading' && !model && <p className="muted">{t.noStrokes}</p>}
          {model && (
            <WritingPad
              key={`${char}|${mode}|${String(attempt)}`}
              model={model}
              mode={mode}
              onResult={onResult}
            />
          )}
        </section>

        <div className="stack write-side">
          {result && (
            <section className="panel stack" aria-label={t.scoreTitle}>
              <h2 className="section-title">{t.scoreTitle}</h2>
              <ScoreView score={result.score} />
              {notice !== '' && (
                <p className="chip accent" role="status">
                  {notice}
                </p>
              )}
              <div className="row tight wrap">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    restart();
                  }}
                >
                  {t.again}
                </button>
                {nextMode && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      restart(nextMode);
                    }}
                  >
                    {t.nextMode}: {t.modes[nextMode]}
                  </button>
                )}
              </div>
            </section>
          )}
          {model && (
            <section className="panel stack">
              {showOrder ? (
                <StrokePlayer char={char} size={180} lang={lang} playLabel={words.play} />
              ) : (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setShowOrder(true);
                  }}
                >
                  {t.showOrder}
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
