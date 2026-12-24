import type { Dictionary } from '../../engines/dictionary/dictionary';
import { plainGloss } from '../../engines/lesson/placement';
import { markedWord } from '../../engines/romanise/pinyin';

/** Limit the shortcut to explicit single-entry requests for an English gloss. */
interface MeaningRequest {
  word: string;
  single: boolean;
  reading?: 'pinyin' | 'jyutping';
}

export function meaningRequest(text: string): MeaningRequest | undefined {
  const match =
    /^(?:translate\s+([\p{Script=Han}]{1,8})\s+(?:in)?to english|what does\s+([\p{Script=Han}]{1,8})\s+mean(?: in english)?)[.?!]?(?:\s+(one word only)[.!]?)?$/iu.exec(
      text,
    );
  const word = match?.[1] ?? match?.[2];
  if (word) return { word, single: !!match?.[3] };
  // An explicit request for the meaning and a reading of one named word can
  // use the bundled dictionary, including when the learner declines a save.
  const english =
    /^(?:what does\s+[「“"]?([\p{Script=Han}]{1,8})[」”"]?\s+mean(?: in english)?[.?!]\s*(?:give|include|tell me) (?:its )?(pinyin|jyutping)(?: too)?)(?:,?\s*(?:and )?(?:do not|don't|don’t) add it to (?:my )?review)?[.?!]?$/iu.exec(
      text,
    );
  if (english?.[1] && english[2]) {
    return {
      word: english[1],
      single: false,
      reading: english[2].toLowerCase() === 'jyutping' ? 'jyutping' : 'pinyin',
    };
  }
  const chinese =
    /^(?:请|請|唔該)?(?:帮我|幫我)?查(?:一下|吓|下)?[「“]([\p{Script=Han}]{1,8})[」”](?:喺字典嘅|嘅|的|在字典里的|在字典裏的)(意思(?:和|同|及|、)(?:[粵粤]拼|拼音)|(?:[粵粤]拼|拼音)(?:和|同|及|、)意思)(?:[，,]\s*(?:唔好|唔使|咪|不要|别|別)(?:加落|加入|加到)(?:[溫温复複][習习]))?[。！.?!]?$/u.exec(
      text,
    );
  if (chinese?.[1] && chinese[2]) {
    return {
      word: chinese[1],
      single: false,
      reading: /[粵粤]拼/u.test(chinese[2]) ? 'jyutping' : 'pinyin',
    };
  }
}

export function quickMeaning(
  { word, single, reading }: MeaningRequest,
  dictionary: Dictionary,
  track: 'mandarin' | 'cantonese' | 'both' = 'mandarin',
): string | null {
  const entries = dictionary.lookup(word);
  const entry = entries[0];
  if (entries.length !== 1 || !entry) return null;
  const meanings = entry.definitions
    .map((d) => plainGloss([d]))
    .filter((m) => m && /[a-z]/i.test(m) && !/[\p{Script=Han}[\]]/u.test(m));
  if (single) {
    const first = meanings[0]?.split(';')[0]?.trim();
    return first && /^[a-z]+$/i.test(first) ? first : null;
  }
  const romanisation =
    (reading ?? (track === 'cantonese' ? 'jyutping' : 'pinyin')) === 'jyutping'
      ? entry.jyutping
      : markedWord(entry.pinyin);
  if (!meanings.length || !romanisation) return null;
  return (
    word + ' (' + romanisation + ') — ' + Array.from(new Set(meanings)).slice(0, 3).join(' / ')
  );
}
