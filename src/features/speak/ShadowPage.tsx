import { PracticeVoices } from '../words/PracticeVoices';
import { practiceRecording } from '../words/practiceAudio';
import { useMemo, useRef, useState, type JSX } from 'react';
import { useSettings } from '../../app/settings';
import type { LessonLang } from '../../content/course';
import { db } from '../../data/db';
import { saveDrill } from '../../data/drills';
import { activitySeconds } from '../../data/lessons';
import { useActivity } from '../activity/useActivity';
import { PageHeader, Pills } from '../../design/controls';
import { compareSpeech, speechChars, type ShadowResult } from '../../engines/align/align';
import { XP } from '../../engines/progress/streak';
import { clock } from '../../lib/clock';
import { COURSE } from '../learn/courseData';
import { learnTrack, useLessonText } from '../learn/useLearn';
import { RubyText } from '../words/RubyText';
import { useHongKong } from '../words/useHongKong';
import { useVoice } from '../words/voiceContext';
import { useSpeakMessages } from './messages';
import { LevelMeter, MicNote, RecogniserNote, Waveform } from './parts';
import { lineSounds, markLine, shadowGroups, soundOf } from './shadowLines';
import { useRecogniser } from './useRecogniser';
import { useRecorder } from './useRecorder';
import '../../design/learn.css';
import './speak.css';

/** Saying a line well enough earns XP, at most once per line per visit. */
const GOOD_SCORE = 0.8;

