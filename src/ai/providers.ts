import { browserModel, MAX_BROWSER_CONTEXT } from './browser/catalog';
import type { PromptProgressObserver } from './browser/provider';
import type { BrowserEngine } from './browser/runtime';
import { listModels, normaliseBaseUrl, ServerProvider } from './client';
import type { AiConfig } from './config';
import { AiError, type ChatProvider } from './types';

/**
 * Builds the provider the settings ask for. The in-browser engine is loaded
 * only here, on first use, so nobody else downloads its runtime.
 */

let sharedEngine: Promise<BrowserEngine> | null = null;

export function browserEngine(): Promise<BrowserEngine> {
  sharedEngine ??= import('./browser/runtime').then(({ WllamaEngine }) => new WllamaEngine());
  return sharedEngine;
}

/** Frees the in-browser model, e.g. when the learner switches it off. */
export async function releaseBrowserEngine(): Promise<void> {
  const current = sharedEngine;
  sharedEngine = null;
  if (current) {
    await (await current).unload();
  }
}

function pageProtocol(): string {
  return typeof location === 'undefined' ? '' : location.protocol;
}

/** Template switches some servers understand; others ignore unknown fields. */
function serverExtras(config: AiConfig): Record<string, unknown> {
  return { chat_template_kwargs: { enable_thinking: config.thinking } };
}

export async function providerFor(
  config: AiConfig,
  apiKey: string,
  engine: () => Promise<BrowserEngine> = browserEngine,
  onPromptProgress?: PromptProgressObserver,
): Promise<ChatProvider> {
  if (config.provider === 'server') {
    const baseUrl = normaliseBaseUrl(config.baseUrl);
    if (!baseUrl) {
      throw new AiError('no-model', 'Add your server address in Settings → AI.');
    }
    let model = config.model;
    if (!model) {
      // The server's first model, so "just works" needs no extra step.
      model = (await listModels({ baseUrl, apiKey, pageProtocol: pageProtocol() }))[0] ?? '';
    }
    return new ServerProvider({
      baseUrl,
      apiKey,
      model,
      pageProtocol: pageProtocol(),
      extraBody: serverExtras(config),
    });
  }
  if (config.provider === 'browser') {
    const model = browserModel(config.browserModel);
    if (!model) {
      throw new AiError('no-model', 'Download a model in Settings → AI first.');
    }
    const { BrowserProvider } = await import('./browser/provider');
    return new BrowserProvider({
      model,
      context: Math.min(config.context, MAX_BROWSER_CONTEXT),
      thinking: config.thinking,
      engine: await engine(),
      onPromptProgress,
    });
  }
  throw new AiError('no-model', 'Turn on a model in Settings → AI.');
}
