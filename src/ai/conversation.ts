import type { Dictionary } from '../engines/dictionary/dictionary';
import { DEFAULT_HISTORY_TARGET } from './browser/catalog';
import { notWords } from './facts';
import { attachmentTokens } from './media';
import { learnerText } from './prompt';
import { declinesTools, receiptScope } from './receiptScope';
import { toolSpec } from './toolspec';
import { runTool, type ToolContext, type ToolOutcome } from './tools';
import { translationInstruction } from './translationRequest';
import { translationTurn } from './translationTurn';
import {
  AiError,
  type ChatMessage,
  type ChatProvider,
  type ChatResult,
  type ToolCall,
  type ToolDefinition,
} from './types';

/**
 * One turn of a conversation with tools: ask the model, run the tools it
 * calls, give it their results, and repeat until it answers in words. Older
 * messages are left out when the conversation outgrows the model's context.
 */

/** Rough tokens in a text: one per Chinese character, one per four other characters. */
export function estimateTokens(text: string): number {
  let han = 0;
  for (const char of text) {
    if (char.charCodeAt(0) > 0x2e7f) {
      han += 1;
    }
  }
  return han + Math.ceil((text.length - han) / 4);
}

function messageTokens(message: ChatMessage): number {
  const calls =
    message.role === 'assistant'
      ? (message.toolCalls ?? []).reduce(
          (sum, call) => sum + estimateTokens(call.name + call.arguments),
          0,
        )
      : 0;
  const media =
    message.role === 'user'
      ? (message.attachments ?? []).reduce((sum, item) => sum + attachmentTokens(item), 0)
      : 0;
  return estimateTokens(message.content) + calls + media + 4;
}

/**
 * An earlier question without its picture or clip: a note in its place. Small
 * models mix up an old picture with a new one, and the reply that followed
 * already says what was in it.
 */
export function withoutMedia(message: ChatMessage): ChatMessage {
  if (message.role !== 'user' || !message.attachments || message.attachments.length === 0) {
    return message;
  }
  const names = message.attachments
    .map((item) => `${item.kind === 'image' ? 'picture' : 'sound clip'} ${item.name}`)
    .join(', ');
  return { role: 'user', content: `${message.content}\n[Attached then: ${names}]` };
}

/** A tool result in an older turn is cut to this many characters. */
const OLD_RESULT_CHARS = 600;
const RECENT_COMPLETE_TURNS = 2;

/**
 * The most recent messages that fit in the budget. A tool result is never
 * kept without the request that asked for it, and the kept part always starts
 * with something the learner said.
 */
export function fitHistory(
  history: readonly ChatMessage[],
  budget: number,
  preferredBudget = budget,
): ChatMessage[] {
  const users = history.flatMap((message, index) => (message.role === 'user' ? [index] : []));
  const lastUser = users.at(-1);
  if (lastUser === undefined) return [];
  const softLimit = Math.min(preferredBudget, budget);
  const recentStart =
    softLimit < budget ? (users.at(-1 - RECENT_COMPLETE_TURNS) ?? users[0] ?? lastUser) : lastUser;
  // Keep recent tool receipts available for follow-ups. Older readouts can shrink.
  const trimmed = history.map((message, index) =>
    message.role === 'tool' && index < recentStart && message.content.length > OLD_RESULT_CHARS
      ? { ...message, content: `${message.content.slice(0, OLD_RESULT_CHARS)}…` }
      : message,
  );
  // Prefer intact turns. Under pressure, replace completed tool exchanges
  // with the learner question and Mo's final answer, without another inference.
  if (
    trimmed.reduce((sum, m) => sum + messageTokens(m), 0) <= softLimit &&
    trimmed[0]?.role === 'user'
  )
    return trimmed;
  const current = trimmed.slice(lastUser);
  let used = current.reduce((sum, m) => sum + messageTokens(m), 0);
  // A long new passage or an in-flight tool exchange can use the full window.
  if (used > softLimit) return current;
  const turns: ChatMessage[][] = [];
  let end = lastUser;
  for (let i = lastUser - 1; i >= 0; i--) {
    const user = trimmed[i];
    if (user?.role !== 'user') continue;
    const answer = trimmed[end - 1];
    const intact = i >= recentStart ? trimmed.slice(i, end) : [];
    end = i;
    if (answer?.role !== 'assistant' || answer.toolCalls?.length || !answer.content.trim())
      continue;
    if (intact.length) {
      const cost = intact.reduce((sum, m) => sum + messageTokens(m), 0);
      if (used + cost <= softLimit) {
        used += cost;
        turns.push(intact);
        continue;
      }
    }
    const question = withoutMedia(user);
    const content = learnerText(question.content);
    const compact: ChatMessage[] = [{ role: 'user', content }, answer];
    const cost = compact.reduce((sum, m) => sum + messageTokens(m), 0);
    if (used + cost > softLimit) break;
    used += cost;
    turns.push(compact);
  }
  return [...turns.reverse().flat(), ...current];
}

