import { learnerText } from './prompt';
import type { ChatMessage } from './types';

function words(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((word) => typeof word === 'string');
}

/** Scope an explicitly receipt-only follow-up to the verified review result. */
export function receiptScope(history: readonly ChatMessage[]): ChatMessage[] | undefined {
  const latest = history.at(-1);
  if (latest?.role !== 'user' || latest.attachments?.length) return;
  const question = learnerText(latest.content).trim();
  // Both clauses matter. Ordinary questions about reviews and requests to
  // take another action still need the normal conversation and tools.
  const english =
    /^(?:please\s+)?(?:based only on|according to|use only|from) (?:the )?(?:last|latest|most recent) review receipt\b/i.test(
      question,
    ) &&
    /(?:\bdo not call any tools(?: or save anything)?|\bno (?:more )?tool calls)[.!]?$/i.test(
      question,
    );
  const chinese =
    /^(?:请|請|唔該)?\s*(?:只|僅|仅)?(?:根据|根據|按照|按|睇|用|照)(?:刚才|剛才|上次|最近|最新|啱啱|頭先)(?:那|嗰)?(?:张|張|份|次)?(?:复习|複習|温习|溫習)(?:记录|記錄|收据|收據|結果|结果)/u.test(
      question,
    ) &&
    /(?:不要|别|別|唔好|唔使|咪)(?:再)?(?:调用|調用|使用|用)(?:任何)?工具[。！.!]?$/.test(question);
  if (!english && !chinese) return;

  const unavailable: ChatMessage[] = [
    { role: 'user', content: `[Verified review receipt]\nnull\n\n${question}` },
  ];
  const previous = history.slice(0, -1);
  const index = previous
    .map((message) => message.role === 'tool' && message.name === 'add_to_review')
    .lastIndexOf(true);
  const result = previous[index];
  if (result?.role !== 'tool' || !result.toolCallId) return unavailable;
  const request = previous
    .slice(0, index)
    .some(
      (message) =>
        message.role === 'assistant' &&
        message.toolCalls?.some(
          (call) => call.id === result.toolCallId && call.name === 'add_to_review',
        ),
    );
  if (!request) return unavailable;
  try {
    const value: unknown = JSON.parse(result.content);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return unavailable;
    const data = value as Record<string, unknown>;
    if (
      !words(data['added']) ||
      !words(data['alreadyInReview']) ||
      (data['notInDictionary'] !== undefined && !words(data['notInDictionary']))
    )
      return unavailable;
    const receipt = JSON.stringify({
      added: data['added'],
      alreadyInReview: data['alreadyInReview'],
      notInDictionary: data['notInDictionary'] ?? [],
    });
    return [{ role: 'user', content: `[Verified review receipt]\n${receipt}\n\n${question}` }];
  } catch {
    return unavailable;
  }
}
