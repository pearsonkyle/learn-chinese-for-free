import { z } from 'zod';
import { DIAGRAM_JSON_SCHEMA } from './diagram';
import { PRACTICE_KINDS } from './practice';
import type { ToolDefinition } from './types';

/**
 * What the assistant can do, described for the model: names, one-line
 * descriptions and argument schemas. The in-app assistant and the MCP server
 * share this list (tools.ts holds what each one does), so both offer the same
 * abilities with the same names. Descriptions are short on purpose: a small
 * model reads them on every turn.
 */

/** Pages the assistant can open, by a name a model can guess. */
export const PAGES = {
  translate: '/translate',
  learn: '/learn',
  plan: '/plan',
  feed: '/feed',
  interactive: '/interactive',
  review: '/review',
  dictionary: '/dictionary',
  reader: '/read',
  tones: '/tones',
  speak: '/speak',
  write: '/write',
  lookalikes: '/practice/lookalikes',
  clips: '/clips',
  talk: '/talk',
  chat: '/talk/free',
  me: '/me',
  settings: '/me/settings',
  habits: '/me/habits',
  achievements: '/me/achievements',
  notes: '/notes',
  offline: '/me/offline',
  backup: '/me/transfer',
  ai: '/me/ai',
} as const;
export type PageName = keyof typeof PAGES;
const PAGE_NAMES = Object.keys(PAGES) as [PageName, ...PageName[]];

/** Where a tool works: only inside the app (it moves the page), only over MCP, or both. */
export type ToolPlace = 'app' | 'mcp' | 'both';

export interface ToolSpec<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  args: S;
  place: ToolPlace;
  /** Changes the learner's data (shown with Undo where possible). */
  writes: boolean;
}

const word = z.string().trim().min(1).max(12).describe('A Chinese word, e.g. 咖啡');

