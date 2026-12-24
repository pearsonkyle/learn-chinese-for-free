import { readingWords, type ReadingWord } from '../translator/readings';
import type { Dictionary } from '../../engines/dictionary/dictionary';
import { translationRequest } from '../../ai/translationRequest';
import { meaningRequest } from './quickMeaning';
import type { ChatMessage } from '../../ai/types';
import { TONE_SETS } from '../speak/toneDrills';
import type { PromptOptions } from '../../ai/prompt';

function isNegative(text: string) {
  return /\b(?:not|never|cannot|\w+n['’]t)\b|没有|沒有|没去|沒去/iu.test(text);
}

/** Conversation practice needs the previous exchange but no navigation or writes. */
export function practicePrompt(
  question: string,
  { track, script, locale }: PromptOptions,
  history: readonly ChatMessage[] = [],
) {
  if (
    meaningRequest(question) ||
    /\b(?:look\s*up|dictionary)\b|[字词詞]典/iu.test(question) ||
    /\b(?:open|navigate|save|add|quiz|start|flashcards?|notes?|page|exercise|activity)\b|打开|打開|存到|保存|笔记|筆記|测验|測驗/i.test(
      question,
    )
  )
    return;
  const spoken =
    /\b(?:ask me|tell me|say (?:that|it|this|the opposite)|talk to me|respond|reply|chat with me) in (?:chinese|mandarin|cantonese)\b|\bhow (?:do|would|can) (?:you|i|we) say\b|用(?:中文|普通话|普通話|粤语|粵語|廣東話)(?:問我|问我|跟我|和我|說|说)|怎[么麼]用(?:中文|普通话|普通話|粤语|粵語)/iu.test(
      question,
    );
  const cantonese = cantonesePractice(question, track);
  if (!spoken && !(cantonese && /\bjyutping\b|粵拼|粤拼/iu.test(question))) return;
  const reply =
    locale === 'en'
      ? 'English'
      : locale === 'zh-Hant'
        ? 'Traditional Chinese'
        : 'Simplified Chinese';
  const asking = /\bask me in|問我|问我/iu.test(question);
  if (!cantonese) {
    let task = 'Translate the requested sentence into Chinese. Keep the same speaker.';
    if (asking) {
      task = 'Ask one direct question in Chinese. Never guess the answer. End with ？';
      if (/\bhow old\b|几岁|幾歲|多大年纪|多大年紀/iu.test(question)) {
        task +=
          script === 'traditional' ? ' 問年齡用「幾歲」或「多大」。' : ' 问年龄用“几岁”或“多大”。';
      }
    } else if (/\bsay the opposite in\b|相反/iu.test(question)) {
      const previous = history.at(-1);
      const negative = previous?.role === 'assistant' && isNegative(previous.content);
      task = negative
        ? 'Write the affirmative version of the last sentence. Remove negation. Use 了 for a completed action. Keep the same speaker, object and time.'
        : 'Reverse the previous statement. Keep its speaker, object and time. Change a negative to an affirmative and vice versa.';
    } else if (/\b(?:using|include|use|with) (?:his|her|their|its|the) name\b/iu.test(question)) {
      task += ' Begin with the actual name from the earlier conversation in place of a pronoun.';
    }
    return (
      task +
      ' Use ' +
      script +
      ' Chinese characters first. Put tone-marked pinyin on the next line. No explanation.'
    );
  }
  const words = new Set(question.toLowerCase().match(/[a-z]{4,}/g));
  const examples = TONE_SETS.find((set) => set.id === 'cantonesePairs')?.items ?? [];
  const ranked = examples
    .map((item) => ({
      item,
      score: (item.gloss.match(/[a-z]{4,}/g) ?? []).filter((word) => words.has(word)).length,
    }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0]?.score ?? 0;
  const reference = ranked
    .filter(({ score }) => score === best)
    .map(({ item }) => item.gloss + ' = ' + item.text + ' (' + item.readings.join(' ') + ')')
    .join('\n');
  return `Answer in spoken Cantonese. Give one phrase in Traditional Chinese with numbered Jyutping. Use the course wording exactly when it applies. If needed, explain briefly in ${reply}. Do not invent examples.\nCourse phrases\n${reference}`;
}

/** Preserve the source and translation together. The short instruction stays
 * next to the learner's request and is never saved in their conversation. */
export function practiceTurns(question: string, history: readonly ChatMessage[]): ChatMessage[] {
  const request = history.at(-2);
  const reply = history.at(-1);
  let content = question;
  if (
    /\bsay the opposite in\b/iu.test(question) &&
    request?.role === 'user' &&
    translationRequest(request.content) &&
    reply?.role === 'assistant' &&
    !reply.toolCalls?.length &&
    reply.content.trim() &&
    isNegative(reply.content)
  ) {
    content += '\nUse an affirmative sentence. 改成肯定句。';
  }
  return [...history, { role: 'user', content }];
}

export function cantonesePractice(question: string, track: PromptOptions['track']) {
  return (
    /\b(?:jyutping|cantonese)\b|粤语|粵語|廣東話|广东话/i.test(question) ||
    (track === 'cantonese' && !/\bmandarin\b|普通话|普通話/i.test(question))
  );
}

/** Display only. Keep the model response and spoken text unchanged. */
export function practiceReading(text: string, dictionary: Dictionary) {
  const sentence = text.trim();
  if (!/^[\p{Script=Han}，。？！、；：…\s]+$/u.test(sentence)) return [];
  const words = readingWords(sentence, dictionary, 'pinyin');
  if (
    words.some((word) => !word.hanzi || word.syllables.some((s) => /\p{Script=Han}/u.test(s.text)))
  )
    return [];
  return words;
}

/** A short course phrase can be read even before the full dictionary is cached. */
export function courseJyutping(reply: string): ReadingWord[] {
  const phrase = /^([\p{Script=Han}]+)([。！？]?)$/u.exec(reply.trim());
  if (!phrase) return [];
  const word = TONE_SETS.find((set) => set.id === 'cantonesePairs')?.items.find(
    (item) => item.text === phrase[1],
  );
  if (!word) return [];
  return [
    {
      hanzi: word.text,
      gloss: word.gloss,
      syllables: word.readings.map((text, i) => ({ text, tone: word.tones[i] ?? 0 })),
      after: phrase[2] ?? '',
    },
  ];
}
