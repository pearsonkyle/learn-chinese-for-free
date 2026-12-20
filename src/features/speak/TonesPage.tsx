import { practiceRecording } from '../words/practiceAudio';
import { PracticeVoices } from '../words/PracticeVoices';
import { useLocation } from 'react-router';
import { useRef, useState, type JSX } from 'react';
import { useSettings } from '../../app/settings';
import { db } from '../../data/db';
import { activitySeconds } from '../../data/lessons';
import { useActivity } from '../activity/useActivity';
import { saveToneAttempt } from '../../data/tones';
import { PageHeader, Pills } from '../../design/controls';
import { XP } from '../../engines/progress/streak';
import {
  chartContours,
  checkTones,
  estimateRange,
  guessRange,
  toScale,
  type ToneResult,
  type ToneSystem,
} from '../../engines/pitch/tones';
import { pitchTrack, type PitchFrame } from '../../engines/pitch/track';
import { markSyllable, readSyllable } from '../../engines/romanise/pinyin';
import { createPlayer } from '../../tts/player';
import { clock } from '../../lib/clock';
import { useVoice } from '../words/voiceContext';
import { useSpeakMessages } from './messages';
import { LevelMeter, MicNote } from './parts';
import { useLocale } from '../../i18n/context';
import { FrequencyView, Hint, SoundGuide } from './Pronunciation';
import { PitchChart } from './PitchChart';
import { setsFor, tonesToSay, type ToneItem } from './toneDrills';
import { useRecorder } from './useRecorder';
import './speak.css';

const voiced = (frames: readonly PitchFrame[]): number[] =>
  frames.flatMap((frame) => (frame.hz === null ? [] : [frame.hz]));

/** A Mandarin reading with a changed tone: "bù" said as tone 2 → "bú". */
function sayAs(reading: string, tone: number): string {
  const { base } = readSyllable(reading);
  return markSyllable(`${base}${String(tone)}`);
}

function RangeCard({ system }: { system: ToneSystem }): JSX.Element {
  const t = useSpeakMessages();
  const settings = useSettings();
  const range = settings.voiceRange;
  const [note, setNote] = useState('');
  const recorder = useRecorder({
    maxSeconds: 6,
    stopAfterSilence: 1.2,
    onDone: (samples) => {
      const measured = estimateRange(voiced(pitchTrack(samples)));
      if (!measured) {
        setNote(t.range.tooLittle);
        return;
      }
      setNote('');
      settings.update({
        voiceRange: { low: Math.round(measured.low), high: Math.round(measured.high) },
      });
    },
  });
  const busy = recorder.state === 'starting' || recorder.state === 'recording';
  return (
    <section className="panel stack tight" aria-labelledby="voice-range">
      <h2 className="field-label" id="voice-range">
        {t.range.title}
      </h2>
      <p className={range ? '' : 'muted'}>
        {range ? t.range.set(range.low, range.high) : t.range.notSet}
      </p>
      {!range && system === 'cantonese' && <p className="small">{t.range.cantoneseNote}</p>}
      {busy ? (
        <div className="row wrap">
          <span role="status">{t.range.measuring}</span>
          <LevelMeter level={recorder.level} />
          <button type="button" className="btn" onClick={recorder.stop}>
            {t.tones.stop}
          </button>
        </div>
      ) : (
        <>
          <p className="muted small">{t.range.instructions}</p>
          <div className="row wrap">
            <button type="button" className="btn ghost" onClick={recorder.start}>
              {range ? t.range.measureAgain : t.range.measure}
            </button>
            {range && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  settings.update({ voiceRange: null });
                }}
              >
                {t.range.reset}
              </button>
            )}
          </div>
        </>
      )}
      {note !== '' && <p className="notice">{note}</p>}
      <MicNote recorder={recorder} t={t} />
    </section>
  );
}