export const TOOL_SPECS = [
  {
    name: 'navigate',
    description:
      'Open a page of the app. Use it to show how to write a character (page write, word 好). Pages: learn (course), review (flashcards), tones (tone practice), speak (repeat after a voice), write (practise writing one character; give it as word), dictionary (give word), reader, clips (videos), talk (conversations), lookalikes, feed, interactive (create quizzes and games with Mo), notes, habits, achievements, settings, offline, backup, me, translate.',
    args: z.object({
      page: z.enum(PAGE_NAMES).describe('Which page'),
      word: z
        .string()
        .trim()
        .max(12)
        .optional()
        .describe('Word for dictionary, character for write'),
    }),
    place: 'app',
    writes: false,
  },
  {
    name: 'lookup_word',
    description:
      'Look up a Chinese word or English gloss for Pinyin, Jyutping when available, meanings, HSK level and review status.',
    args: z.object({ word }),
    place: 'both',
    writes: false,
  },
  {
    name: 'explain_text',
    description:
      'Split Chinese text into words with Pinyin, Jyutping when available, meaning and HSK level. Use it before explaining a sentence.',
    args: z.object({ text: z.string().trim().min(1).max(300).describe('Chinese text') }),
    place: 'both',
    writes: false,
  },
  {
    name: 'check_sentence',
    description:
      'Check a sentence the learner wrote: its words, readings, levels and any characters that are not real words. Then give gentle feedback.',
    args: z.object({ sentence: z.string().trim().min(1).max(200) }),
    place: 'both',
    writes: false,
  },
  {
    name: 'add_to_review',
    description: 'Save requested words to review. Use lookup_word to check membership.',
    args: z.object({ words: z.array(word).min(1).max(20) }),
    place: 'both',
    writes: true,
  },
  {
    name: 'progress_summary',
    description: 'How the learner is doing: words known, study days, reviews due, lessons done.',
    args: z.object({}),
    place: 'both',
    writes: false,
  },
  {
    name: 'next_step',
    description:
      'What the learner should do next: due reviews or the next lesson. It only tells; it opens nothing.',
    args: z.object({}),
    place: 'both',
    writes: false,
  },
  {
    name: 'open_lesson',
    description:
      'Open a lesson on screen. Without an id, opens the learner’s next lesson: use it when they ask to start, begin or continue a lesson.',
    args: z.object({ id: z.string().trim().max(40).optional() }),
    place: 'app',
    writes: false,
  },
  {
    name: 'quiz_me',
    description: 'Start a quiz on words the learner has studied: gives the first question to ask.',
    args: z.object({ count: z.number().int().min(1).max(10).optional() }),
    place: 'both',
    writes: false,
  },
  {
    name: 'start_talk',
    description: 'Open a speaking practice conversation. Without an id, lists the conversations.',
    args: z.object({ id: z.string().trim().max(40).optional() }),
    place: 'app',
    writes: false,
  },
  {
    name: 'make_note',
    description:
      'Save a study note the learner can read later, with optional diagrams the app draws (character breakdown, tones, sentence structure, table, steps).',
    args: z.object({
      title: z.string().trim().min(1).max(80),
      body: z
        .string()
        .trim()
        .min(1)
        .max(6000)
        .describe('Short paragraphs or a list; Markdown is fine'),
      diagrams: z.array(z.unknown()).max(4).optional(),
    }),
    place: 'both',
    writes: true,
  },
  {
    name: 'app_guide',
    description:
      'Explain where or how to use app features, including practice, backups, offline use and settings. Opens nothing.',
    args: z.object({
      topic: z.string().trim().max(80).optional().describe('What the learner wants to do'),
    }),
    place: 'both',
    writes: false,
  },
  {
    name: 'make_practice',
    description:
      'Show an exercise the learner can play in the chat. kind: quiz (pick the meaning), tones (pick each tone), match (words to meanings), order (put a sentence in order). Give Chinese words, or one sentence for order; the app adds readings and meanings. Without words it uses the learner’s weakest words. After success, invite the learner to try the exercise without revealing its answers.',
    args: z.object({
      kind: z.enum(PRACTICE_KINDS),
      words: z.array(word).max(8).optional(),
      sentence: z.string().trim().max(40).optional().describe('One Chinese sentence, for order'),
      translation: z.string().trim().max(160).optional().describe('English for the sentence'),
      title: z.string().trim().max(60).optional(),
    }),
    place: 'app',
    writes: false,
  },
  {
    name: 'make_playground',
    description:
      'Show a small interactive page you write yourself (HTML with inline CSS and JavaScript), e.g. a game or a visual. It runs in a sealed box: no internet, no access to the app or its data. Keep it under 300 lines.',
    args: z.object({
      title: z.string().trim().min(1).max(60),
      html: z.string().min(20).max(30_000).describe('A complete, self-contained HTML page'),
    }),
    place: 'app',
    writes: false,
  },
  {
    name: 'export_deck',
    description: 'Export the learner’s review words as an Anki text file (tab-separated).',
    args: z.object({}),
    place: 'mcp',
    writes: false,
  },
] as const satisfies readonly ToolSpec[];

export type ToolName = (typeof TOOL_SPECS)[number]['name'];
export const TOOL_NAMES: readonly ToolName[] = TOOL_SPECS.map((spec) => spec.name);

export function toolSpec(name: string): ToolSpec | null {
  return (TOOL_SPECS as readonly ToolSpec[]).find((spec) => spec.name === name) ?? null;
}

/** A spec's arguments as JSON Schema, the way chat APIs want them. */
export function argumentsSchema(spec: ToolSpec): Record<string, unknown> {
  const schema = z.toJSONSchema(spec.args, { target: 'draft-7', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  delete schema['$schema'];
  if (spec.name === 'make_note') {
    const properties = schema['properties'] as Record<string, Record<string, unknown>>;
    properties['diagrams'] = {
      type: 'array',
      maxItems: 4,
      description: 'Optional pictures for the note.',
      items: DIAGRAM_JSON_SCHEMA,
    };
  }
  return schema;
}

/** The tools to offer: those that work here, minus any the learner switched off. */
export function toolDefinitions(
  place: 'app' | 'mcp',
  disabled: readonly string[] = [],
): ToolDefinition[] {
  return (TOOL_SPECS as readonly ToolSpec[])
    .filter(
      (spec) => (spec.place === 'both' || spec.place === place) && !disabled.includes(spec.name),
    )
    .map((spec) => ({
      name: spec.name,
      description: spec.description,
      parameters: argumentsSchema(spec),
    }));
}
