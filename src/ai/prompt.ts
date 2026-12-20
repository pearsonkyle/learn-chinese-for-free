import { runTool, type ToolContext } from './tools';
import type { MediaKind } from './types';

/**
 * What the model is told before each turn: who it is, how to answer, and a
 * short card about where the learner is. Kept short, because small models
 * read every word of it on every turn and follow short rules better.
 */

export interface PromptOptions {
  /** The learner's interface language. */
  locale: 'en' | 'zh-Hans' | 'zh-Hant';
  track: string;
  script: 'simplified' | 'traditional';
  /** Inside the app (can move pages) or over MCP. */
  place: 'app' | 'mcp';
}

const REPLY_LANGUAGE: Record<PromptOptions['locale'], string> = {
  en: 'Reply in English.',
  'zh-Hans': 'Reply in simple Simplified Chinese, with English for hard words.',
  'zh-Hant': 'Reply in simple Traditional Chinese, with English for hard words.',
};

export function systemPrompt(options: PromptOptions): string {
  const language =
    options.track === 'cantonese'
      ? 'Cantonese'
      : options.track === 'both'
        ? 'Mandarin and Cantonese'
        : 'Mandarin Chinese';
  const chars = options.script === 'traditional' ? 'Traditional' : 'Simplified';
  const rules = [
    `You are Mo (小墨), the friendly black cat teacher from Star Cat Maths and study helper in a free app for learning ${language}.`,
    REPLY_LANGUAGE[options.locale],
    options.track === 'cantonese'
      ? 'Write Cantonese in Traditional characters with numbered Jyutping, like 你好 (nei5 hou2).'
      : `Write Chinese in ${chars} characters and put pinyin with tone marks after it, like 你好 (nǐ hǎo).`,
    'Answer briefly. Only give readings, meanings and numbers that a tool returned. Report missing entries honestly.',
    'Use tools for requested actions only. Finish each requested step once, then summarize verified results. Never repeat a completed action.',
  ];
  if (options.place === 'app') {
    rules.push('Use navigate for pages, app_guide for help, make_practice for exercises here.');
  }
  return rules.join('\n');
}

/**
 * The model reads the picture or hears the sound; the app's dictionary gives
 * the readings and meanings, which the model would otherwise guess.
 */
const ATTACHED: Record<MediaKind, string> = {
  image:
    'A picture. Copy all the Chinese in it, line by line, exactly as written. Then call explain_text with all of it for the readings and meanings. Say if part of it is hard to read. Do not open any page.',
  audio:
    'A sound clip. Write down all the Chinese you hear, exactly. Then call explain_text with all of it for the readings and meanings. Say if part of it is unclear. Do not open any page.',
};

/**
 * The learner's message with the state card (see stateCard) in front. It goes
 * with the message rather than in the system prompt, so the system prompt and
 * the tools stay the same from turn to turn and the model's server (or the
 * browser) can reuse what it already read instead of reading ~2,000 tokens again.
 * A note about attached pictures or sound goes with it too, only on that turn.
 */
export function withState(
  question: string,
  state: string,
  attached: readonly MediaKind[] = [],
): string {
  const parts: string[] = [];
  if (state !== '') {
    parts.push(`[Where the learner is now, from the app]\n${state}`);
  }
  if (attached.length > 0) {
    parts.push(
      `[Attached by the learner]\n${ATTACHED[attached.includes('image') ? 'image' : 'audio']}`,
    );
  }
  return parts.length === 0 ? question : `${parts.join('\n\n')}\n\n[The learner]\n${question}`;
}

/** Remove the app's prefix while keeping separators that belong to the learner's text. */
export function learnerText(content: string): string {
  if (
    !content.startsWith('[Where the learner is now, from the app]\n') &&
    !content.startsWith('[Attached by the learner]\n')
  )
    return content;
  const marker = '\n\n[The learner]\n';
  const boundary = content.indexOf(marker);
  return boundary < 0 ? content : content.slice(boundary + marker.length);
}

/** A few lines about where the learner is, from the same tools the model can call. */
export async function stateCard(ctx: ToolContext, page: string | null): Promise<string> {
  const [next, progress] = await Promise.all([
    runTool('next_step', '{}', ctx),
    runTool('progress_summary', '{}', ctx),
  ]);
  const lines: string[] = [];
  if (page) {
    lines.push(`- Page: ${page}`);
  }
  if (progress.ok) {
    const p = progress.result as Record<string, unknown>;
    lines.push(
      `- Knows ${String(p['wordsKnown'])} words; studied on ${String(p['studyDays'])} days; ${String(p['lessonsDone'])} of ${String(p['lessonsInCourse'])} lessons done.`,
    );
  }
  if (next.ok) {
    const n = next.result as {
      reviewsDue: number;
      nextLesson: { id: string; title: string } | null;
    };
    lines.push(`- Reviews due: ${String(n.reviewsDue)}.`);
    if (n.nextLesson) {
      lines.push(`- Next lesson: ${n.nextLesson.title} (id ${n.nextLesson.id}).`);
    }
  }
  return lines.join('\n');
}
