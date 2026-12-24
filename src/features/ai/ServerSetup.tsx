import { useId, useRef, useState, type JSX } from 'react';
import { BROWSER_MODELS } from '../../ai/browser/catalog';
import { blockedAsMixedContent, listModels, normaliseBaseUrl } from '../../ai/client';
import { SERVER_PRESETS, useAi } from '../../ai/config';
import { useAiMessages } from '../../ai/messages';
import { providerFor } from '../../ai/providers';
import { AiError, type AiErrorKind } from '../../ai/types';
import { Pills, Section, Toggle } from '../../design/controls';

type Check =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'ok'; models: string[] }
  | { state: 'error'; kind: AiErrorKind; detail: string };

type Trial =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'ok'; reply: string; seconds: number; rate: number | null }
  | { state: 'error'; kind: AiErrorKind; detail: string };

function errorOf(error: unknown): { kind: AiErrorKind; detail: string } {
  return error instanceof AiError
    ? { kind: error.kind, detail: error.message }
    : { kind: 'unreachable', detail: error instanceof Error ? error.message : '' };
}

/** Settings → AI → Your computer: the address, key, a connection test and the model. */
export function ServerSetup(): JSX.Element {
  const t = useAiMessages();
  const ai = useAi();
  const addressId = useId();
  const keyId = useId();
  const modelId = useId();
  const [address, setAddress] = useState(ai.baseUrl);
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const [trial, setTrial] = useState<Trial>({ state: 'idle' });
  const abort = useRef<AbortController | null>(null);

  const preset = SERVER_PRESETS.find((item) => item.url === ai.baseUrl)?.id ?? 'other';
  const baseUrl = normaliseBaseUrl(ai.baseUrl);
  const pageProtocol = typeof location === 'undefined' ? '' : location.protocol;
  const mixed = baseUrl !== null && blockedAsMixedContent(baseUrl, pageProtocol);

  function saveAddress(value: string): void {
    const normal = normaliseBaseUrl(value);
    setAddress(normal ?? value);
    ai.update({ baseUrl: normal ?? value.trim(), model: '' });
    setCheck({ state: 'idle' });
    setTrial({ state: 'idle' });
  }

  async function test(): Promise<void> {
    if (!baseUrl) {
      setCheck({ state: 'error', kind: 'not-found', detail: '' });
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setCheck({ state: 'busy' });
    setTrial({ state: 'idle' });
    try {
      const models = await listModels(
        { baseUrl, apiKey: ai.apiKey, pageProtocol },
        controller.signal,
      );
      setCheck({ state: 'ok', models });
    } catch (error) {
      setCheck({ state: 'error', ...errorOf(error) });
    }
  }

  async function tryIt(): Promise<void> {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setTrial({ state: 'busy' });
    try {
      const provider = await providerFor(useAi.getState(), ai.apiKey);
      const result = await provider.chat({
        messages: [{ role: 'user', content: t.tryPrompt }],
        maxTokens: 120,
        signal: controller.signal,
      });
      const seconds = result.ms / 1000;
      const rate =
        result.usage && result.ms > 0 ? result.usage.completion / (result.ms / 1000) : null;
      setTrial({ state: 'ok', reply: result.content.trim(), seconds, rate });
    } catch (error) {
      setTrial({ state: 'error', ...errorOf(error) });
    }
  }

  const showHelp =
    mixed ||
    (check.state === 'error' && check.kind !== 'auth') ||
    (trial.state === 'error' && trial.kind !== 'auth');

  return (
    <Section title={t.server}>
      <div className="field">
        <span className="field-label">{t.server}</span>
        <Pills
          label={t.server}
          value={preset}
          options={[
            ...SERVER_PRESETS.map((item) => ({ value: item.id, label: item.name })),
            { value: 'other', label: t.other },
          ]}
          onChange={(id) => {
            const chosen = SERVER_PRESETS.find((item) => item.id === id);
            saveAddress(chosen ? chosen.url : '');
          }}
        />
      </div>
      {preset === 'llamacpp' && (
        <details className="ai-help">
          <summary>{t.pilots}</summary>
          <p className="small muted">{t.pilotHelp}</p>
          <div className="row wrap">
            {BROWSER_MODELS.filter((model) => !model.legacy).map(({ id, repo, name, revision }) => (
              <a
                key={id}
                className="btn"
                href={`https://huggingface.co/${repo}/blob/${revision}/README.md`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {name} ↗
              </a>
            ))}
          </div>
        </details>
      )}
      <div className="field">
        <label className="field-label" htmlFor={addressId}>
          {t.address}
        </label>
        <span className="muted small">{t.addressDetail}</span>
        <input
          id={addressId}
          className="input"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={address}
          placeholder="http://localhost:1234/v1"
          onChange={(event) => {
            setAddress(event.target.value);
          }}
          onBlur={() => {
            if (address !== ai.baseUrl) {
              saveAddress(address);
            }
          }}
        />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={keyId}>
          {t.apiKey}
        </label>
        <input
          id={keyId}
          className="input"
          type="password"
          autoComplete="off"
          value={ai.apiKey}
          onChange={(event) => {
            ai.setApiKey(event.target.value);
          }}
        />
      </div>
      <Toggle
        label={t.rememberKey}
        detail={t.rememberKeyDetail}
        checked={ai.rememberKey}
        onChange={(rememberKey) => {
          ai.update({ rememberKey });
        }}
      />
      <div className="row wrap">
        <button
          type="button"
          className="btn primary"
          disabled={check.state === 'busy' || ai.baseUrl.trim() === ''}
          onClick={() => void test()}
        >
          {check.state === 'busy' ? t.testing : t.test}
        </button>
      </div>
      <div aria-live="polite" className="stack tight">
        {check.state === 'ok' && <p className="ai-ok">{t.found(check.models.length)}</p>}
        {check.state === 'error' && <p className="ai-error">{t.errors[check.kind]}</p>}
        {check.state === 'error' && check.detail !== '' && check.kind === 'server' && (
          <p className="muted small">{check.detail}</p>
        )}
        {mixed && check.state !== 'error' && (
          <p className="ai-error">{t.errors['mixed-content']}</p>
        )}
      </div>
      {check.state === 'ok' && check.models.length > 0 && (
        <div className="field">
          <label className="field-label" htmlFor={modelId}>
            {t.model}
          </label>
          <select
            id={modelId}
            className="input"
            value={ai.model}
            onChange={(event) => {
              ai.update({ model: event.target.value });
              setTrial({ state: 'idle' });
            }}
          >
            <option value="">{t.firstModel}</option>
            {check.models.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
          <div className="row wrap">
            <button
              type="button"
              className="btn"
              disabled={trial.state === 'busy'}
              onClick={() => void tryIt()}
            >
              {trial.state === 'busy' ? t.trying : t.tryIt}
            </button>
          </div>
          <div aria-live="polite">
            {trial.state === 'ok' && (
              <div className="stack tight">
                <p className="ai-sample">{trial.reply}</p>
                <p className="muted small">
                  {t.tryResult(
                    trial.seconds.toFixed(1),
                    trial.rate === null ? '?' : trial.rate.toFixed(0),
                  )}
                </p>
              </div>
            )}
            {trial.state === 'error' && <p className="ai-error">{t.errors[trial.kind]}</p>}
          </div>
        </div>
      )}
      {showHelp && (
        <details className="ai-help" open={mixed}>
          <summary>{t.help}</summary>
          <ul className="principles">
            {t.helpItems.map((item) => (
              <li key={item.name}>
                <strong>{item.name}.</strong> {item.text}
              </li>
            ))}
            {pageProtocol === 'https:' && <li>{t.httpsHelp}</li>}
          </ul>
        </details>
      )}
    </Section>
  );
}