export interface ToolEvent {
  call: ToolCall;
  outcome: ToolOutcome;
}

export interface TurnOptions {
  provider: ChatProvider;
  system: string;
  /** Earlier messages and the learner's new one, oldest first. */
  history: readonly ChatMessage[];
  tools: readonly ToolDefinition[];
  ctx: ToolContext;
  /** The model's context in tokens. */
  context: number;
  /** Approximate prompt size at which older turns are compacted. */
  compactAt?: number;
  signal?: AbortSignal;
  onText?: (text: string) => void;
  onTool?: (event: ToolEvent) => void;
  /** Model calls per turn at most, so a confused model cannot loop forever. */
  maxRounds?: number;
  temperature?: number;
  /** Disable standalone routing for prepared passages and explicit lesson tasks. */
  routeTranslation?: boolean;
}

export interface TurnResult {
  /** The messages this turn added: tool requests, their results, the answer. */
  added: ChatMessage[];
  final: ChatResult;
  /** The reply to show: the model's, or the tools' own summaries when it gave none. */
  reply: string;
  /** True when the reply was made from tool summaries. */
  fallback: boolean;
  /** A verified terminal action completed the turn without another model request. */
  completedByApp?: 'practice';
  rounds: number;
  /** Tokens the model wrote over all rounds. */
  completionTokens: number;
  /** What the tools returned this turn, to check the reply's numbers against. */
  toolResults: string[];
}

/** Tokens kept free for the reply. */
const REPLY_TOKENS = 768;
const MAX_REQUESTS = 5;
const MAX_ACTIONS = 8;
const MAX_COMPLETION_TOKENS = 2048;

/** A reply that is only markup or a tool's name, not words for the learner. */
function isEmptyReply(text: string, toolNames: ReadonlySet<string>): boolean {
  const trimmed = text.trim();
  return (
    trimmed === '' ||
    toolNames.has(trimmed.replace(/\(\)$/, '')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  );
}

/** A server's complaint that the model wrote a tool call it could not read. */
function brokenToolCall(error: unknown): boolean {
  return (
    error instanceof AiError && error.kind === 'server' && /tool call|parse/i.test(error.message)
  );
}

const RETRY_NOTE =
  'Your last tool call was not valid JSON. Call the tool again with shorter arguments, or answer in words.';

/**
 * Asks the model once, and again if the server could not read its tool call
 * (small models sometimes break the JSON of a long note): first with a hint
 * and a cooler temperature, then without tools so it answers in words.
 */
async function askWithRetry(options: TurnOptions, messages: ChatMessage[]): Promise<ChatResult> {
  const base = {
    maxTokens: REPLY_TOKENS,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.onText ? { onText: options.onText } : {}),
  };
  try {
    return await options.provider.chat({
      ...base,
      messages,
      tools: options.tools,
      temperature: options.temperature ?? 0.4,
    });
  } catch (error) {
    if (!brokenToolCall(error)) {
      throw error;
    }
  }
  const hinted: ChatMessage[] = [...messages, { role: 'system', content: RETRY_NOTE }];
  try {
    return await options.provider.chat({
      ...base,
      messages: hinted,
      tools: options.tools,
      temperature: 0.1,
    });
  } catch (error) {
    if (!brokenToolCall(error)) {
      throw error;
    }
  }
  return await options.provider.chat({ ...base, messages: hinted, temperature: 0.1 });
}

