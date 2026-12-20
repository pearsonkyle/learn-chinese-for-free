import { ReadingLine } from '../translator/ReadingLine';
import { practiceReading, courseJyutping } from './practicePrompt';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useId, useMemo, useRef, useState, type JSX } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { mediaFor, useAi } from '../../ai/config';
import { checkFound } from '../../ai/facts';
import { AttachError, prepareAttachment, type AttachProblem } from '../../ai/media';
import { useAiMessages } from '../../ai/messages';
import type { Attachment } from '../../ai/types';
import { db } from '../../data/db';
import { noteDiagrams } from '../../data/notes';
import { useLocale, useMessages } from '../../i18n/context';
import { useSettings } from '../../app/settings';
import { SpeakerGlyph } from '../../design/SpeakerGlyph';
import { VoiceProvider } from '../words/voice';
import { Mo } from '../talk/Mo';
import { useMo } from '../talk/useMo';
import { DiagramView } from '../notes/DiagramView';
import '../notes/notes.css';
import { useDictionary, valueOf } from '../words/useContent';
import { WordsProvider } from '../words/WordsProvider';
import { useAssistantMessages } from './messages';
import { canCompare } from '../words/practiceAudio';
import { PracticeVoices } from '../words/PracticeVoices';
import { Playground } from './Playground';
import { PracticeCard } from './PracticeCard';
import { ReplyText } from './ReplyText';
import { type AssistantItem, useAssistant } from './store';
import { useAssistantUi } from './ui';
import './assistant.css';

const NARROW = 720;

function PaperclipIcon(): JSX.Element {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
    </svg>
  );
}

/** A picture's thumbnail or a clip's player, from the prepared bytes. */
function AttachmentView({ attachment }: { attachment: Attachment }): JSX.Element {
  const t = useAssistantMessages();
  const url = useMemo(
    () => URL.createObjectURL(new Blob([attachment.data], { type: attachment.mime })),
    [attachment],
  );
  useEffect(
    () => () => {
      URL.revokeObjectURL(url);
    },
    [url],
  );
  return attachment.kind === 'image' ? (
    <img className="assistant-thumb" src={url} alt={attachment.name} />
  ) : (
    <span className="assistant-clip">
      <audio controls preload="none" src={url} aria-label={attachment.name} />
      <span className="muted small">
        {attachment.name}
        {attachment.seconds ? ` · ${t.attach.seconds(attachment.seconds.toFixed(1))}` : ''}
      </span>
    </span>
  );
}

/** The diagrams of a note the helper just saved, drawn in the chat. */
function NoteDiagrams({ id }: { id: string }): JSX.Element | null {
  const note = useLiveQuery(() => db().notes.get(id), [id]);
  if (!note) {
    return null;
  }
  return (
    <div className="stack tight">
      {noteDiagrams(note).map((diagram, index) => (
        <DiagramView key={`${diagram.type}${String(index)}`} diagram={diagram} />
      ))}
    </div>
  );
}

function ActionItem({ item }: { item: Extract<AssistantItem, { kind: 'action' }> }): JSX.Element {
  const t = useAssistantMessages();
  const undo = useAssistant((state) => state.undo);
  const enabled = useAi((state) => state.playground);
  const { action } = item;
  if (action.kind === 'practice') {
    return <PracticeCard practice={action.practice} />;
  }
  if (action.kind === 'playground') {
    return enabled ? (
      <Playground title={action.title} html={action.html} />
    ) : (
      <span>{action.title}</span>
    );
  }
  const text =
    action.kind === 'navigated'
      ? t.actions.navigated(action.path)
      : action.kind === 'added'
        ? action.words.length > 0
          ? t.actions.added(action.words.join('、'))
          : t.actions.addedNone
        : t.actions.note(action.title);
  return (
    <div className="stack tight">
      <div className="assistant-action">
        <span>{text}</span>
        {action.kind === 'note' && !item.undone && (
          <Link className="tap-link" to={`/notes#${action.noteId}`}>
            {t.openNote}
          </Link>
        )}
        {item.undo &&
          (item.undone ? (
            <span className="muted small">{t.undone}</span>
          ) : (
            <button
              type="button"
              className="btn ghost small-btn"
              onClick={() => void undo(item.id)}
            >
              {t.undo}
            </button>
          ))}
      </div>
      {action.kind === 'note' && !item.undone && <NoteDiagrams id={action.noteId} />}
    </div>
  );
}

