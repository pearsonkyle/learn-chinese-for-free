import { Link } from 'react-router';
import { useEffect, useState, type JSX } from 'react';
import { webGpuStatus, type WebGpuStatus } from '../../ai/browser/adapter';
import {
  BROWSER_MODELS,
  type BrowserModel,
  downloadSize,
  fitProblem,
} from '../../ai/browser/catalog';
import { useModelDownloads } from '../../ai/browser/downloads';
import { useAi } from '../../ai/config';
import { useAiMessages } from '../../ai/messages';
import { releaseBrowserEngine } from '../../ai/providers';
import { Section } from '../../design/controls';
import { useLocale } from '../../i18n/context';
import { formatBytes, storageUse } from '../offline/library';

interface DeviceInfo {
  memoryGb: number | null;
  webgpu: WebGpuStatus;
  freeBytes: number | null;
}

function deviceMemory(): number | null {
  const value = (navigator as Navigator & { deviceMemory?: unknown }).deviceMemory;
  return typeof value === 'number' ? value : null;
}

function useDevice(): DeviceInfo {
  const states = useModelDownloads((store) => store.states);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [webgpu, setWebgpu] = useState<WebGpuStatus>('checking');
  useEffect(() => {
    let mounted = true;
    void webGpuStatus(navigator).then((status) => {
      if (mounted) setWebgpu(status);
    });
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    function measure() {
      void storageUse(navigator.storage).then((use) => {
        if (live) setFreeBytes(use ? Math.max(0, use.quota - use.used) : null);
      });
    }
    measure();
    window.addEventListener('focus', measure);
    return () => {
      live = false;
      window.removeEventListener('focus', measure);
    };
  }, [states]);
  return { memoryGb: deviceMemory(), webgpu, freeBytes };
}

function ModelCard({ model, device }: { model: BrowserModel; device: DeviceInfo }): JSX.Element {
  const t = useAiMessages();
  const locale = useLocale();
  const ai = useAi();
  const downloads = useModelDownloads();
  const [asking, setAsking] = useState(false);
  const state = downloads.states[model.id] ?? 'missing';
  const progress = downloads.progress[model.id];
  const error = downloads.errors[model.id];
  const selected = ai.provider === 'browser' && ai.browserModel === model.id;
  const inUse = state === 'ready' && selected;
  const size = formatBytes(downloadSize(model), locale);
  const problem = fitProblem(model, {
    deviceMemoryGb: device.memoryGb,
    freeBytes: device.freeBytes,
  });
  const share = progress ? `${String(Math.round(progress.fraction * 100))} %` : '';

  async function download(): Promise<void> {
    setAsking(false);
    if (await downloads.start(model)) {
      ai.update({ provider: 'browser', browserModel: model.id });
    }
  }

  return (
    <li className="panel stack ai-model">
      <div className="ai-model-head">
        <strong>{model.name}</strong>
        <span className={`chip ${state === 'ready' ? 'mastered' : ''}`.trim()}>
          {inUse ? t.inUse : t.states[state]}
        </span>
      </div>
      <span>{t.strengths[model.strength]}</span>
      <span className="muted small">
        {t.size(size)} · {t.needs(formatBytes(model.memoryMb * 1_000_000, locale))}
      </span>
      <div className="row tight wrap">
        <a
          className="tap-link"
          href={`https://huggingface.co/${model.repo}/blob/${model.revision}/README.md`}
          target="_blank"
          rel="noreferrer"
        >
          {locale === 'en' ? 'Model card' : '模型卡'} ↗
        </a>
        {model.releaseTag && (
          <a
            className="tap-link"
            href={
              'https://github.com/pearsonkyle/learn-chinese-for-free/releases/tag/' +
              model.releaseTag
            }
            target="_blank"
            rel="noreferrer"
          >
            GitHub ↗
          </a>
        )}
        <a
          className="tap-link"
          href={model.licence.url}
          target="_blank"
          rel="noreferrer"
          title={model.licence.name}
        >
          {t.licence} ↗
        </a>
      </div>
      {progress && (
        <div className="stack tight" aria-live="polite">
          <div
            className="meter accent"
            role="meter"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress.fraction * 100)}
            aria-label={model.name}
          >
            <span style={{ width: `${String(Math.max(progress.fraction * 100, 1))}%` }} />
          </div>
          <span className="muted small">
            {progress.stage === 'download' ? t.downloading(share) : t.checking(share)}
          </span>
        </div>
      )}
      {error && <p className="ai-error">{error}</p>}
      {problem && state !== 'ready' && <p className="muted small">{t.tooBig[problem]}</p>}
      {asking && (
        <div className="stack tight ai-confirm" role="group" aria-label={t.download}>
          <p>{t.confirm(size)}</p>
          <div className="row wrap">
            <button type="button" className="btn primary" onClick={() => void download()}>
              {problem ? t.downloadAnyway : t.download}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setAsking(false);
              }}
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}
      {!asking && (
        <div className="row wrap">
          {progress ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                downloads.stop(model);
              }}
            >
              {t.stop}
            </button>
          ) : state === 'ready' ? (
            !inUse && (
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  ai.update({ provider: 'browser', browserModel: model.id });
                }}
              >
                {t.use}
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setAsking(true);
              }}
            >
              {state === 'partial' ? t.resume : t.download}
            </button>
          )}
          {state !== 'missing' && !progress && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                if (selected) {
                  ai.update({ browserModel: '' });
                  void releaseBrowserEngine();
                }
                void downloads.remove(model);
              }}
            >
              {t.remove}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Settings → AI → In this browser: the device and the models to download. */
export function BrowserSetup(): JSX.Element {
  const t = useAiMessages();
  const locale = useLocale();
  const device = useDevice();
  const states = useModelDownloads((store) => store.states);
  const selectedModel = useAi((store) => store.browserModel);
  const [controlled, setControlled] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;
    const update = () => {
      setControlled(!!sw.controller);
    };
    sw.addEventListener('controllerchange', update);
    update();
    return () => {
      sw.removeEventListener('controllerchange', update);
    };
  }, []);
  const accelerated = globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
  const requested = new URLSearchParams(location.search).get('threads') === '1';
  const refresh = useModelDownloads((store) => store.refresh);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return (
    <>
      <Section title={t.device}>
        <ul className="plain-list stack tight">
          <li aria-live="polite">{t.webgpu[device.webgpu]}</li>
          <li>{t.memory(device.memoryGb)}</li>
          <li>
            {t.storage(device.freeBytes === null ? null : formatBytes(device.freeBytes, locale))}
          </li>
        </ul>
        {accelerated || requested ? (
          <p className="muted small">{accelerated ? t.fastReady : t.fastUnavailable}</p>
        ) : controlled && navigator.hardwareConcurrency >= 4 ? (
          <div className="stack tight">
            <a
              className="btn"
              href={import.meta.env.BASE_URL + 'me/ai?threads=1'}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.fastTab}
            </a>
            <p className="muted small">{t.fastHelp}</p>
          </div>
        ) : null}
        <Link className="tap-link" to="/me/offline">
          {t.manageStorage}
        </Link>
      </Section>
      <section className="stack" aria-label={t.models}>
        <h2 className="section-title">{t.models}</h2>
        <ul className="plain-list stack ai-models">
          {BROWSER_MODELS.filter(
            (model) =>
              !model.legacy ||
              selectedModel === model.id ||
              (states[model.id] ?? 'missing') !== 'missing',
          ).map((model) => (
            <ModelCard key={model.id} model={model} device={device} />
          ))}
        </ul>
      </section>
    </>
  );
}
