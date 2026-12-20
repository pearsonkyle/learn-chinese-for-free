import { toolsWire, toWire } from '../client';
import { ReplyAccumulator } from '../stream';
import { AiError, type ChatProvider, type ChatRequest, type ChatResult } from '../types';
import type { BrowserModel } from './catalog';
import type { BrowserEngine } from './runtime';

export type PromptProgressObserver = (percent: number | null) => void;

function promptPercent(chunk: unknown): number | null {
  if (!chunk || typeof chunk !== 'object' || !('prompt_progress' in chunk)) return null;
  const progress = chunk.prompt_progress;
  if (
    !progress ||
    typeof progress !== 'object' ||
    !('processed' in progress) ||
    !('total' in progress)
  ) {
    return null;
  }
  const { processed, total } = progress;
  if (
    typeof processed !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(processed) ||
    !Number.isFinite(total) ||
    total <= 0 ||
    processed < 0 ||
    processed > total
  ) {
    return null;
  }
  return Math.floor((processed / total) * 10) * 10;
}

/**
 * A model running in this browser. It takes the same requests as a server and
 * sends the same OpenAI-style body to wllama, whose chunks have the same shape,
 * so the reply is read by the same accumulator.
 */
export class BrowserProvider implements ChatProvider {
  constructor(
    private readonly options: {
      model: BrowserModel;
      context: number;
      thinking: boolean;
      engine: BrowserEngine;
      onPromptProgress?: PromptProgressObserver | undefined;
    },
  ) {}

  get label(): string {
    return `${this.options.model.name} · this device`;
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    const { model, context, thinking, engine, onPromptProgress } = this.options;
    const started = Date.now();
    try {
      await engine.load(model, context);
    } catch (error) {
      throw new AiError(
        'no-model',
        error instanceof Error ? error.message : 'The model could not be loaded.',
      );
    }
    const tools = request.tools ?? [];
    const params: Record<string, unknown> = {
      messages: toWire(request.messages, 'wllama'),
      temperature: request.temperature ?? 0.4,
      stream_options: { include_usage: true },
      ...(onPromptProgress ? { return_progress: true } : {}),
      ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
      ...(tools.length > 0 ? { tools: toolsWire(tools), tool_choice: 'auto' } : {}),
      ...(model.thinkingSwitch ? { chat_template_kwargs: { enable_thinking: thinking } } : {}),
    };
    const accumulator = new ReplyAccumulator(new Set(tools.map((tool) => tool.name)));
    let reading: number | null = onPromptProgress && !request.signal?.aborted ? 0 : null;
    const updateProgress = (percent: number | null) => {
      if (reading !== percent) {
        reading = percent;
        onPromptProgress?.(percent);
      }
    };
    try {
      if (reading !== null) onPromptProgress?.(reading);
      for await (const chunk of await engine.stream(params, request.signal)) {
        if (reading !== null && !request.signal?.aborted) {
          const percent = promptPercent(chunk);
          if (percent !== null && percent > reading)
            updateProgress(percent === 100 ? null : percent);
        }
        if (accumulator.add(chunk)) {
          updateProgress(null);
          request.onText?.(accumulator.text);
        }
      }
    } catch (error) {
      if (request.signal?.aborted) {
        throw new AiError('aborted', 'Stopped.');
      }
      throw new AiError(
        'server',
        error instanceof Error ? error.message : 'The model stopped part way through.',
      );
    } finally {
      updateProgress(null);
    }
    return accumulator.result(Date.now() - started);
  }
}