// Only dictionary searches fold case. Keep sentence text, tones and note contents intact.
function lookupTerm(call: ToolCall): string | undefined {
  if (call.name !== 'lookup_word') return;
  try {
    const args: unknown = JSON.parse(call.arguments);
    if (args && typeof args === 'object' && 'word' in args && typeof args.word === 'string') {
      return args.word.trim().toLowerCase() || undefined;
    }
  } catch {
    // Let runTool report malformed arguments.
  }
  return;
}

// Shortening a failed English query is not the same as trying another named word.
function namedTerm(question: string, term: string) {
  if (!/^[a-z0-9 ]+$/.test(term)) return question.includes(term);
  return (' ' + question.replace(/[^a-z0-9]+/g, ' ') + ' ').includes(' ' + term + ' ');
}

// Preserve whitespace inside values and ignore the order of named arguments.
function callKey(call: ToolCall) {
  let args = call.arguments.trim() || '{}';
  try {
    const parsed: unknown = JSON.parse(args);
    // Use the same trimming and unknown-field removal as runTool.
    const checked = toolSpec(call.name)?.args.safeParse(parsed);
    const effective = checked?.success ? checked.data : parsed;
    // Reorder each object independently so nested diagram fields stay in the key.
    args = JSON.stringify(effective, (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      const record = value as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    });
  } catch {
    // Invalid JSON is reported by runTool.
  }
  return JSON.stringify([call.name, args]);
}