/** Read Chinese examples without spelling out the adjacent pinyin and Markdown. */
type Companion = ReturnType<typeof useMo>;
function ReplyVoice({
  text,
  mo,
  requested,
}: {
  text: string;
  mo: Companion;
  requested: 'mandarin' | 'cantonese' | undefined;
}): JSX.Element | null {
  const { voice } = mo;
  const t = useMessages();
  const track = useSettings((settings) => settings.track);
  const examples = text.match(/[0-9]*\p{Script=Han}+(?:[0-9，、！？。]+\p{Script=Han}+)*/gu);
  const language = examples
    ? (requested ?? (track === 'cantonese' ? 'cantonese' : 'mandarin'))
    : 'en';
  const spoken = examples?.join('。') ?? text.replace(/[*_`#]/gu, '').trim();

  if (
    spoken &&
    language === 'mandarin' &&
    spoken.length <= 24 &&
    canCompare(spoken, undefined, voice.castReady)
  )
    return <PracticeVoices text={spoken} beforePlay={mo.clearTrack} />;
  if (!spoken || !voice.canSpeak(language, spoken)) return null;

  return (
    <div className="row">
      <button
        type="button"
        className="btn ghost small-btn"
        onClick={() => {
          mo.speak(spoken, language);
        }}
      >
        <SpeakerGlyph />
        {t.readThisAloud} · {t.voiceLanguages[language]}
      </button>
    </div>
  );
}

function ReplyItem({
  item,
  mo,
}: {
  mo: Companion;
  item: Extract<AssistantItem, { kind: 'reply' }>;
}): JSX.Element {
  const t = useAssistantMessages();
  const dictionary = valueOf(useDictionary());
  const toneColours = useSettings((s) => s.toneColours);
  const track = useSettings((s) => s.track);
  const cantonese = (item.practiceLanguage ?? track) === 'cantonese';
  const reading = cantonese
    ? courseJyutping(item.text)
    : (item.practiceLanguage || item.text.length <= 120) && dictionary
      ? practiceReading(item.text, dictionary)
      : [];
  const check = item.check;
  return (
    <div className="assistant-reply">
      <ReplyText text={item.text} dictionary={dictionary} />
      {reading.length > 0 && (
        <ReadingLine
          words={reading}
          kind={cantonese ? 'jyutping' : 'pinyin'}
          toneColours={toneColours}
          label={cantonese ? 'Jyutping' : 'Pinyin'}
        />
      )}
      <ReplyVoice text={item.text} mo={mo} requested={item.practiceLanguage} />
      {check && checkFound(check) && (
        <div className="assistant-check" role="note">
          <ul>
            {check.readings.map((slip) => (
              <li key={`${slip.text}${slip.said}`}>
                {t.reading(slip.text, slip.said, slip.expected)}
              </li>
            ))}
            {check.guesses.length > 0 && <li>{t.guesses(check.guesses.join('、'))}</li>}
            {check.notWords.length > 0 && <li>{t.notWords(check.notWords.join('、'))}</li>}
            {check.numbers.length > 0 && <li>{t.numbers(check.numbers.join('; '))}</li>}
          </ul>
        </div>
      )}
      {item.aboutMedia && <span className="muted small">{t.attach.caution}</span>}
      <span className="muted small">
        {item.fallback ? `${t.fromTools} · ` : ''}
        {t.answeredBy(item.label, item.seconds.toFixed(1))}
        {check && !checkFound(check) && /\p{Script=Han}/u.test(item.text) ? ` · ${t.checked}` : ''}
      </span>
    </div>
  );
}

/** The helper's chat: a side panel on wide screens, a sheet on phones. */
export default function AssistantPanel(): JSX.Element {
  return (
    <VoiceProvider>
      <PanelContent />
    </VoiceProvider>
  );
}

function PanelContent(): JSX.Element {
  const mo = useMo();
  const { voice } = mo;
  const t = useAssistantMessages();
  const { errors, readingPrompt } = useAiMessages();
  const locale = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const path = useRef(location.pathname);
  useEffect(() => {
    path.current = location.pathname;
  }, [location.pathname]);
  const assistant = useAssistant();
  const media = mediaFor(useAi());
  const prefill = useAssistantUi((state) => state.prefill);
  const [inputText, setText] = useState('');
  const text = prefill?.text ?? inputText;
  const clearDraft = () => {
    setText('');
    useAssistantUi.setState({ prefill: null });
  };
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [attachProblem, setAttachProblem] = useState<AttachProblem | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const inputId = useId();
  const titleId = useId();
  const input = useRef<HTMLTextAreaElement | null>(null);
  const log = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        useAssistantUi.getState().setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Items there when the panel opened; only a page opened since then closes it.
  const seen = useRef(assistant.items.length);
  useEffect(() => {
    const box = log.current;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
    const fresh = assistant.items.slice(seen.current);
    seen.current = assistant.items.length;
    // On a phone the panel covers the page: get out of the way of a page the helper opened.
    if (
      window.innerWidth < NARROW &&
      fresh.some((item) => item.kind === 'action' && item.action.kind === 'navigated')
    ) {
      useAssistantUi.getState().setOpen(false);
    }
  }, [assistant.items, assistant.draft]);

  function send(typed: string): void {
    const question =
      typed.trim() === '' && attachment ? t.attach.defaultQuestion[attachment.kind] : typed;
    clearDraft();
    setAttachment(null);
    setAttachProblem(null);
    void assistant.send(
      question,
      {
        navigate: (to) => {
          void navigate(to);
        },
        currentPath: () => path.current,
        locale,
      },
      attachment ? [attachment] : [],
      prefill?.task,
    );
  }

  async function pick(file: File | undefined): Promise<void> {
    if (!file) {
      return;
    }
    setPreparing(true);
    setAttachProblem(null);
    try {
      setAttachment(await prepareAttachment(file, media));
    } catch (error) {
      setAttachProblem(error instanceof AttachError ? error.problem : 'unreadable');
    } finally {
      setPreparing(false);
    }
  }

  const accept = media.map((kind) => `${kind}/*`).join(',');
  const kinds = media.length > 1 ? t.attach.kinds.both : media[0] ? t.attach.kinds[media[0]] : '';

  return (
    <WordsProvider>
      <aside className="assistant-panel" aria-labelledby={titleId}>
        <header className="assistant-head">
          <Mo track={mo.track} />
          <h2>
            {locale === 'en' ? 'Mo' : '小墨'} · <span id={titleId}>{t.title}</span>
          </h2>
          {voice.speaking && (
            <button type="button" className="btn ghost small-btn" onClick={voice.stop}>
              <SpeakerGlyph />
              {t.stop}
            </button>
          )}
          <div className="row tight">
            <Link className="btn ghost small-btn" to="/me/ai" title={t.settings}>
              ⚙<span className="visually-hidden">{t.settings}</span>
            </Link>
            <button
              type="button"
              className="btn ghost small-btn"
              disabled={assistant.items.length === 0 && !assistant.busy}
              onClick={() => {
                voice.stop();
                clearDraft();
                assistant.clear();
              }}
            >
              {t.clear}
            </button>
            <button
              type="button"
              className="btn ghost small-btn"
              aria-label={t.close}
              onClick={() => {
                useAssistantUi.getState().setOpen(false);
              }}
            >
              ✕
            </button>
          </div>
        </header>
        <div className="assistant-log" ref={log} aria-live="polite">
          {assistant.items.length === 0 && !assistant.busy && (
            <div className="stack">
              <p className="muted">{t.intro}</p>
              <div className="assistant-suggestions">
                {t.suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="pill"
                    onClick={() => {
                      send(suggestion);
                    }}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
          {assistant.items.map((item) => {
            switch (item.kind) {
              case 'user':
                return (
                  <div key={item.id} className="assistant-user">
                    {item.attachments?.map((attached, index) => (
                      <AttachmentView key={String(index)} attachment={attached} />
                    ))}
                    <p>{item.text}</p>
                  </div>
                );
              case 'reply':
                return <ReplyItem key={item.id} item={item} mo={mo} />;
              case 'action':
                return <ActionItem key={item.id} item={item} />;
              case 'error':
                return (
                  <div key={item.id} className="assistant-error" role="alert">
                    <p>
                      {item.error === 'repetition'
                        ? locale === 'en'
                          ? 'Mo started repeating a phrase, so the reply stopped. Try asking in a different way.'
                          : locale === 'zh-Hans'
                            ? '小墨开始重复同一句话，已停止回答。请换个方式提问。'
                            : '小墨開始重複同一句話，已停止回答。請換個方式提問。'
                        : errors[item.error]}
                    </p>
                    {item.detail && item.error === 'server' && (
                      <p className="muted small">{item.detail}</p>
                    )}
                    <Link className="tap-link" to="/me/ai">
                      {t.settings}
                    </Link>
                  </div>
                );
              default:
                return null;
            }
          })}
          {assistant.busy && (
            <div className="assistant-reply assistant-draft">
              {assistant.draft ? (
                <ReplyText text={assistant.draft} dictionary={null} />
              ) : (
                <span className="muted">
                  {assistant.promptProgress === null
                    ? t.working
                    : readingPrompt(assistant.promptProgress)}
                </span>
              )}
            </div>
          )}
        </div>
        <form
          className="assistant-form"
          onSubmit={(event) => {
            event.preventDefault();
            if ((text.trim() !== '' || attachment) && !preparing) {
              send(text);
            }
          }}
        >
          {(attachment !== null || preparing || attachProblem !== null) && (
            <div className="assistant-attached">
              {attachment && (
                <>
                  <AttachmentView attachment={attachment} />
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    aria-label={t.attach.remove(attachment.name)}
                    onClick={() => {
                      setAttachment(null);
                    }}
                  >
                    ✕
                  </button>
                </>
              )}
              {preparing && <span className="muted small">{t.attach.preparing}</span>}
              {attachProblem && (
                <span className="small" role="alert">
                  {t.attach.problems[attachProblem]}
                </span>
              )}
            </div>
          )}
          {media.length > 0 && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={accept}
                hidden
                data-testid="assistant-file"
                onChange={(event) => {
                  void pick(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                className="btn ghost assistant-attach"
                title={t.attach.button(kinds)}
                aria-label={t.attach.button(kinds)}
                disabled={assistant.busy || preparing}
                onClick={() => fileInput.current?.click()}
              >
                <PaperclipIcon />
              </button>
            </>
          )}
          <label htmlFor={inputId} className="visually-hidden">
            {t.placeholder}
          </label>
          <textarea
            id={inputId}
            ref={input}
            className="input"
            rows={2}
            maxLength={2000}
            placeholder={t.placeholder}
            value={text}
            onChange={(event) => {
              if (prefill)
                useAssistantUi.setState({ prefill: { ...prefill, text: event.target.value } });
              else setText(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if ((text.trim() !== '' || attachment) && !preparing) {
                  send(text);
                }
              }
            }}
          />
          {assistant.busy ? (
            <button
              type="button"
              className="btn"
              onClick={(event) => {
                event.preventDefault();
                assistant.stop();
              }}
            >
              {t.stop}
            </button>
          ) : (
            <button
              type="submit"
              className="btn primary"
              disabled={(text.trim() === '' && !attachment) || preparing}
            >
              {t.send}
            </button>
          )}
        </form>
      </aside>
    </WordsProvider>
  );
}
