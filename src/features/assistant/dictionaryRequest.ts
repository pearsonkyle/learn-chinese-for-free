import type { ToolDefinition } from '../../ai/types';

/** A learner asking for a definition can stay in the conversation. Leave
 * mixed navigation, exercises and account questions on the general route. */
export function dictionaryRequest(question: string, tools: readonly ToolDefinition[]) {
  if (
    !/\b(?:look\s*up|(?:in|check) (?:the |your |a )?dictionary|definition of|meaning of)\b|查(?:一下|一查|下)?(?:词|詞|字)|查.*[字词詞]典|查(?:一下)?[“「]?\p{Script=Han}{1,12}[”」]?的(?:拼音|讀音|读音)/iu.test(
      question,
    )
  )
    return;
  if (
    /\b(?:open|show|offline|visit|go|navigate|take me|bring me|switch|page|lesson|exercise|quiz|practice|draw|write|progress|explain|translate|compare|grammar|start|talk|where (?:can|do|should))\b|[带帶]我|打[开開]|[进進]入|跳[转轉]|切[换換]|[页頁]|[课課]|[练練][习習]|[测測][验驗]|[进進]度|翻[译譯]|解[释釋]|[语語]法|(?:在|到|去)哪[里裡裏儿兒]|(?:喺|去)邊度/iu.test(
      question,
    )
  )
    return;
  const names = ['lookup_word'];
  const noWrite =
    /\b(?:do not|don['’]t|never|without|no|avoid)\b|不要|不用|别|別|无需|無需|唔好/iu.test(
      question,
    );
  const note =
    /\b(?:create|make|save|add|take)\b[^.!?]*\bnotes?\b|(?:保存|做|建|記|记).*?[笔筆][记記]/iu.test(
      question,
    );
  if (
    !noWrite &&
    (/\b(?:add|save|put)\b[^.!?]*\b(?:review|flashcards?)\b|收藏|(?:加入|添加|放入|保存).*?(?:[复複][习習]|生[词詞])/iu.test(
      question,
    ) ||
      (!note && /\bsave (?:it|this|the word)\b/iu.test(question)))
  )
    names.push('add_to_review');
  if (!noWrite && note) names.push('make_note');
  const selected = tools.filter((tool) => names.includes(tool.name));
  if (!selected.some((tool) => tool.name === 'lookup_word')) return;
  const verify =
    !note &&
    !/\b(?:if|unless|before)\b|如果|要是/iu.test(question) &&
    selected.some((t) => t.name === 'add_to_review') &&
    /\b(?:verify|double[ -]check|check (?:the )?dictionary again)\b|再查.*(?:确认|確認)/iu.test(
      question,
    );
  const alternatives =
    /\b(?:otherwise|instead|backup|fallback|if (?:absent|missing|not found|unavailable))\b|改查|再查|换成|換成|试试|試試/iu.test(
      question,
    );
  return {
    tools: selected,
    system:
      verify && (!alternatives || /再查.*(?:确认|確認)/u.test(question))
        ? 'Follow the requested order. Save once with add_to_review, then verify with lookup_word on that same word. Confirm only if inReview is true.'
        : alternatives
          ? 'Look up the first term now. If it is missing, try only the next alternative explicitly named by the learner. Search each term once. The app handles authorised temporary retries. Stop at the first match or when the list ends. Report the result honestly. Save only if requested.'
          : 'Look up the requested word once. The app handles authorised temporary retries. Report a missing entry honestly and stop. Include the requested reading and meaning from the dictionary. Only save if asked. After saving, include both the lookup information and the save result.',
  };
}
