import { PracticeVoices } from '../words/PracticeVoices';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { Link } from 'react-router';
import { aiConfigOf, aiReady, conversationHistoryTarget, useAi } from '../../ai/config';
import { estimateTokens, fitHistory } from '../../ai/conversation';
import {
  freeTalkPrompt,
  moGreeting,
  moRecording,
  moResponse,
  newWords,
  parseFreeReply,
  TOPICS,
  type FreeReply,
  type Topic,
} from '../../ai/freeTalk';
import { useAiMessages } from '../../ai/messages';
import { providerFor } from '../../ai/providers';
import { AiError, type AiErrorKind, type ChatMessage } from '../../ai/types';
import { useSettings } from '../../app/settings';
import { db } from '../../data/db';
import { addToReview } from '../../data/review';
import { PageHeader, PillField } from '../../design/controls';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import type { Dictionary } from '../../engines/dictionary/dictionary';
import { plainGloss } from '../../engines/lesson/placement';
import { markedWord } from '../../engines/romanise/pinyin';
import { isKnownCard } from '../../engines/srs/cards';
import { RubyText } from '../words/RubyText';
import { useDictionary, valueOf } from '../words/useContent';
import { LiveMic } from './LiveMic';
import { Mo } from './Mo';
import { useMo } from './useMo';
import { useLocale } from '../../i18n/context';
import { useRecorder } from '../speak/useRecorder';
import { useRecogniser } from '../speak/useRecogniser';
import { useSpeakMessages } from '../speak/messages';
import { MicNote, RecogniserNote, LevelMeter } from '../speak/parts';
import { useTalkMessages } from './messages';
import '../../design/learn.css';
import './talk.css';

type Turn =
  | { id: number; who: 'you'; text: string }
  | { id: number; who: 'them'; reply: FreeReply; label: string };

/** Asked of the model to open the conversation; not shown to the learner. */
const OPENING = 'Start the conversation: greet me and ask one simple question.';

