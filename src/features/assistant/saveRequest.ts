import { toolSpec } from '../../ai/toolspec';
import type { ToolOutcome } from '../../ai/tools';
import type { ChatMessage } from '../../ai/types';

type SaveAction =
  | { name: 'add_to_review'; args: { words: string[] } }
  | { name: 'make_note'; args: { title: string; body: string } };

export type SaveRequest = SaveAction & { acknowledgement?: string };

/** A literal copy request with its own text. Nothing in that text is an action. */
export function copyDraft(question: string): string | undefined {
  const newline = question.indexOf('\n');
  if (newline < 0) return;
  const instruction = question.slice(0, newline).trim();
  const copy =
    /^(?:please )?copy (?:this|the following) (?:draft|text) (?:to|into) (?:the )?chat (?:as written|verbatim)[.!]\s*(?:do not|don't|don’t) save anything yet[.!]?$/iu;
  const chinese =
    /^(?:請|请)?把下面的草稿原[样樣][发發]在[对對][话話][里裏裡][，。]\s*(?:暂时|暫時)不要保存任何(?:内容|內容)[。！.]?$/u;
  const cantonese = /^(?:唔該)?原文照抄喺對話入面[，。]\s*暫時唔好儲任何嘢[。！.]?$/u;
  if (!copy.test(instruction) && !chinese.test(instruction) && !cantonese.test(instruction)) return;
  const text = question.slice(newline + 1);
  return text.trim() ? text : undefined;
}

function reviewWords(text: string): string[] | undefined {
  const parts = text.split(/[,，、]|\s+and\s+|(?<=[」”])\s*(?:和|同)\s*(?=[「“])/iu);
  const words = parts.map((part) => part.trim().replace(/^[「“]|[」”]$/gu, ''));
  // An unpunctuated conjunction may be part of a word. Leave ambiguous lists to Mo.
  if (parts.some((part) => /和|同/u.test(part) && !/^[「“][^」”]+[」”]$/u.test(part.trim())))
    return;
  if (words.every((word) => /^\p{Script=Han}{1,12}$/u.test(word))) return words;
}

function draftAction(text: string): SaveAction | undefined {
  const review = /^(?:Review draft|复习草稿|複習草稿|溫習草稿)[:：]\s*(.+)$/iu.exec(text);
  if (review?.[1]) {
    const words = reviewWords(review[1]);
    if (words) return { name: 'add_to_review', args: { words } };
  }
  const note =
    /^(?:Title|标题|標題)[:：][ \t]*(.+)\r?\n(?:Body|正文|內文|内文)[:：][ \t]*([\s\S]+)$/iu.exec(
      text,
    );
  if (note?.[1] && note[2]) return { name: 'make_note', args: { title: note[1], body: note[2] } };
}

function directAction(text: string): SaveAction | undefined {
  const review =
    /^(?:please )?(?:add|save) (.+?) to (?:my |the )?review(?: list)?(?: now)?[.!]?$/iu.exec(
      text,
    ) ??
    /^(?:请|請)?(?:现在|現在)?把(.+?)(?:加入|加到|添加到|保存到)(?:我的)?[复複][习習](?:列表|清[单單])?[。！.]?$/u.exec(
      text,
    ) ??
    /^(?:而家)?(?:幫我)?將(.+?)(?:加落|加入)(?:溫習|複習)(?:清單|列表)?[。！.]?$/u.exec(text);
  if (review?.[1]) {
    const unquoted = text.replace(/“[^”]*”|「[^」]*」/gu, '');
    if (/(?:不要|不用|不必|别|別|唔好|唔使|咪|切勿|先不|暫時|暂时)/u.test(unquoted)) return;
    const words = reviewWords(review[1]);
    if (words) return { name: 'add_to_review', args: { words } };
  }
  const note =
    /^(?:please )?save a note titled [“"]([^”"\n]+)[”"] with (?:exactly )?this body: [“"]([^”"\n]+)[”"][.!]?$/iu.exec(
      text,
    ) ??
    /^(?:请|請)?现在保存标题为“([^”\n]+)”，正文原样写“([^”\n]+)”[。！.]?$/u.exec(text) ??
    /^(?:而家)?儲低一篇標題係「([^」\n]+)」嘅筆記，內文照寫「([^」\n]+)」[。！.]?$/u.exec(text);
  if (note?.[1] && note[2]) return { name: 'make_note', args: { title: note[1], body: note[2] } };
}

/** Only unambiguous explicit saves, or approval of the immediately preceding literal draft. */
export function explicitSaveRequest(
  question: string,
  history: readonly ChatMessage[],
  disabled: readonly string[],
): SaveRequest | undefined {
  const confirmation =
    /\s*(?:When the save succeeds, reply only [“"]([^”"\n]{1,40})[”"]|保存成功后只回答[“「]([^”」\n]{1,40})[”」]|儲好之後淨係答「([^」\n]{1,40})」)[。！.!]?$/iu.exec(
      question,
    );
  const text = confirmation ? question.slice(0, confirmation.index).trim() : question.trim();
  const requestedAcknowledgement = confirmation?.[1] ?? confirmation?.[2] ?? confirmation?.[3];
  const acknowledgement =
    requestedAcknowledgement &&
    /^(?:saved|done|added|ok(?:ay)?|success|已保存|保存成功|已加入|已加好|已儲低|儲好|搞掂)[.!。！]?$/iu.test(
      requestedAcknowledgement,
    )
      ? requestedAcknowledgement
      : undefined;
  let action = directAction(text);
  if (
    !action &&
    /^(?:(?:please )?save (?:that|this|the) draft now[.!]?|现在保存刚才的草稿[。！.]?|而家儲低嗰份草稿[。！.]?)$/iu.test(
      text,
    )
  ) {
    const prior = history.at(-2);
    const shown = history.at(-1);
    if (
      prior?.role === 'user' &&
      !prior.attachments?.length &&
      shown?.role === 'assistant' &&
      !shown.toolCalls?.length
    ) {
      const draft = copyDraft(prior.content);
      if (draft !== undefined && draft === shown.content) action = draftAction(draft);
    }
  }
  if (
    !action ||
    disabled.includes(action.name) ||
    !toolSpec(action.name)?.args.safeParse(action.args).success
  )
    return;
  return { ...action, ...(acknowledgement ? { acknowledgement } : {}) };
}

/** Report only the verified data returned by the local write handler. */
export function saveReply(
  request: SaveRequest,
  outcome: ToolOutcome,
  locale: 'en' | 'zh-Hans' | 'zh-Hant',
): string {
  const result = outcome.result;
  if (!outcome.ok || result === null || typeof result !== 'object') return outcome.summary;
  const missing =
    'notInDictionary' in result && Array.isArray(result.notInDictionary)
      ? result.notInDictionary
      : [];
  if (!missing.length && request.acknowledgement) return request.acknowledgement;
  if (locale === 'en') return outcome.summary;
  if (request.name === 'make_note') {
    if (outcome.action?.kind !== 'note') return outcome.summary;
    return locale === 'zh-Hans'
      ? `已保存笔记“${outcome.action.title}”。`
      : `已儲低筆記「${outcome.action.title}」。`;
  }
  if (
    !('added' in result) ||
    !Array.isArray(result.added) ||
    !('alreadyInReview' in result) ||
    !Array.isArray(result.alreadyInReview)
  )
    return outcome.summary;
  const added = result.added.join('、');
  const already = result.alreadyInReview.join('、');
  const unknown = missing.join('、');
  return locale === 'zh-Hans'
    ? [
        added && `新加入复习：${added}。`,
        already && `已在复习中：${already}。`,
        unknown && `词典中没有：${unknown}。`,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        added && `新加入溫習：${added}。`,
        already && `本身喺溫習清單：${already}。`,
        unknown && `字典搵唔到：${unknown}。`,
      ]
        .filter(Boolean)
        .join('\n');
}
