import type { Dictionary } from '../engines/dictionary/dictionary';
import { segment } from '../engines/dictionary/segment';
import { markedWord, parseSyllable, readSyllable } from '../engines/romanise/pinyin';

/**
 * Checks a model's reply against the app's own data before the learner reads
 * it, so a small model's slips are pointed out instead of being learned:
 * Chinese that is not a word, a reading that is not the dictionary's, and
 * numbers about the learner that no tool gave it.
 */

export interface ReadingSlip {
  /** The Chinese as written in the reply. */
  text: string;
  /** The reading the model gave. */
  said: string;
  /** The dictionary's reading. */
  expected: string;
}

export interface ReplyCheck {
  notWords: string[];
  /** Chinese given a meaning as if it were a word, though the dictionary has no such word. */
  guesses: string[];
  readings: ReadingSlip[];
  /** Claims such as "you know 50 words" whose number no tool result holds. */
  numbers: string[];
}

const TONE_MARK = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/;

/** Chinese followed by a reading in brackets: 咖啡 (kāfēi), 咖啡（ka1 fei1）. */
const PAIR = /(\p{Script=Han}+)["'”’」』]?\s*[(（]\s*([^()（）\p{Script=Han}]{1,80}?)\s*[)）]/gu;

/** A reading that has tones, so English glosses in brackets are left alone. */
function looksLikeReading(text: string): boolean {
  return (
    /^[a-zA-ZüÜāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ:1-5\s'’·-]+$/.test(text) &&
    (TONE_MARK.test(text) || /[a-z][1-5]/i.test(text))
  );
}

interface Letter {
  ch: string;
  tone: number;
}

/** The reading's letters in order, each with the tone written on or after it. */
function lettersOf(said: string): Letter[] {
  const out: Letter[] = [];
  const text = said.normalize('NFC').toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
  for (const ch of text) {
    if (TONE_MARK.test(ch)) {
      const { base, tone } = readSyllable(ch);
      out.push({ ch: base, tone });
    } else if (/[1-5]/.test(ch)) {
      // A tone number belongs to the syllable just written: put it on its last letter.
      const last = out.at(-1);
      if (last) {
        last.tone = Number(ch);
      }
    } else if (/[a-zü]/.test(ch)) {
      out.push({ ch, tone: 0 });
    }
  }
  return out;
}

interface Syllable {
  base: string;
  tone: number;
  /** 一 and 不 change tone with the next syllable, so any tone is fine. */
  free: boolean;
}

/** Every way the dictionary reads a run of Chinese, capped so a long sentence stays cheap. */
function readingsOf(text: string, dictionary: Dictionary): Syllable[][] | null {
  let options: Syllable[][] = [[]];
  for (const token of segment(text, dictionary)) {
    if (!token.han) {
      continue;
    }
    const entries = dictionary.lookup(token.text);
    if (entries.length === 0) {
      return null;
    }
    const chars = Array.from(token.text);
    const readings = [
      ...new Set(entries.map((entry) => entry.pinyin.toLowerCase().replace(/u:/g, 'ü'))),
    ]
      .slice(0, 4)
      .map((pinyin) =>
        pinyin
          .split(/\s+/)
          .filter(Boolean)
          .map((syllable, index) => {
            const parsed = parseSyllable(syllable);
            const char = chars[index] ?? '';
            return { base: parsed.base, tone: parsed.tone, free: char === '一' || char === '不' };
          }),
      );
    const next: Syllable[][] = [];
    for (const option of options) {
      for (const reading of readings) {
        if (next.length < 64) {
          next.push([...option, ...reading]);
        }
      }
    }
    options = next;
  }
  return options;
}

/** Whether the written reading is this sequence of syllables, tones included. */
function matches(letters: readonly Letter[], syllables: readonly Syllable[]): boolean {
  const bases = syllables.map((syllable) => syllable.base).join('');
  if (letters.map((letter) => letter.ch).join('') !== bases) {
    return false;
  }
  let at = 0;
  for (const [index, syllable] of syllables.entries()) {
    const part = letters.slice(at, at + syllable.base.length);
    at += syllable.base.length;
    const said = part.find((letter) => letter.tone > 0)?.tone ?? 5;
    const expected = syllable.tone;
    const nextTone = syllables[index + 1]?.tone;
    const fine =
      said === expected ||
      syllable.free ||
      // A neutral tone written with its full tone, or a full tone left unmarked.
      expected === 5 ||
      said === 5 ||
      // Third-tone sandhi: 你好 written as ní hǎo.
      (expected === 3 && said === 2 && nextTone === 3);
    if (!fine) {
      return false;
    }
  }
  return true;
}

function plain(text: string): string {
  // Markdown emphasis and code marks would hide the brackets after a word.
  return text.replace(/[*_`]/g, '');
}

/** A numbered reading can be Pinyin or Jyutping. Check complete dictionary
 * entries first, so a Cantonese tone error never suggests a Mandarin reading. */
function cantoneseReading(
  text: string,
  said: string,
  dictionary: Dictionary,
  cantonese: boolean,
): string | undefined {
  const value = said.toLowerCase().replace(/[\s'’·-]/g, '');
  if (!/^(?:[a-z]+[1-6])+$/u.test(value)) return;
  const entries = dictionary.lookup(text);
  const readings = entries.map((entry) => entry.jyutping).filter(Boolean);
  const compact = (reading: string) => reading.toLowerCase().replace(/\s/g, '');
  if (readings.some((reading) => compact(reading) === value)) return said;
  // A comparison can include a valid Mandarin example in a Cantonese turn.
  if (entries.some((entry) => compact(entry.pinyin) === value)) return said;
  const bases = (reading: string) => compact(reading).replace(/[1-6]/g, ' ');
  const candidates = readings.filter((reading) => bases(reading) === bases(value));
  const mandarin = entries.some((entry) => bases(entry.pinyin) === bases(value));
  if (cantonese || value.includes('6') || (candidates.length && !mandarin)) {
    // Abstain if the dictionary cannot resolve the word or lists multiple readings.
    const options = new Set(candidates.length ? candidates : readings);
    return options.size === 1 ? [...options][0] : said;
  }
  return undefined;
}

/** Readings in the reply that are not the dictionary's. */
export function readingSlips(
  reply: string,
  dictionary: Dictionary,
  cantonese = false,
): ReadingSlip[] {
  const slips: ReadingSlip[] = [];
  for (const match of plain(reply).matchAll(PAIR)) {
    const text = match[1] ?? '';
    const said = (match[2] ?? '').trim();
    const jyutping = cantoneseReading(text, said, dictionary, cantonese);
    if (jyutping !== undefined) {
      if (jyutping !== said) slips.push({ text, said, expected: jyutping });
      continue;
    }
    if (!looksLikeReading(said)) {
      continue;
    }
    const options = readingsOf(text, dictionary);
    if (!options || options.length === 0) {
      continue;
    }
    const letters = lettersOf(said);
    if (!options.some((syllables) => matches(letters, syllables))) {
      const first = segment(text, dictionary)
        .filter((token) => token.han && token.entry)
        .map((token) => markedWord(token.entry?.pinyin ?? ''))
        .join(' ');
      slips.push({ text, said, expected: first });
    }
  }
  return slips;
}

/** Chinese the dictionary does not know: a small model's slips, such as 呵啡 for 咖啡. */
export function notWords(reply: string, dictionary: Dictionary): string[] {
  const out = new Set<string>();
  for (const token of segment(reply, dictionary)) {
    if (token.han && !token.entry) {
      out.add(token.text);
    }
  }
  return [...out];
}

/** Chinese shown as a term: in bold, or with a reading in brackets after it. */
const BOLD = /\*\*\s*(\p{Script=Han}{2,6})\s*(?:[(（][^)）]*[)）])?\s*\*\*/gu;
const NEGATION = /\b(not|isn't|isn’t|no such|unknown|doesn't|doesn’t)\b|不是|没有|沒有|不存在/i;

function sentenceAround(text: string, index: number): string {
  const start = Math.max(
    text.lastIndexOf('.', index),
    text.lastIndexOf('。', index),
    text.lastIndexOf('\n', index),
  );
  const ends = ['.', '。', '\n', '!', '?']
    .map((mark) => text.indexOf(mark, index))
    .filter((at) => at >= 0);
  return text.slice(start + 1, ends.length > 0 ? Math.min(...ends) : text.length);
}

/**
 * "**啡茶 (fēi chá)**: coffee tea": Chinese a reply presents as a word, with
 * a reading or a meaning, that the dictionary does not have and that a tool
 * said is not a word (or that is only single characters run together).
 * A sentence that says it is not a word is left alone.
 */
export function guessedWords(
  reply: string,
  dictionary: Dictionary,
  toolResults: readonly string[],
): string[] {
  const unlisted = new Set<string>();
  for (const result of toolResults) {
    for (const match of result.matchAll(/"notAWord":"([^"]+)"/g)) {
      unlisted.add(match[1] ?? '');
    }
  }
  const out = new Set<string>();
  const consider = (text: string, index: number, source: string): void => {
    if (dictionary.has(text) || out.has(text)) {
      return;
    }
    const singles = segment(text, dictionary).every(
      (token) => token.han && token.entry && Array.from(token.text).length === 1,
    );
    if (!unlisted.has(text) && !(singles && Array.from(text).length <= 3)) {
      return;
    }
    if (!NEGATION.test(sentenceAround(source, index))) {
      out.add(text);
    }
  };
  for (const match of reply.matchAll(BOLD)) {
    consider(match[1] ?? '', match.index, reply);
  }
  const bare = plain(reply);
  for (const match of bare.matchAll(PAIR)) {
    const text = match[1] ?? '';
    const length = Array.from(text).length;
    if (length >= 2 && length <= 6 && looksLikeReading((match[2] ?? '').trim())) {
      consider(text, match.index, bare);
    }
  }
  return [...out];
}

const CLAIM =
  /(\d[\d,]*)\s+(?:of\s+(?:the\s+)?\d[\d,]*\s+)?(?:hsk\s*\d\s+)?(words?|characters?|days?|lessons?|reviews?|minutes?|cards?)\b/gi;

/**
 * "You know 50 words": numbers about the learner that are not in what the
 * tools returned this turn. Only sentences about the learner are checked.
 */
export function unsupportedNumbers(reply: string, toolResults: readonly string[]): string[] {
  const known = new Set<string>();
  for (const result of toolResults) {
    for (const number of result.match(/\d+/g) ?? []) {
      known.add(number);
    }
  }
  const out: string[] = [];
  for (const sentence of reply.split(/(?<=[.!?。！？\n])/)) {
    if (!/\b(you|your|you've|you're)\b|你/i.test(sentence)) {
      continue;
    }
    for (const match of sentence.matchAll(CLAIM)) {
      const number = (match[1] ?? '').replace(/,/g, '');
      if (!known.has(number)) {
        out.push(match[0].trim());
      }
    }
  }
  return out;
}

export function checkReply(
  reply: string,
  dictionary: Dictionary,
  toolResults: readonly string[],
  cantonese = false,
): ReplyCheck {
  return {
    notWords: notWords(reply, dictionary),
    guesses: guessedWords(reply, dictionary, toolResults),
    readings: readingSlips(reply, dictionary, cantonese),
    numbers: unsupportedNumbers(reply, toolResults),
  };
}

export function checkFound(check: ReplyCheck): boolean {
  return (
    check.notWords.length + check.guesses.length + check.readings.length + check.numbers.length > 0
  );
}