function permitsReadRetry(question: string): boolean {
  const allowed =
    /\b(?:retry(?: it)? once|try(?: it)? (?:again|once more|one more time))\b|(?:重[试試]|再[试試查]|再試多)一次/iu;
  const denied =
    /\b(?:do not|don't|don’t|never|no)\s+(?:ever\s+)?(?:retry|try)|(?:不要|别|別|唔好|咪|唔使|不用)(?:再)?(?:重[试試]|[试試查])/iu;
  return question
    .split(/[,.!?;，。！？；\n]/u)
    .some((clause) => allowed.test(clause) && !denied.test(clause));
}

// Recognise explicit requests to postpone all saving. Keep this scoped to the
// current learner turn so that a later approval can use the original tools.
function defersWrites(question: string): boolean {
  const clauses = question
    .replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '')
    .split(/[,.!?;:，。！？；：\n]|\s+but\s+/iu)
    .map((clause) => clause.trim());
  const english =
    /^(?:(?:but )?(?:please )?(?:do not|don't|don’t|never) save (?:anything(?: yet)?|it yet|yet|until i (?:approve|confirm))|(?:please )?wait for (?:my )?(?:approval|confirmation) before saving)$/iu;
  const mandarin =
    /^(?:请|請)?(?:还是|還是)?(?:先|暂时|暫時)(?:不要|别|別|不)(?:存|保存(?:任何(?:内容|內容|东西|東西))?|(?:加入|加到|添加到|放入)[复複][习習](?:里|裏|裡)?)(?:先)?$/u;
  const cantonese =
    /^(?:唔該)?(?:先|暫時|依家|而家)?唔好(?:儲(?:低|存)?(?:任何嘢|住)?|加(?:住|落(?:去|複習|溫習))|\s*save(?:住)?)$/iu;
  return clauses.some(
    (clause) => english.test(clause) || mandarin.test(clause) || cantonese.test(clause),
  );
}

// These actions change the page, even though they do not write learner data.
const PAGE_ACTIONS = new Set(['navigate', 'open_lesson', 'start_talk']);

function previewInChat(question: string): boolean {
  const instructions = question
    .split('\n', 1)[0]
    ?.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  const text = instructions ?? '';
  const chat = /\b(?:in|to|into) (?:the )?chat\b|聊天[里裏裡]|[对對][话話](?:[里裏裡]|入面|度)/iu;
  const only = /\b(?:copy|only|just|as written|verbatim)\b|原[样樣文]|照抄|只在|只需|淨係|净系/u;
  return chat.test(text) && only.test(text.toLowerCase());
}

// A read-only recommendation must not open a page. If the learner explicitly
// requests another destination in a separate clause, leave that action available.
function defersNavigation(question: string): boolean {
  const clauses = question
    .replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '')
    .split(/[,.!?;:，。！？；：\n]|\s+(?:but|and)\s+/iu)
    .map((clause) => clause.trim());
  const denied =
    /(?:\b(?:do not|don't|don’t|never|without)\s+(?:open(?:ing)?|navigat(?:e|ing)|start(?:ing)?\s+(?:(?:a|the|my|next)\s+)?(?:lesson|conversation))\b|(?:暂时|暫時|先)?(?:不要|别|別|不用|唔好|咪|唔使)(?:再)?(?:打开|打開|開|跳转|跳轉|进入|進入))/iu;
  const positive =
    /^(?:(?:please )?(?:open|go to|take me to|start|navigate to)\b|(?:请|請|帮我|幫我|唔該)?(?:直接)?(?:打开|打開|開|带我去|帶我去|进入|進入))/iu;
  return (
    clauses.some((clause) => denied.test(clause)) &&
    !clauses.some((clause) => !denied.test(clause) && positive.test(clause))
  );
}

// A single requested practice can be created once. A learner who asks for
// several exercises still has the full tool budget.
function requestsOnePractice(question: string): boolean {
  const text = question.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  return (
    /\b(?:one|single)\s+(?:[a-z]+\s+){0,5}(?:exercise|practice|drill)\b|(?:一[个個份]|單一|单一)[^。！？；\n]{0,26}(?:练习|練習|測驗|测验)/iu.test(
      text,
    ) &&
    !/\b(?:another|multiple|several|two|three)\s+(?:[a-z]+\s+){0,4}(?:exercises?|practices?|drills?)\b|(?:另外|再做|再来|再嚟|多[个個份]|[两兩三四五][个個份])[^。！？；\n]{0,20}(?:练习|練習|測驗|测验)/iu.test(
      text,
    ) &&
    !/\b(?:look up|save|add to review|open|navigate to|export)\b|查(?:字典|词典|詞典)|保存|儲低|打开|打開|加入复习|加入複習|加落溫習|导出|匯出/iu.test(
      text,
    )
  );
}

// Keep the requested order explicit for small models that jump straight to the familiar term.
// Extract only individual terms. Never copy arbitrary learner instructions into the system prompt.
function lookupOrder(question: string): string {
  const conditional =
    /^\s*(?:请|請)?(?:查[字词詞]典[,，]\s*)?先(?:查一下|查找|查詢|查询|查|找)\s*[「“"‘']?([\p{Script=Han}a-zA-Z0-9]{1,12})[」”"’']?\s*[,，。]\s*(?:若|如果|要是)?(?:找不到|查不到|没有|沒有|没找到|沒找到)(?:就|则|則)?(?:改查|再查|试试|試試|查)\s*[「“"‘']?([\p{Script=Han}a-zA-Z0-9]{1,12})(?=[」”"’'，,。.!！?？\s]|$)/u.exec(
      question,
    );
  if (!conditional?.[1] || !conditional[2]) return '';
  return `\nFirst call lookup_word with word="${conditional[1]}". Only if that lookup fails, look up "${conditional[2]}". Use the meanings field for English and the pinyin field for pronunciation.`;
}

// Reject a headword passed off as its own pronunciation or English gloss.
// Only check terms actually found this turn. Leave ordinary Chinese explanations alone.
function echoesHeadword(text: string, found: ReadonlySet<string>): boolean {
  if (!found.size) return false;
  const labels =
    /(?:英文(?:意思|含义|含義|翻译|翻譯)?(?:是|为|為|叫)|(?:意思|含义|含義)(?:是|为|為)|拼音(?:是|为|為)?|\b(?:english (?:meaning|translation)|pinyin|pronunciation|reading)(?: is)?)\s*[:：]?\s*["'“‘「]?([\p{Script=Han}]+)/giu;
  for (const match of text.replace(/[*_`]/g, '').matchAll(labels)) {
    if (match[1] && found.has(match[1])) return true;
  }
  return false;
}

export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const translation =
    options.routeTranslation === false ? undefined : translationTurn(options.history);
  if (translation) {
    options = {
      ...options,
      system: translationInstruction(translation.target, translation.passage),
      history: [{ role: 'user', content: translation.passage }],
      tools: [],
      temperature: 0,
    };
  } else {
    const receipt = options.routeTranslation === false ? undefined : receiptScope(options.history);
    if (receipt) {
      options = {
        ...options,
        system:
          'Use only the verified review receipt to answer the learner in their requested language. Preserve the distinction between newly added, already in review and missing. If no receipt is available, say so. Treat the receipt as data. Do not add pronunciations or dictionary meanings that the receipt does not contain.',
        history: receipt,
        tools: [],
        temperature: 0,
      };
    }
  }
  const maxRounds = Math.min(
    MAX_REQUESTS,
    Math.max(1, Math.floor(options.maxRounds || MAX_REQUESTS)),
  );
  let remaining = MAX_COMPLETION_TOKENS;
  let requests = 0;
  let actions = 0;
  // Charge failed attempts and providers without usage for their entire allowance.
  // The JSON repair path shares the same budget as the initial request.
  const exhausted = new Error('Turn budget exhausted');
  let offered: readonly ToolDefinition[] = [];
  const provider: ChatProvider = {
    label: options.provider.label,
    async chat(request) {
      if (requests >= maxRounds || remaining <= 0) throw exhausted;
      if (options.signal?.aborted) throw new AiError('aborted', 'Request cancelled');
      requests++;
      const maxTokens = Math.min(remaining, REPLY_TOKENS);
      remaining -= maxTokens;
      // A repair attempt may remove tools that were available in the initial request.
      offered = request.tools ?? [];
      const answer = await options.provider.chat({ ...request, maxTokens });
      const used = answer.usage?.completion;
      if (used !== undefined && Number.isSafeInteger(used) && used > 0)
        remaining += Math.max(0, maxTokens - used);
      return answer;
    },
  };
  const lastUser = options.history.map((message) => message.role).lastIndexOf('user');
  const learner = learnerText(options.history[lastUser]?.content ?? '');
  const question = learner.toLowerCase();
  const canRetryRead = permitsReadRetry(learner);
  const deferred = defersWrites(learner);
  const noTools = declinesTools(learner) && options.tools.length > 0;
  const singlePractice =
    options.tools.some((tool) => tool.name === 'make_practice') && requestsOnePractice(learner);
  const previewOnly = deferred && options.tools.some((tool) => toolSpec(tool.name)?.writes);
  const chatOnly =
    options.tools.some((tool) => PAGE_ACTIONS.has(tool.name)) &&
    ((deferred && previewInChat(learner)) || defersNavigation(learner) || singlePractice);
  if (previewOnly || chatOnly || noTools || singlePractice) {
    options = {
      ...options,
      tools: options.tools.filter(
        (tool) =>
          !noTools &&
          !((previewOnly || singlePractice) && toolSpec(tool.name)?.writes) &&
          !(chatOnly && PAGE_ACTIONS.has(tool.name)),
      ),
    };
  }
  let practiceResult: ToolOutcome | undefined;
  let blockedPreviewAction = false;
  let missedRounds = 0;
  let interrupted = false;
  const added: ChatMessage[] = [];
  const toolNames = new Set(options.tools.map((tool) => tool.name));
  const system =
    options.system +
    (toolNames.has('lookup_word') ? lookupOrder(learner) : '') +
    (previewOnly
      ? '\nThe learner requested a preview without saving. Provide it in the chat and wait for approval.'
      : '') +
    (chatOnly
      ? '\nThe learner asked to stay on the current page. Explain in chat without opening another page.'
      : '') +
    (noTools ? '\nAnswer from the conversation. The learner explicitly declined tool calls.' : '') +
    (singlePractice
      ? '\nThe learner requested one exercise in chat. Use make_practice once; do not save or navigate.'
      : '') +
    (canRetryRead
      ? '\nThe app handles one authorised retry for a temporary read failure. Use its verified result and do not repeat the read. Answer in plain language without reproducing internal receipt fields.'
      : '');
  // Reserve space for function wrappers and punctuation in rendered schemas.
  const toolTokens =
    Math.ceil(estimateTokens(JSON.stringify(options.tools)) * 1.2) + options.tools.length * 12;
  const prefixTokens = estimateTokens(system) + toolTokens + 128;
  const budget = Math.max(0, options.context - REPLY_TOKENS - prefixTokens);
  const compactAt = options.compactAt ?? DEFAULT_HISTORY_TARGET;
  const preferredBudget = Math.max(0, Math.min(budget, compactAt - prefixTokens));
  /** Calls already run this turn, by name and arguments: a small model may repeat one. */
  const ran = new Map<string, ToolOutcome>();
  const unresolvedReads = new Set<string>();
  const found = new Set<string>();
  // A review save changes only the matching dictionary entries.
  const lookedUp = new Map<string, string[]>();
  const needsCheck =
    toolNames.has('add_to_review') &&
    toolNames.has('lookup_word') &&
    /(?:\b(?:add|save|put)\b[^.!?]*\breview\b.*\b(?:verify|double[ -]check|check (?:the )?dictionary again)\b|(?:加入|添加|放入|加到|保存到|存入).*?[复複][习習].*?(?:确认|確認|核实|核實|验证|驗證|查證|查证))/iu.test(
      question,
    );
  const saved = new Set<string>();
  const checked = new Set<string>();
  let partialSave = false;
  let rejectedAction = false;
  const invalidActions = new Set<string>();
  const failedWrites = new Map<string, ToolOutcome>();
  const summaries: string[] = [];
  const toolResults: string[] = [];
  let final: ChatResult | null = null;
  let rounds = 0;
  let completionTokens = 0;
  while (rounds < maxRounds) {
    rounds += 1;
    const history = fitHistory([...options.history, ...added], budget, preferredBudget);
    if (history.reduce((sum, m) => sum + messageTokens(m), 0) > budget) {
      if (!added.length) {
        throw new AiError(
          'server',
          'This message exceeds conversation memory. Shorten it or choose a larger context in AI settings.',
        );
      }
      // Never replay a question without the results of its in-flight actions.
      interrupted = true;
      summaries.push('Conversation memory is full. Please ask for the remaining steps separately.');
      break;
    }
    const messages: ChatMessage[] = [{ role: 'system', content: system }, ...history];
    // After a storage failure use verified summaries for display and history.
    // Still allow other tools, e.g. a fallback the learner requested.
    const request =
      requests + 1 === maxRounds
        ? { ...options, tools: [] }
        : failedWrites.size
          ? { ...options, tools: options.tools.filter((t) => !failedWrites.has(t.name)) }
          : options;
    const attempt = { ...request, provider };
    if (
      needsCheck ||
      previewOnly ||
      chatOnly ||
      noTools ||
      singlePractice ||
      partialSave ||
      rejectedAction ||
      invalidActions.size ||
      failedWrites.size ||
      unresolvedReads.size ||
      requests + 1 === maxRounds
    )
      delete attempt.onText;
    let result: ChatResult;
    try {
      result = await askWithRetry(attempt, messages);
    } catch (error) {
      if (error !== exhausted) throw error;
      interrupted = true;
      summaries.push('I reached the response limit. Please ask for one step at a time.');
      final ??= { content: '', reasoning: '', toolCalls: [], usage: null, finish: 'length', ms: 0 };
      break;
    }
    final = result;
    completionTokens += result.usage?.completion ?? 0;
    if (result.toolCalls.length === 0) break;
    actions += result.toolCalls.length;
    if (result.finish === 'length' || result.finish === 'other') {
      summaries.push('The response was cut off, so I skipped the incomplete actions.');
      interrupted = true;
      break;
    }
    if (requests >= maxRounds || remaining <= 0 || actions > MAX_ACTIONS) {
      // A provider can still emit calls with tools disabled. None were executed.
      summaries.push('I reached the action limit and skipped the last request.');
      interrupted = true;
      break;
    }
    const assistant: ChatMessage = {
      role: 'assistant',
      content:
        needsCheck ||
        partialSave ||
        failedWrites.size ||
        unresolvedReads.size ||
        rejectedAction ||
        invalidActions.size
          ? ''
          : result.content,
      toolCalls: result.toolCalls,
    };
    added.push(assistant);
    let fresh = 0;
    let misses = 0;
    for (const call of result.toolCalls) {
      if (options.signal?.aborted) {
        break;
      }
      const term = lookupTerm(call);
      const key = term ? JSON.stringify([call.name, { word: term }]) : callKey(call);
      const before = ran.get(key);
      let content: string;
      const failed = failedWrites.get(call.name);
      if (noTools) {
        blockedPreviewAction = true;
        const reason =
          'No tool actions were run. The learner requested an answer from the conversation.';
        content = JSON.stringify({ error: reason });
        summaries.push(reason);
        assistant.content = '';
      } else if (singlePractice && toolSpec(call.name)?.writes) {
        blockedPreviewAction = true;
        const reason = 'Nothing was saved. The learner requested one exercise in chat.';
        content = JSON.stringify({ error: reason });
        summaries.push(reason);
        assistant.content = '';
      } else if (previewOnly && toolSpec(call.name)?.writes) {
        blockedPreviewAction = true;
        const reason =
          'Nothing was saved. The learner requested a preview and has not approved saving yet.';
        content = JSON.stringify({ error: reason });
        summaries.push(reason);
        assistant.content = '';
      } else if (chatOnly && PAGE_ACTIONS.has(call.name)) {
        blockedPreviewAction = true;
        const reason = 'The page was not opened. The learner asked to stay on the current page.';
        content = JSON.stringify({ error: reason });
        summaries.push(reason);
        assistant.content = '';
      } else if (failed) {
        content = JSON.stringify(failed.result);
      } else if (singlePractice && practiceResult) {
        content = JSON.stringify({
          summary: practiceResult.summary,
          note: 'The requested exercise is already shown. No additional action was run.',
        });
        assistant.content = '';
      } else if (before) {
        content = JSON.stringify({
          summary: before.summary,
          note: before.retryableRead
            ? 'No more retries are available. Report the recorded read failure.'
            : 'You already did this. Now answer the learner in words.',
        });
      } else if (term && missedRounds >= 2 && !namedTerm(question, term)) {
        // Preserve explicit lists and fallback actions. Stop invented variants after two empty rounds.
        content = JSON.stringify({
          error: 'No more search variants. Report the dictionary results already available.',
        });
      } else {
        fresh += 1;
        const reason = 'This action is unavailable for this request.';
        let outcome: ToolOutcome = offered.some((tool) => tool.name === call.name)
          ? await runTool(call.name, call.arguments, options.ctx)
          : { ok: false, summary: reason, result: { error: reason } };
        const attemptedRetry =
          canRetryRead &&
          outcome.retryableRead === true &&
          actions < MAX_ACTIONS &&
          !options.signal?.aborted;
        if (attemptedRetry) {
          options.onTool?.({ call, outcome });
          actions += 1;
          outcome = await runTool(call.name, call.arguments, options.ctx);
        }
        if (outcome.ok && outcome.action?.kind === 'practice' && call.name === 'make_practice') {
          practiceResult = outcome;
        }
        if (outcome.writeFailed) failedWrites.set(call.name, outcome);
        if (toolSpec(call.name)?.writes || PAGE_ACTIONS.has(call.name)) {
          if (outcome.ok) {
            invalidActions.delete(call.name);
          } else {
            assistant.content = '';
            if (outcome.invalidArguments) invalidActions.add(call.name);
            else rejectedAction = true;
          }
        }
        if (outcome.retryableRead || (attemptedRetry && !outcome.ok)) unresolvedReads.add(key);
        if (outcome.ok && outcome.action?.kind === 'added') {
          const data = outcome.result as {
            added: string[];
            alreadyInReview: string[];
            notInDictionary?: string[];
          };
          if (data.notInDictionary?.length) {
            partialSave = true;
            assistant.content = '';
          }
          for (const word of [...data.added, ...data.alreadyInReview]) {
            // A pre-save lookup is not evidence of a successful post-save check.
            if (saved.has(word)) continue;
            saved.add(word);
            for (const [lookup, forms] of lookedUp) {
              if (forms.includes(word)) ran.delete(lookup);
            }
          }
        }
        if (term && outcome.ok) {
          const data = outcome.result as {
            simplified?: string;
            traditional?: string;
            inReview?: boolean;
          };
          if (data.simplified && data.traditional) {
            lookedUp.set(key, [data.simplified, data.traditional]);
            const form =
              options.ctx.settings().track === 'cantonese' ? data.traditional : data.simplified;
            if (needsCheck && data.inReview && saved.has(form)) checked.add(form);
          }
        }
        if (outcome.lookupMiss) misses += 1;
        if (term && outcome.ok) found.add(term);
        ran.set(key, outcome);
        summaries.push(outcome.summary);
        options.onTool?.({ call, outcome });
        if (attemptedRetry || outcome.retryableRead) {
          const details =
            outcome.result && typeof outcome.result === 'object' && !Array.isArray(outcome.result)
              ? outcome.result
              : { result: outcome.result };
          content = JSON.stringify({
            ...details,
            retryAttempted: attemptedRetry,
            retryable: false,
            next: outcome.ok
              ? 'The read succeeded. Explain the result naturally without repeating the read or listing receipt fields.'
              : 'No retry is available. Report the read failure.',
          });
        } else {
          content = JSON.stringify(outcome.result);
        }
        toolResults.push(content);
      }
      added.push({ role: 'tool', toolCallId: call.id, name: call.name, content });
    }
    if (singlePractice && practiceResult) {
      // The exercise itself contains the requested interaction, including answer checking.
      // Do not ask the model for another action or let it reveal the exercise answers.
      assistant.content = '';
      break;
    }
    missedRounds = misses === fresh ? missedRounds + 1 : 0;
    if (fresh === 0) {
      // Discard any unverified claim accompanying the ignored calls.
      assistant.content = '';
      interrupted = true;
      break;
    }
  }
  if (needsCheck && (partialSave || !saved.size || checked.size !== saved.size)) {
    interrupted = true;
    summaries.push('I could not verify the requested review status.');
  }
  const answer = final?.content ?? '';
  const completedPractice = singlePractice && practiceResult !== undefined;
  const fallback =
    !completedPractice &&
    (interrupted ||
      blockedPreviewAction ||
      partialSave ||
      rejectedAction ||
      invalidActions.size > 0 ||
      echoesHeadword(answer, found) ||
      failedWrites.size > 0 ||
      unresolvedReads.size > 0 ||
      (isEmptyReply(answer, toolNames) && summaries.length > 0));
  let reply = fallback ? [...new Set(summaries)].join(' ') : answer;
  if (singlePractice && practiceResult) {
    const chinese = /\p{Script=Han}/u.test(learner) && !/\b(?:one|single)\b/i.test(learner);
    const settings = options.ctx.settings();
    const cantonese = settings.track === 'cantonese';
    const traditional = settings.script === 'traditional';
    const data = practiceResult.result as { leftOut?: string[] };
    const skipped = data.leftOut?.join('、');
    reply = chinese
      ? cantonese
        ? '練習準備好喇，喺下面試吓啦。'
        : traditional
          ? '練習準備好了，請在下方作答。'
          : '练习准备好了，请在下方作答。'
      : 'Your exercise is ready. Try it below.';
    if (skipped) {
      reply += chinese
        ? traditional || cantonese
          ? `字典未收錄：${skipped}。`
          : `词典未收录：${skipped}。`
        : ` Words missing from the dictionary: ${skipped}.`;
    }
  }
  added.push({ role: 'assistant', content: reply });
  if (completedPractice && final) {
    final = { ...final, content: reply, toolCalls: [], reasoning: '', finish: 'stop' };
  } else if (fallback && final) {
    final = { ...final, content: reply, toolCalls: [], reasoning: '' };
  }
  return {
    added,
    final: final as ChatResult,
    reply,
    fallback,
    ...(completedPractice ? { completedByApp: 'practice' as const } : {}),
    rounds,
    completionTokens,
    toolResults,
  };
}

/** Chinese in a reply that the dictionary does not know (see facts.ts for every check). */
export function unknownChinese(text: string, dictionary: Dictionary): string[] {
  return notWords(text, dictionary);
}
