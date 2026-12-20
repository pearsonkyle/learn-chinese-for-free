import { learnerText } from './prompt';
import { parseTranslationRequest } from './translationRequest';
import type { ChatMessage } from './types';

const traditionalMandarin = 'Mandarin in Traditional Chinese';
const simplifiedMandarin = 'Mandarin in Simplified Chinese';
const hongKongCantonese = 'colloquial Hong Kong Cantonese in Traditional Chinese';
const targets: Readonly<Record<string, string>> = {
  english: 'English',
  英文: 'English',
  英语: 'English',
  英語: 'English',
  mandarin: simplifiedMandarin,
  'simplified mandarin': simplifiedMandarin,
  'simplified chinese': simplifiedMandarin,
  普通话: simplifiedMandarin,
  普通話: simplifiedMandarin,
  简体中文: simplifiedMandarin,
  簡體中文: simplifiedMandarin,
  'traditional mandarin': traditionalMandarin,
  'traditional chinese': traditionalMandarin,
  繁体中文: traditionalMandarin,
  繁體中文: traditionalMandarin,
  cantonese: hongKongCantonese,
  'hong kong cantonese': hongKongCantonese,
  'colloquial hong kong cantonese': hongKongCantonese,
  粤语: hongKongCantonese,
  粵語: hongKongCantonese,
  广东话: hongKongCantonese,
  廣東話: hongKongCantonese,
};

const direct =
  /^translate(?: (?:this|the following)(?: (?:sentence|passage|text))?)? (?:to|into) ([a-z ]+)(?:[.:])?(?:[ ]+(?:give|return) (?:only the translation|the translation only)\.)?[ \t]*\r?\n([\s\S]+)$/iu;
const change =
  /^(?:change|switch) (?:the )?target(?: language)? to ([a-z ]+)(?:[.!](?:[ ]+translate the original (?:sentence|passage|text)(?: and preserve its meaning)?[.!])?)?$/iu;
const localizedChange =
  /^(?:请|請|唔該)?\s*(?:把|將|将)?\s*(?:翻[译譯])?目[标標](?:[语語]言)?\s*(?:改[成为為]|[换換转轉][成做])\s*([\p{Script=Han}]+)[。！.!]?$/u;
const translateAgain =
  /^(?:请|請|唔該)?\s*改用\s*([\p{Script=Han}]+?)\s*翻[译譯](?:原文|原句)[。！.!]?$/u;

function changedTarget(question: string): string | undefined {
  const match =
    change.exec(question) ?? localizedChange.exec(question) ?? translateAgain.exec(question);
  return match?.[1] ? targets[match[1].trim().toLowerCase()] : undefined;
}

export function translationTurn(
  history: readonly ChatMessage[],
): { target: string; passage: string } | undefined {
  const latest = history.at(-1);
  if (latest?.role !== 'user' || latest.attachments?.length) return;
  const ask = learnerText(latest.content).trim();
  const first = direct.exec(ask);
  const firstTarget = first?.[1] && targets[first[1].trim().toLowerCase()];
  if (firstTarget && first[2]?.trim()) return { target: firstTarget, passage: first[2].trim() };
  const standalone = parseTranslationRequest(ask);
  if (standalone) return { target: standalone.target, passage: standalone.source };

  const target = changedTarget(ask);
  if (!target) return;
  for (let i = history.length - 2; i >= 0; i -= 1) {
    const earlier = history[i];
    if (earlier?.role !== 'user') continue;
    if (earlier.attachments?.length) return;
    const original = learnerText(earlier.content).trim();
    if (changedTarget(original)) continue;
    const standalone = parseTranslationRequest(original);
    if (standalone) return { target, passage: standalone.source };
    const match = direct.exec(original);
    if (match?.[1] && targets[match[1].trim().toLowerCase()] && match[2]?.trim()) {
      return { target, passage: match[2].trim() };
    }
    // A new topic breaks the chain of translation requests.
    return;
  }
}