function Readings({
  entry,
  system,
  colours,
}: {
  entry: ToneItem;
  system: ToneSystem;
  colours: boolean;
}): JSX.Element {
  return (
    <span className="tone-readings">
      {entry.readings.map((reading, i) => {
        const tone = entry.tones[i] ?? 0;
        const shown = system === 'mandarin' && tone === 5 ? 0 : tone;
        return (
          <span key={i} className={colours ? `t${String(shown)}` : undefined}>
            {reading}
          </span>
        );
      })}
    </span>
  );
}

export default function TonesPage(): JSX.Element {
  const t = useSpeakMessages();
  const settings = useSettings();
  const voice = useVoice();
  const locale = useLocale();
  const [player] = useState(() => createPlayer());
  const [recording, setRecording] = useState<{
    samples: Float32Array;
    frames: PitchFrame[];
  } | null>(null);
  const sounds = useLocation().search === '?sounds';
  const [system, setSystem] = useState<ToneSystem>(
    !sounds && settings.track === 'cantonese' ? 'cantonese' : 'mandarin',
  );
  const sets = setsFor(system);
  const [setId, setSetId] = useState(sounds ? 'sounds' : (sets[0]?.id ?? ''));
  const set = sets.find((candidate) => candidate.id === setId) ?? sets[0];
  const items = set?.items ?? [];
  const [at, setAt] = useState(0);
  const [result, setResult] = useState<ToneResult | null>(null);
  const [heardNothing, setHeardNothing] = useState(false);
  const [allRight, setAllRight] = useState(0);
  const [notice, setNotice] = useState('');
  const startedAt = useRef(clock.now());
  const activity = useActivity('tones', system);
  const tally = useRef({ answers: 0, mistakes: 0 });
  const playful = settings.experience === 'playful';
  const entry = items[at];
  const tones = entry ? tonesToSay(entry, system) : [];
  const speech = system === 'cantonese' ? 'cantonese' : 'mandarin';
  const markup = system === 'cantonese' ? 'zh-HK' : 'zh-Hans';

  const reset = (next: { system?: ToneSystem; setId?: string } = {}): void => {
    voice.stop();
    player.stop();
    if (next.system) {
      setSystem(next.system);
      setSetId(setsFor(next.system)[0]?.id ?? '');
    }
    if (next.setId) {
      setSetId(next.setId);
    }
    setRecording(null);
    setAt(0);
    setResult(null);
    setHeardNothing(false);
    setAllRight(0);
    setNotice('');
    startedAt.current = clock.now();
  };

  const recorder = useRecorder({
    maxSeconds: 2 + 0.8 * Math.max(1, tones.length),
    onDone: (samples) => {
      const frames = pitchTrack(samples);
      setRecording({ samples, frames });
      const checked = checkTones(frames, tones, system, settings.voiceRange);
      if (checked.syllables.every((syllable) => syllable.heard === null)) {
        setHeardNothing(true);
        setResult(null);
        return;
      }
      setHeardNothing(false);
      setResult(checked);
      const right = checked.score === 1;
      if (right) {
        setAllRight((count) => count + 1);
      }
      tally.current = {
        answers: tally.current.answers + 1,
        mistakes: tally.current.mistakes + (right ? 0 : 1),
      };
      activity.finish(tally.current);
      const now = clock.now();
      const xp = right ? XP.toneDrill : 0;
      void saveToneAttempt(db(), {
        lang: system === 'cantonese' ? 'zh-HK' : 'zh-Hans',
        pairs: checked.syllables.flatMap((syllable) =>
          syllable.heard === null || syllable.expected === 5 || syllable.expected === 0
            ? []
            : [[syllable.expected, syllable.heard] as const],
        ),
        xp,
        seconds: activitySeconds(startedAt.current, now),
        goal: playful ? settings.dailyGoal : 0,
        now,
      }).then(
        () => {
          setNotice(playful && xp > 0 ? t.tones.saved(xp) : '');
        },
        () => {
          setNotice('');
        },
      );
      startedAt.current = now;
    },
  });
  const busy = recorder.state === 'starting' || recorder.state === 'recording';

  const liveRange = settings.voiceRange ?? guessRange(voiced(recorder.live));
  const live =
    busy && liveRange
      ? recorder.live.map((frame) => (frame.hz === null ? null : toScale(frame.hz, liveRange)))
      : undefined;

  const next = (): void => {
    setRecording(null);
    voice.stop();
    setResult(null);
    setHeardNothing(false);
    setNotice('');
    setAt((n) => n + 1);
  };

  const done = at >= items.length;
  const codeFor = (readings: string[]) =>
    system === 'mandarin'
      ? readings
          .map((s) => {
            const { base, tone } = readSyllable(s);
            return base + String(tone);
          })
          .join(' ')
      : undefined;
  const reading = codeFor(entry?.readings ?? []);
  const groupSize = set?.id === 'single' ? 4 : set?.id === 'sounds' ? 2 : 0;
  const groupStart = groupSize ? at - (at % groupSize) : at;
  const sequence = groupSize
    ? items.slice(groupStart, groupStart + groupSize).map(({ text, readings }) => ({
        text,
        reading: readings.join(' '),
      }))
    : undefined;
  const listen = (text: string, code: string | undefined, rate: number) => {
    player.stop();
    const demo = speech === 'mandarin' ? practiceRecording(text, code) : undefined;
    if (demo) voice.speak(text, speech, rate, undefined, undefined, code, 1, undefined, demo);
    else voice.speak(text, speech, rate, undefined, undefined, code);
  };
  const canListen = voice.canSpeak(speech, entry?.text, reading);
  const selectSound = (index: number) => {
    voice.stop();
    setAt(index);
    setResult(null);
    setRecording(null);
    setHeardNothing(false);
    setNotice('');
    const selected = items[index];
    if (!selected) return;
    const code = codeFor(selected.readings);
    if (voice.canSpeak(speech, selected.text, code)) listen(selected.text, code, 1);
  };
  const drawn = result ? chartContours(result, system) : [];
  const chartSyllables =
    entry?.readings.map((reading, i) => ({
      expected: tones[i] ?? 0,
      contour: drawn[i] ?? [],
      label: reading,
    })) ?? [];

  return (
    <main className="page narrow speak-page tones-page">
      <PageHeader title={t.tones.title} lead={t.tones.lead} />

      <Pills
        label={t.tones.language}
        value={system}
        options={[
          { value: 'mandarin' as const, label: t.tones.mandarin },
          { value: 'cantonese' as const, label: t.tones.cantonese },
        ]}
        onChange={(value) => {
          if (!busy) reset({ system: value });
        }}
      />
      <Pills
        label={t.tones.sets}
        value={set?.id ?? ''}
        options={sets.map((option) => ({
          value: option.id,
          label: t.tones.setNames[option.id] ?? option.id,
        }))}
        onChange={(value) => {
          if (!busy) reset({ setId: value });
        }}
      />

      <div className="tone-workspace">
        {!done && (set?.id === 'single' || set?.id === 'six' || set?.id === 'sounds') && (
          <SoundGuide
            items={items}
            at={at}
            canto={system === 'cantonese'}
            choose={selectSound}
            busy={busy}
            contrast={set.id === 'sounds'}
          />
        )}

        {done ? (
          <div className="panel stack" role="status">
            <p className="lead">{t.tones.done(allRight, items.length)}</p>
            <div className="row">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  reset();
                }}
              >
                {t.tones.another}
              </button>
            </div>
          </div>
        ) : (
          entry && (
            <section className="panel stack tone-card" aria-labelledby="tone-item">
              <span className="mono-label">{t.tones.item(at + 1, items.length)}</span>
              <div className="stack tight tone-word">
                <span className="hz tone-text" lang={markup} id="tone-item">
                  {entry.text}
                </span>
                <Readings entry={entry} system={system} colours={settings.toneColours} />
                {system === 'mandarin' && entry.spoken && (
                  <span className="small muted">
                    →{' '}
                    {entry.readings
                      .map((reading, i) => sayAs(reading, entry.spoken?.[i] ?? 5))
                      .join(' ')}
                  </span>
                )}
                {system === 'mandarin' &&
                  !entry.spoken &&
                  tones.some((tone, i) => tone !== entry.tones[i]) && (
                    <span className="small muted">
                      →{' '}
                      {entry.readings.map((reading, i) => sayAs(reading, tones[i] ?? 5)).join(' ')}
                    </span>
                  )}
                <span className="muted">{entry.gloss}</span>
              </div>

              <PracticeVoices
                text={entry.text}
                language={speech}
                reading={reading}
                sequence={sequence}
                disabled={busy}
                beforePlay={() => {
                  player.stop();
                }}
              />
              <div className="row wrap sound-controls">
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!canListen || busy}
                  onClick={() => {
                    listen(entry.text, reading, 0.8);
                  }}
                >
                  {t.tones.listen}
                </button>
                {busy ? (
                  <button type="button" className="btn" onClick={recorder.stop}>
                    {t.tones.stop}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      player.stop();
                      voice.stop();
                      setResult(null);
                      setHeardNothing(false);
                      setRecording(null);
                      recorder.start();
                    }}
                  >
                    {result || heardNothing ? t.tones.again : t.tones.record}
                  </button>
                )}
                {(result || heardNothing) && !busy && (
                  <button type="button" className="btn ghost" onClick={next}>
                    {t.tones.next}
                  </button>
                )}
              </div>
              <PitchChart
                system={system}
                syllables={chartSyllables}
                live={live}
                label={t.tones.chart(chartSyllables.length)}
              />
              <div className="legend">
                <span className="legend-item">
                  <span className="line-key dashed" aria-hidden="true" />{' '}
                  <Hint
                    title={t.tones.target}
                    body={
                      locale === 'en'
                        ? 'The dashed line shows the tone shape. 1 is low in your range and 5 is high.'
                        : locale === 'zh-Hans'
                          ? '虚线表示目标声调。1 是最低音，5 是最高音。'
                          : '虛線表示目標聲調。1 是最低音，5 是最高音。'
                    }
                  />
                </span>
                <span className="legend-item">
                  <span className="line-key solid" aria-hidden="true" />{' '}
                  <Hint
                    title={t.tones.yours}
                    body={
                      locale === 'en'
                        ? 'The solid line follows your voice. Gaps mean no clear pitch was detected.'
                        : locale === 'zh-Hans'
                          ? '实线是你的音高，空白处没有检测到清晰音高。'
                          : '實線是你的音高，空白處沒有偵測到清晰音高。'
                    }
                  />
                </span>
              </div>

              {!canListen && <p className="muted small">{t.tones.noVoice}</p>}
              {busy && (
                <p className="row tight" role="status">
                  {recorder.state === 'starting' ? t.tones.starting : t.tones.recording}
                  <LevelMeter level={recorder.level} />
                </p>
              )}
              <MicNote recorder={recorder} t={t} />
              {heardNothing && <p className="notice">{t.tones.heardNothing}</p>}
              {result && (
                <div className="stack tight" role="status">
                  <strong>
                    {result.score === 1
                      ? t.tones.allRight
                      : t.tones.someRight(
                          result.syllables.filter((syllable) => syllable.right).length,
                          result.syllables.length,
                        )}
                  </strong>
                  <ul className="tone-results">
                    {result.syllables.map((syllable, i) => (
                      <li key={i} className={syllable.right ? 'right' : 'wrong'}>
                        <span className="mono-label">{entry.readings[i]}</span>{' '}
                        {syllable.expected === 0 || syllable.expected === 5
                          ? t.tones.neutral
                          : syllable.right
                            ? `${t.tones.toneName(syllable.expected)} ✓`
                            : syllable.heard === null
                              ? t.tones.heardNothing
                              : `${t.tones.expected(syllable.expected)}, ${t.tones.heardAs(syllable.heard)}`}
                      </li>
                    ))}
                  </ul>
                  {result.guessed && <p className="muted small">{t.tones.guessedRange}</p>}
                  {notice !== '' && <p className="muted small">{notice}</p>}
                </div>
              )}
              {recording && !busy && <FrequencyView {...recording} player={player} />}
            </section>
          )
        )}
      </div>
      <RangeCard system={system} />
      <p className="muted small">{t.tones.privacy}</p>
    </main>
  );
}