export default function ShadowPage(): JSX.Element {
  const t = useSpeakMessages();
  const settings = useSettings();
  const voice = useVoice();
  const track = learnTrack(settings.track);
  const langs: LessonLang[] =
    track === 'both' ? ['zh-Hans', 'zh-HK'] : track === 'cantonese' ? ['zh-HK'] : ['zh-Hans'];
  const [lang, setLang] = useState<LessonLang>(langs[0] ?? 'zh-Hans');
  const text = useLessonText(lang);
  const groups = useMemo(() => shadowGroups(COURSE, lang, track), [lang, track]);
  const [groupId, setGroupId] = useState('');
  const group = groups.find((candidate) => candidate.id === groupId) ?? groups[0];
  const [at, setAt] = useState(0);
  const lines = group?.lines ?? [];
  const line = lines[at];
  const toHongKong = useHongKong(text.markup !== 'zh-Hans');
  const recogniser = useRecogniser();
  const [recording, setRecording] = useState<Float32Array | null>(null);
  const [recognising, setRecognising] = useState(false);
  const [result, setResult] = useState<{ heard: string; shadow: ShadowResult } | null>(null);
  const [heardNothing, setHeardNothing] = useState(false);
  const [notice, setNotice] = useState('');
  const attempt = useRef(0);
  const rewarded = useRef(new Set<string>());
  const startedAt = useRef(clock.now());
  const activity = useActivity('speak', '');
  const tally = useRef({ answers: 0, mistakes: 0 });
  const playful = settings.experience === 'playful';

  const clear = (): void => {
    voice.stop();
    attempt.current += 1;
    setRecording(null);
    setRecognising(false);
    setResult(null);
    setHeardNothing(false);
    setNotice('');
  };

  const check = (target: string, heard: string): ShadowResult => {
    const dictionary = text.dictionary;
    return compareSpeech(target, heard, {
      targetSounds: dictionary
        ? lineSounds(target, dictionary, text.kind)
        : speechChars(target).map(() => null),
      soundOf: dictionary ? soundOf(dictionary, text.kind) : () => null,
      system: text.kind,
    });
  };

  const recorder = useRecorder({
    maxSeconds: Math.min(15, 3 + 0.6 * speechChars(line?.zh ?? '').length),
    stopAfterSilence: 1.2,
    onDone: (samples) => {
      if (!line) {
        return;
      }
      const ticket = (attempt.current += 1);
      setRecording(samples);
      setRecognising(true);
      recogniser.transcribe(samples).then(
        (heard) => {
          if (ticket !== attempt.current) {
            return;
          }
          setRecognising(false);
          if (speechChars(heard).length === 0) {
            setHeardNothing(true);
            setResult(null);
            return;
          }
          const shadow = check(line.zh, heard);
          setHeardNothing(false);
          setResult({ heard, shadow });
          const now = clock.now();
          const good = shadow.score >= GOOD_SCORE && !rewarded.current.has(line.zh);
          tally.current = {
            answers: tally.current.answers + 1,
            mistakes: tally.current.mistakes + (shadow.score >= GOOD_SCORE ? 0 : 1),
          };
          activity.finish(tally.current);
          if (good) {
            rewarded.current.add(line.zh);
          }
          const xp = good ? XP.exercise : 0;
          void saveDrill(db(), {
            id: 'shadowing',
            score: Math.round(shadow.score * 100),
            xp,
            seconds: activitySeconds(startedAt.current, now),
            goal: playful ? settings.dailyGoal : 0,
            now,
          }).then(
            () => {
              if (ticket === attempt.current) {
                setNotice(playful && xp > 0 ? t.shadow.saved(xp) : '');
              }
            },
            () => undefined,
          );
          startedAt.current = now;
        },
        () => {
          if (ticket === attempt.current) {
            setRecognising(false);
            setHeardNothing(true);
          }
        },
      );
    },
  });
  const busy = recorder.state === 'starting' || recorder.state === 'recording';
  const canRecord = recogniser.status === 'ready' && !recognising;
  const canListen = line !== undefined && voice.canSpeak(text.voice, line.zh);
  const listen = (rate: number): void => {
    if (!line) return;
    const sample = text.voice === 'mandarin' ? practiceRecording(line.zh) : undefined;
    voice.speak(line.zh, text.voice, rate, undefined, undefined, undefined, 1, undefined, sample);
  };

  const go = (next: number): void => {
    clear();
    setAt(next);
  };

  return (
    <main className="page narrow speak-page">
      <PageHeader title={t.shadow.title} lead={t.shadow.lead} />
      {langs.length > 1 && (
        <Pills
          label={t.tones.language}
          value={lang}
          options={[
            { value: 'zh-Hans' as const, label: t.tones.mandarin },
            { value: 'zh-HK' as const, label: t.tones.cantonese },
          ]}
          onChange={(value) => {
            clear();
            setLang(value);
            setGroupId('');
            setAt(0);
          }}
        />
      )}
      {groups.length > 0 && (
        <label className="stack tight">
          <span className="field-label">{t.shadow.lines}</span>
          <select
            className="input"
            value={group?.id ?? ''}
            disabled={busy || recognising}
            onChange={(event) => {
              clear();
              setGroupId(event.target.value);
              setAt(0);
            }}
          >
            {groups.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title} · {option.zh}
              </option>
            ))}
          </select>
        </label>
      )}

      <RecogniserNote recogniser={recogniser} />

      {line && (
        <section className="panel stack" aria-labelledby="shadow-line">
          <span className="mono-label" id="shadow-line">
            {t.shadow.line(at + 1, lines.length)}
          </span>
          <div className="shadow-line" lang={text.markup}>
            {text.dictionary ? (
              <RubyText
                text={text.display(line.zh)}
                dictionary={text.dictionary}
                source="shadowing"
                readingsVisible
                translation={line.en}
                lang={text.markup}
                kind={text.kind}
              />
            ) : (
              text.display(line.zh)
            )}
          </div>
          <details className="plain">
            <summary>{t.shadow.translation}</summary>
            <p>{line.en}</p>
          </details>

          <PracticeVoices text={line.zh} language={text.voice} disabled={busy || recognising} />
          <div className="row wrap">
            <button
              type="button"
              className="btn ghost"
              disabled={!canListen || busy || recognising}
              onClick={() => {
                listen(1);
              }}
            >
              {t.shadow.listen}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={!canListen || busy || recognising}
              onClick={() => {
                listen(0.6);
              }}
            >
              {t.shadow.slow}
            </button>
            {busy ? (
              <button type="button" className="btn" onClick={recorder.stop}>
                {t.shadow.stop}
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={!canRecord}
                onClick={() => {
                  clear();
                  recorder.start();
                }}
              >
                {result || heardNothing ? t.shadow.again : t.shadow.record}
              </button>
            )}
          </div>
          {!canListen && <p className="muted small">{t.tones.noVoice}</p>}
          {busy && (
            <p className="row tight" role="status">
              {recorder.state === 'starting' ? t.tones.starting : t.tones.recording}
              <LevelMeter level={recorder.level} />
            </p>
          )}
          <MicNote recorder={recorder} t={t} />
          {recording && !busy && <Waveform samples={recording} label={t.shadow.waveform} />}
          {recognising && (
            <p className="muted" role="status">
              {t.shadow.recognising}
            </p>
          )}
          {heardNothing && <p className="notice">{t.shadow.heardNothing}</p>}
          {result && (
            <div className="stack tight" role="status">
              <strong>{t.shadow.score(Math.round(result.shadow.score * 100))}</strong>
              <p className="shadow-line" lang={text.markup}>
                {markLine(line.zh, text.display(line.zh), result.shadow.chars).map((mark, i) =>
                  mark.result ? (
                    <span key={i} className={`shadow-char ${mark.result.status}`}>
                      {mark.shown}
                    </span>
                  ) : (
                    <span key={i}>{mark.shown}</span>
                  ),
                )}
              </p>
              <ul className="chart-legend">
                <li>
                  <span className="shadow-char right" aria-hidden="true">
                    字
                  </span>{' '}
                  {t.shadow.legendRight}
                </li>
                <li>
                  <span className="shadow-char different" aria-hidden="true">
                    字
                  </span>{' '}
                  {t.shadow.legendDifferent}
                </li>
                <li>
                  <span className="shadow-char missing" aria-hidden="true">
                    字
                  </span>{' '}
                  {t.shadow.legendMissing}
                </li>
              </ul>
              <p>
                <span className="mono-label">{t.shadow.heard}</span>{' '}
                <span lang={text.markup}>
                  {(toHongKong ?? ((same: string) => same))(result.heard)}
                </span>
              </p>
              <ul className="shadow-notes">
                {result.shadow.chars.map((char, i) =>
                  char.status === 'right' ? null : (
                    <li key={i}>
                      <span lang={text.markup}>{text.display(char.char)}</span>:{' '}
                      {char.status === 'missing'
                        ? t.shadow.legendMissing
                        : `${t.shadow.heardInstead(char.heard ?? '')}${
                            char.difference ? ` (${t.shadow.differences[char.difference]})` : ''
                          }`}
                    </li>
                  ),
                )}
                {result.shadow.extra.length > 0 && (
                  <li>{t.shadow.extra(result.shadow.extra.join(''))}</li>
                )}
              </ul>
              {notice !== '' && <p className="muted small">{notice}</p>}
            </div>
          )}

          <div className="row wrap">
            <button
              type="button"
              className="btn ghost"
              disabled={at === 0 || busy || recognising}
              onClick={() => {
                go(at - 1);
              }}
            >
              {t.shadow.previous}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={at >= lines.length - 1 || busy || recognising}
              onClick={() => {
                go(at + 1);
              }}
            >
              {t.shadow.next}
            </button>
          </div>
        </section>
      )}
      <p className="muted small">{t.shadow.honest}</p>
      <p className="muted small">{t.shadow.privacy}</p>
    </main>
  );
}