function NewWords({
  text,
  dictionary,
  known,
}: {
  text: string;
  dictionary: Dictionary;
  known: ReadonlySet<string>;
}): JSX.Element | null {
  const t = useTalkMessages().free;
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const words = useMemo(() => newWords(text, dictionary, known), [text, dictionary, known]);
  if (words.length === 0) {
    return null;
  }
  return (
    <details className="free-new">
      <summary className="tap-link">
        <span className="mono-label">{t.newWords}</span> <span> ({words.length})</span>
      </summary>
      <ul className="free-new-list">
        {words.map(({ word, entry }) => (
          <li key={word} className="row tight wrap">
            <span className="hz" lang="zh-Hans">
              {word}
            </span>
            <span className="mono-label">{markedWord(entry.pinyin)}</span>
            <span className="small">
              {plainGloss(entry.definitions) ?? entry.definitions[0] ?? ''}
            </span>
            <button
              type="button"
              className="btn ghost small-btn"
              disabled={added.has(word)}
              onClick={() => {
                void addToReview(
                  db(),
                  [{ word, lang: 'zh-Hans', decks: ['saved'] }],
                  Date.now(),
                ).then(() => {
                  setAdded((now) => new Set([...now, word]));
                });
              }}
            >
              {added.has(word) ? t.added : t.add}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function TheirTurn({
  recording,
  mo,
  turn,
  dictionary,
  known,
}: {
  recording: boolean;
  mo: ReturnType<typeof useMo>;
  turn: Extract<Turn, { who: 'them' }>;
  dictionary: Dictionary | null;
  known: ReadonlySet<string>;
}): JSX.Element {
  const t = useTalkMessages().free;
  const { voice } = mo;
  const [english, setEnglish] = useState(false);
  const { reply } = turn;
  const example = reply.zh.replace(/[。！？.!?]+$/u, '').trim();
  return (
    <li className="free-turn them stack tight">
      <div className="row tight free-line">
        {dictionary ? (
          <RubyText
            text={reply.zh}
            dictionary={dictionary}
            source="talk"
            lang="zh-Hans"
            translation={reply.en || undefined}
          />
        ) : (
          <span className="hz" lang="zh-Hans">
            {reply.zh}
          </span>
        )}
      </div>
      <div className="row tight wrap">
        <button
          type="button"
          className="btn speak-btn"
          aria-label={t.from(turn.label)}
          title={t.from(turn.label)}
          disabled={recording || (!moRecording(reply.zh) && !voice.canSpeak('mandarin'))}
          onClick={() => {
            mo.speak(reply.zh);
          }}
        >
          <SpeakerGlyph />
        </button>
        {reply.en && (
          <button
            type="button"
            className="btn ghost small-btn"
            aria-expanded={english}
            onClick={() => {
              setEnglish((now) => !now);
            }}
          >
            {english ? t.hideEnglish : t.showEnglish}
          </button>
        )}
      </div>
      {english && <p className="muted">{reply.en}</p>}
      {reply.fix && (
        <div className="free-fix">
          <span className="small">{t.fix}</span>{' '}
          {dictionary ? (
            <RubyText text={reply.fix} dictionary={dictionary} source="talk" lang="zh-Hans" />
          ) : (
            <span className="hz">{reply.fix}</span>
          )}
        </div>
      )}
      {example.length <= 24 && (
        <PracticeVoices text={example} beforePlay={mo.clearTrack} disabled={recording} />
      )}
      {dictionary && <NewWords text={reply.zh} dictionary={dictionary} known={known} />}
    </li>
  );
}

/** Capture stays on-device. The learner can edit the transcript before sending it. */
function Dictate({
  disabled,
  onText,
  onRecording,
}: {
  disabled: boolean;
  onText: (text: string) => void;
  onRecording: (active: boolean) => void;
}): JSX.Element {
  const recogniser = useRecogniser();
  const t = useTalkMessages().talk;
  const messages = useSpeakMessages();
  const [working, setWorking] = useState(false);
  const [missed, setMissed] = useState(false);
  const recorder = useRecorder({
    maxSeconds: 12,
    stopAfterSilence: 1.2,
    onDone: (samples) => {
      setWorking(true);
      void recogniser
        .transcribe(samples)
        .then(
          (heard) => {
            if (heard.trim()) onText(heard.trim());
            else setMissed(true);
          },
          () => {
            setMissed(true);
          },
        )
        .finally(() => {
          setWorking(false);
        });
    },
  });
  const active = recorder.state === 'starting' || recorder.state === 'recording';
  useEffect(() => {
    onRecording(active || working);
  }, [active, working, onRecording]);
  return (
    <>
      <RecogniserNote recogniser={recogniser} />
      {recogniser.status === 'ready' && (
        <button
          type="button"
          className="btn"
          disabled={disabled || working || recorder.state === 'starting'}
          onClick={() => {
            if (active) recorder.stop();
            else {
              setMissed(false);
              recorder.start();
            }
          }}
        >
          {active ? t.stop : working ? '…' : t.speak}
        </button>
      )}
      {active && <LevelMeter level={recorder.level} />}
      <MicNote t={messages} recorder={recorder} />
      {missed && <span role="status">{t.heardNothing}</span>}
    </>
  );
}

/** Talk → Chat freely: an open conversation with the learner's own model. */
export default function FreeTalkPage(): JSX.Element {
  const t = useTalkMessages().free;
  const { errors, readingPrompt } = useAiMessages();
  const ai = useAi();
  const mo = useMo();
  const locale = useLocale();
  const [auto, setAuto] = useState(true);
  const [live, setLive] = useState(false);
  const [mic, setMic] = useState(false);
  const latest = useRef<HTMLOListElement>(null);
  const [recording, setRecording] = useState(false);
  const canSpeak = mo.voice.canSpeak('mandarin');
  const settings = useSettings();
  const dictionary = valueOf(useDictionary());
  const cards = useLiveQuery(() => db().cards.toArray());
  const known = useMemo(
    () => new Set((cards ?? []).filter(isKnownCard).map((card) => card.word)),
    [cards],
  );
  const [topic, setTopic] = useState<Topic>('free');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [promptProgress, setPromptProgress] = useState<number | null>(null);
  const waiting = promptProgress === null ? t.thinking : readingPrompt(promptProgress);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<AiErrorKind | 'empty' | null>(null);
  const controller = useRef<AbortController | null>(null);
  const counter = useRef(0);
  const inputId = useId();

  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const last = latest.current?.lastElementChild;
    if (typeof last?.scrollIntoView === 'function') last.scrollIntoView({ block: 'start' });
  }, [turns]);
  async function say(message: string, shown: boolean): Promise<void> {
    if (busy || message.trim() === '') {
      return;
    }
    mo.voice.stop();
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    const { signal } = request;
    const asked: ChatMessage = { role: 'user', content: message.trim() };
    if (shown) {
      const id = ++counter.current;
      setTurns((now) => [...now, { id, who: 'you', text: message.trim() }]);
    }
    const local =
      ai.provider === 'browser'
        ? shown
          ? moResponse(message, settings.script)
          : moGreeting(topic, settings.script)
        : null;
    if (local) {
      if (auto) mo.speak(local.zh);
      setProblem(null);
      const id = ++counter.current;
      setHistory((now) => [
        ...now,
        asked,
        { role: 'assistant', content: local.zh + '\nEN: ' + local.en },
      ]);
      setTurns((now) => [...now, { id, who: 'them', reply: local, label: mo.name }]);
      return;
    }
    let replied = false;
    setDraft('');
    setPromptProgress(null);
    setBusy(true);
    setProblem(null);
    try {
      const store = useAi.getState();
      const config = aiConfigOf(store);
      const provider = await providerFor(config, store.apiKey, undefined, (progress) => {
        if (controller.current === request && !signal.aborted) setPromptProgress(progress);
      });
      const words = dictionary
        ? [...known].sort((a, b) => dictionary.frequency(b) - dictionary.frequency(a))
        : [...known];
      const system = freeTalkPrompt({
        knownWords: words,
        script: settings.script,
        topic,
        compact: config.provider === 'browser',
      });
      const maxTokens = config.thinking ? 768 : 300;
      const prefixTokens = estimateTokens(system) + 128;
      const budget = config.context - prefixTokens - maxTokens;
      const preferredBudget = Math.max(
        0,
        Math.min(budget, conversationHistoryTarget(config) - prefixTokens),
      );
      let voiced = '';
      const result = await provider.chat({
        messages: [
          { role: 'system', content: system },
          ...fitHistory([...history, asked], budget, preferredBudget),
        ],
        temperature: 0.35,
        // A thinking model needs room to think before it answers.
        maxTokens,
        signal,
        onText: (partial) => {
          if (signal.aborted) return;
          const zh = parseFreeReply(partial, null).zh;
          setDraft(zh);
          // A complete Chinese line can play while the translation is still arriving.
          if (
            !voiced &&
            auto &&
            canSpeak &&
            /[。？！!?]$/u.test(zh) &&
            /\n\s*EN[:：]/i.test(partial)
          ) {
            voiced = zh;
            mo.speak(zh);
          }
        },
      });
      if (signal.aborted) return;
      const reply = parseFreeReply(result.content, dictionary, shown ? message : '');
      if (!reply.zh) {
        setLive(false);
        setProblem('empty');
        return;
      }
      if (auto && !voiced && (canSpeak || moRecording(reply.zh))) mo.speak(reply.zh);
      counter.current += 1;
      replied = true;
      setHistory((now) => [...now, asked, { role: 'assistant', content: result.content }]);
      setTurns((now) => [
        ...now,
        { id: counter.current, who: 'them', reply, label: provider.label },
      ]);
    } catch (error) {
      const kind: AiErrorKind = error instanceof AiError ? error.kind : 'server';
      if (!signal.aborted && kind !== 'aborted') {
        setLive(false);
        setProblem(kind);
      }
    } finally {
      if (controller.current === request) {
        if (shown && !replied) {
          setText((old) => old || message);
          setTurns((now) => now.slice(0, -1));
        }
        setBusy(false);
        setPromptProgress(null);
      }
    }
  }

  const stopVoice = mo.voice.stop;
  function endLive() {
    setLive(false);
    setRecording(false);
    stopVoice();
    controller.current?.abort();
  }
  useEffect(() => {
    if (!live) return;
    const leave = () => {
      if (document.hidden) {
        setLive(false);
        setRecording(false);
        stopVoice();
        controller.current?.abort();
      }
    };
    document.addEventListener('visibilitychange', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
    };
  }, [live, stopVoice]);

  useEffect(() => {
    if (recording) stopVoice();
  }, [recording, stopVoice]);
  const ready = aiReady(ai);
  const liveButton = ready && ai.provider === 'browser' && !live && (
    <button
      type="button"
      className="btn"
      title={t.liveHelp}
      disabled={busy || recording || !!text.trim()}
      onClick={() => {
        setMic(false);
        setProblem(null);
        setLive(true);
        if (!turns.length) void say(OPENING, false);
      }}
    >
      {t.live}
    </button>
  );
  return (
    <main className="page narrow free-talk-page">
      <div className="back-link row wrap" style={{ justifyContent: 'space-between' }}>
        <Link to="/talk">← {useTalkMessages().talk.all}</Link>
        {turns.length > 0 && (
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => {
              mo.voice.stop();
              controller.current?.abort();
              controller.current = null;
              setBusy(false);
              setPromptProgress(null);
              setRecording(false);
              setLive(false);
              setMic(false);
              setText('');
              setTurns([]);
              setHistory([]);
              setProblem(null);
            }}
          >
            {t.newChat}
          </button>
        )}
      </div>
      <PageHeader title={t.title} lead={t.lead} />
      <div className="panel mo-intro" data-chat={!!turns.length}>
        <Mo track={mo.track} listening={recording} />
        <div className="stack tight">
          <strong>{mo.name}</strong>
          {!turns.length && (
            <span lang="zh-Hans" className="hz">
              小时候，我住在鱼店后面。
            </span>
          )}
          {!turns.length && locale === 'en' && (
            <span className="muted small">As a kitten I lived behind a fish shop.</span>
          )}
          <div className="row wrap">
            {!turns.length || mo.voice.speaking ? (
              <button
                type="button"
                className="btn ghost small-btn"
                disabled={recording || (busy && !mo.voice.speaking)}
                onClick={() => {
                  if (mo.voice.speaking) mo.voice.stop();
                  else
                    mo.speak(
                      '小时候，我住在鱼店后面。',
                      'mandarin',
                      import.meta.env.BASE_URL + 'scenes/audio/lore-mo-0.mp3',
                    );
                }}
              >
                <SpeakerGlyph />
                {mo.voice.speaking
                  ? t.stop
                  : locale === 'en'
                    ? 'Hear Mo'
                    : locale === 'zh-Hans'
                      ? '听小墨说话'
                      : '聽小墨說話'}
              </button>
            ) : null}
            {ready && (
              <label className="row tight">
                <input
                  type="checkbox"
                  checked={auto}
                  disabled={busy}
                  onChange={(e) => {
                    setAuto(e.target.checked);
                  }}
                />
                {locale === 'en'
                  ? 'Read replies aloud'
                  : locale === 'zh-Hans'
                    ? '朗读回复'
                    : '朗讀回覆'}
              </label>
            )}
          </div>
          {turns.length > 0 && liveButton}
          {ready && !canSpeak && (
            <Link to="/me/offline">
              {locale === 'en'
                ? 'Get a Mandarin voice'
                : locale === 'zh-Hans'
                  ? '下载普通话语音'
                  : '下載普通話語音'}
            </Link>
          )}
        </div>
      </div>
      {!ready ? (
        <div className="panel empty-state stack tight">
          <p>{t.setup}</p>
          <Link className="btn" to="/me/ai">
            {t.setupLink}
          </Link>
        </div>
      ) : (
        <>
          {settings.track === 'cantonese' && <p className="notice">{t.mandarinOnly}</p>}
          {turns.length === 0 ? (
            <div className="stack">
              <PillField
                label={t.topic}
                value={topic}
                options={TOPICS.map((value) => ({ value, label: t.topics[value] }))}
                onChange={setTopic}
              />
              <div className="live-start">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    if (busy) {
                      mo.voice.stop();
                      controller.current?.abort();
                    } else void say(OPENING, false);
                  }}
                >
                  {busy ? waiting + ' · ' + t.stop : t.start}
                </button>
                {liveButton}
              </div>
              {liveButton && <span className="small muted">{t.liveHelp}</span>}
            </div>
          ) : (
            <ol ref={latest} className="free-turns" aria-live="polite">
              {turns.map((turn) =>
                turn.who === 'you' ? (
                  <li key={turn.id} className="free-turn you">
                    <span className="hz" lang="zh-Hans">
                      {turn.text}
                    </span>
                  </li>
                ) : (
                  <TheirTurn
                    recording={recording}
                    mo={mo}
                    key={turn.id}
                    turn={turn}
                    dictionary={dictionary}
                    known={known}
                  />
                ),
              )}
              {busy &&
                (draft ? (
                  <li className="free-turn them hz" aria-busy="true" lang="zh">
                    {draft}
                  </li>
                ) : (
                  <li className="muted">{waiting}</li>
                ))}
            </ol>
          )}
          {problem && (
            <p className="notice" role="alert">
              {problem === 'empty' ? t.empty : errors[problem]}
            </p>
          )}
          {turns.length > 0 &&
            (live && ai.provider === 'browser' && !problem ? (
              <LiveMic
                turn={turns.length}
                busy={busy}
                speaking={mo.voice.speaking}
                onListening={setRecording}
                onEnd={endLive}
                onText={(heard) => {
                  if (useAi.getState().provider === 'browser') void say(heard, true);
                }}
              />
            ) : (
              <form
                className="free-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (recording || busy) return;
                  const message = text;
                  setText('');
                  void say(message, true);
                }}
              >
                <label htmlFor={inputId} className="visually-hidden">
                  {t.placeholder}
                </label>
                <input
                  id={inputId}
                  className="input"
                  lang="zh-Hans"
                  placeholder={t.placeholder}
                  value={text}
                  maxLength={300}
                  onChange={(event) => {
                    setText(event.target.value);
                  }}
                />
                {mic ? (
                  <Dictate
                    disabled={busy}
                    onRecording={setRecording}
                    onText={(heard) => {
                      setText((old) => (old + heard).slice(0, 300));
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      setMic(true);
                    }}
                  >
                    {locale === 'en'
                      ? 'Enable mic'
                      : locale === 'zh-Hans'
                        ? '启用麦克风'
                        : '啟用麥克風'}
                  </button>
                )}
                {busy ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={(event) => {
                      // The control becomes Submit when an abort settles during this click.
                      event.preventDefault();
                      mo.voice.stop();
                      controller.current?.abort();
                    }}
                  >
                    {t.stop}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={recording || text.trim() === ''}
                  >
                    {t.send}
                  </button>
                )}
              </form>
            ))}
        </>
      )}
    </main>
  );
}
