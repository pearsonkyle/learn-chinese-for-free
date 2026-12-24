import { create } from 'zustand';
import { safeLocalStorage } from '../lib/sessionMarker';
import { browserModel as catalogModel, DEFAULT_HISTORY_TARGET } from './browser/catalog';
import type { MediaKind } from './types';

/**
 * How to reach a language model, if at all. Kept apart from the learning
 * settings so that it never goes into a backup: an address on one network
 * means nothing on another, and a key must not travel in a file.
 */

export type AiProviderKind = 'off' | 'server' | 'browser';

export const CONTEXT_SIZES = [4096, 8192, 32768] as const;
export type ContextSize = (typeof CONTEXT_SIZES)[number];

export interface AiConfig {
  provider: AiProviderKind;
  /** OpenAI-compatible base address, e.g. http://localhost:1234/v1. */
  baseUrl: string;
  /** Model id on the server; empty means the server's first model. */
  model: string;
  /** How much the model can read at once, in tokens; older turns are left out to fit. */
  context: ContextSize;
  /** Tools the learner switched off. */
  disabledTools: string[];
  /** Keep the API key after the tab closes. */
  rememberKey: boolean;
  /** Which downloaded model runs in the browser. */
  browserModel: string;
  /** Let Qwen-style models think before answering (slower, sometimes better). */
  thinking: boolean;
  /** Let the helper show small pages it writes (run in a sealed frame). */
  playground: boolean;
  /** What the server's model can take besides text, as the learner says. */
  serverMedia: MediaKind[];
}

export const DEFAULT_AI: AiConfig = {
  provider: 'off',
  baseUrl: '',
  model: '',
  context: 8192,
  disabledTools: [],
  rememberKey: false,
  browserModel: '',
  thinking: false,
  playground: false,
  serverMedia: [],
};

/** Prefer the model's tested history window while retaining the selected hard context. */
export function conversationHistoryTarget(config: AiConfig): number {
  const model = config.provider === 'browser' ? catalogModel(config.browserModel) : null;
  return Math.min(config.context, model?.historyTarget ?? DEFAULT_HISTORY_TARGET);
}

/** Common local servers and their default addresses. */
export const SERVER_PRESETS = [
  { id: 'lmstudio', name: 'LM Studio', url: 'http://localhost:1234/v1' },
  { id: 'ollama', name: 'Ollama', url: 'http://localhost:11434/v1' },
  { id: 'llamacpp', name: 'llama.cpp', url: 'http://localhost:8080/v1' },
] as const;

const CONFIG_KEY = 'learn-ai';
const KEY_KEY = 'learn-ai-key';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Saved choices over the defaults; each field is checked on its own. */
export function parseAiConfig(raw: string | null | undefined): AiConfig {
  let stored: unknown;
  try {
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  const out: AiConfig = { ...DEFAULT_AI, disabledTools: [], serverMedia: [] };
  if (!isRecord(stored)) {
    return out;
  }
  const {
    provider,
    baseUrl,
    model,
    context,
    disabledTools,
    rememberKey,
    browserModel,
    thinking,
    playground,
    serverMedia,
  } = stored;
  if (provider === 'off' || provider === 'server' || provider === 'browser') {
    out.provider = provider;
  }
  if (typeof baseUrl === 'string') {
    out.baseUrl = baseUrl;
  }
  if (typeof model === 'string') {
    out.model = model;
  }
  if (context === 2048) out.context = 4096;
  if ((CONTEXT_SIZES as readonly unknown[]).includes(context)) {
    out.context = context as ContextSize;
  }
  if (Array.isArray(disabledTools)) {
    out.disabledTools = disabledTools.filter((name): name is string => typeof name === 'string');
  }
  if (typeof rememberKey === 'boolean') {
    out.rememberKey = rememberKey;
  }
  if (typeof browserModel === 'string' && catalogModel(browserModel)) {
    out.browserModel = browserModel;
  }
  if (typeof thinking === 'boolean') {
    out.thinking = thinking;
  }
  if (typeof playground === 'boolean') {
    out.playground = playground;
  }
  if (Array.isArray(serverMedia)) {
    out.serverMedia = (['image', 'audio'] as const).filter((kind) => serverMedia.includes(kind));
  }
  return out;
}

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** The API key: for this tab only, unless the learner asked to remember it. */
export function readApiKey(): string {
  try {
    return sessionStore()?.getItem(KEY_KEY) ?? safeLocalStorage()?.getItem(KEY_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string, remember: boolean): void {
  try {
    const session = sessionStore();
    const local = safeLocalStorage();
    session?.removeItem(KEY_KEY);
    local?.removeItem(KEY_KEY);
    if (key !== '') {
      (remember ? local : session)?.setItem(KEY_KEY, key);
    }
  } catch {
    // Not kept; it holds for this page only.
  }
}

interface AiStore extends AiConfig {
  apiKey: string;
  update: (patch: Partial<AiConfig>) => void;
  setApiKey: (key: string) => void;
}

function pickConfig(store: AiConfig): AiConfig {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_AI)) {
    out[key] = (store as unknown as Record<string, unknown>)[key];
  }
  return out as unknown as AiConfig;
}

function saveConfig(config: AiConfig): void {
  try {
    safeLocalStorage()?.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Not saved; the choice holds for this visit.
  }
}

function readConfig(): AiConfig {
  try {
    return parseAiConfig(safeLocalStorage()?.getItem(CONFIG_KEY));
  } catch {
    return parseAiConfig(null);
  }
}

export const useAi = create<AiStore>()((set, get) => ({
  ...readConfig(),
  apiKey: readApiKey(),
  update: (patch) => {
    set(patch);
    const config = pickConfig(get());
    saveConfig(config);
    if (patch.rememberKey !== undefined) {
      saveApiKey(get().apiKey, config.rememberKey);
    }
  },
  setApiKey: (key) => {
    set({ apiKey: key });
    saveApiKey(key, get().rememberKey);
  },
}));

/** The configuration alone, without the store's functions or the key. */
export function aiConfigOf(store: AiConfig): AiConfig {
  return pickConfig(store);
}

/** True when the assistant has a model to talk to. */
export function aiReady(config: Pick<AiConfig, 'provider' | 'baseUrl' | 'browserModel'>): boolean {
  return config.provider === 'server'
    ? config.baseUrl.trim() !== ''
    : config.provider === 'browser' && catalogModel(config.browserModel) !== null;
}

/** Tools to leave out: those switched off, and the playground unless it is allowed. */
export function toolsOff(config: Pick<AiConfig, 'disabledTools' | 'playground'>): string[] {
  return config.playground ? config.disabledTools : [...config.disabledTools, 'make_playground'];
}

/** Pictures and sound the chosen model can take: from the catalog, or as set for a server. */
export function mediaFor(
  config: Pick<AiConfig, 'provider' | 'browserModel' | 'serverMedia'>,
): MediaKind[] {
  if (config.provider === 'browser') {
    return [...(catalogModel(config.browserModel)?.media ?? [])];
  }
  return config.provider === 'server' ? [...config.serverMedia] : [];
}
