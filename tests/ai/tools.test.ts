import { beforeEach, describe, expect, it } from 'vitest';
import { checkDiagram, DIAGRAM_JSON_SCHEMA } from '../../src/ai/diagram';
import { stateCard, systemPrompt, withState } from '../../src/ai/prompt';
import { argumentsSchema, TOOL_SPECS, toolDefinitions, toolSpec } from '../../src/ai/toolspec';
import { runTool, type ToolContext } from '../../src/ai/tools';
import { LearnDatabase, type NoteRow } from '../../src/data/db';
import { noteDiagrams, noteMarkdown } from '../../src/data/notes';
import { cardId, newCardRow } from '../../src/engines/srs/srs';
import { fixtureDictionary } from '../engines/fixtures';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12, 9);

let database: LearnDatabase;
let visited: string[];

/** The app's tool context; an override set to undefined removes that part (e.g. navigation, as over MCP). */
function context(
  overrides: { [K in keyof ToolContext]?: ToolContext[K] | undefined } = {},
): ToolContext {
  const dictionary = fixtureDictionary();
  const merged: Record<string, unknown> = {
    database,
    dictionary: () => Promise.resolve(dictionary),
    settings: () => ({ track: 'mandarin', script: 'simplified' }),
    now: () => NOW,
    navigate: (path: string) => visited.push(path),
    currentPath: () => '/learn',
    source: 'assistant',
    ...overrides,
  };
  for (const key of Object.keys(merged)) {
    if (merged[key] === undefined) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- test helper
      delete merged[key];
    }
  }
  return merged as unknown as ToolContext;
}

async function knowWords(words: string[]): Promise<void> {
  await database.cards.bulkPut(
    words.map((word, i) => ({
      ...newCardRow({ word, face: 'recognise', lang: 'zh-Hans', decks: ['hsk1'] }, NOW - 9 * DAY),
      state: 2,
      stability: 12,
      reps: 4,
      lapses: i,
      due: NOW + (i - 1) * DAY,
      lastReview: NOW - 2 * DAY,
    })),
  );
}

beforeEach(() => {
  database = new LearnDatabase(`ai-tools-${String(Math.random())}`);
  visited = [];
});

describe('tool specs', () => {
  it('offers each place only the tools that work there, minus switched-off ones', () => {
    const app = toolDefinitions('app').map((tool) => tool.name);
    const mcp = toolDefinitions('mcp').map((tool) => tool.name);
    expect(app).toContain('navigate');
    expect(app).not.toContain('export_deck');
    expect(mcp).toContain('export_deck');
    expect(mcp).not.toContain('navigate');
    expect(toolDefinitions('app', ['navigate']).map((tool) => tool.name)).not.toContain('navigate');
  });

  it('writes plain JSON schemas small models can read', () => {
    for (const spec of TOOL_SPECS) {
      const schema = argumentsSchema(toolSpec(spec.name) ?? spec);
      expect(schema['type']).toBe('object');
      expect(schema).not.toHaveProperty('$schema');
      expect(spec.description.length).toBeLessThan(600);
    }
    const note = argumentsSchema(toolSpec('make_note') ?? TOOL_SPECS[0]);
    expect(JSON.stringify(note)).toContain(JSON.stringify(DIAGRAM_JSON_SCHEMA).slice(0, 40));
  });
});

describe('runTool', () => {
  it('answers mistakes with a result the model can read, never by throwing', async () => {
    expect((await runTool('rm_rf', '{}', context())).summary).toMatch(/no tool called rm_rf/);
    expect((await runTool('lookup_word', '{bad', context())).summary).toMatch(/not valid JSON/);
    expect((await runTool('lookup_word', '{}', context())).summary).toMatch(/Bad arguments \(word/);
    expect(
      (await runTool('navigate', '{"page":"learn"}', context({ navigate: undefined }))).ok,
    ).toBe(false);
  });

  it('looks a word up with reading, meanings and level', async () => {
    const outcome = await runTool('lookup_word', '{"word":"咖啡"}', context());
    expect(outcome.ok).toBe(true);
    expect(outcome.summary).toBe('咖啡 kāfēi: coffee (HSK 2).');
    expect(outcome.result).toMatchObject({ simplified: '咖啡', known: false, inReview: false });
  });

  it('returns Cantonese readings in lookup and sentence summaries without losing pinyin', async () => {
    const cantonese = context({ settings: () => ({ track: 'cantonese', script: 'traditional' }) });
    const outcome = await runTool('lookup_word', '{"word":"咖啡"}', cantonese);
    expect(outcome.summary).toBe('咖啡 gaa3 fe1: coffee (HSK 2).');
    expect(outcome.result).toMatchObject({ readings: [{ pinyin: 'kāfēi', jyutping: 'gaa3 fe1' }] });
    const english = await runTool('lookup_word', '{"word":"tea"}', cantonese);
    expect(english.summary).toMatch(/^Chinese words for “tea”: 茶 caa4 = tea/);
    expect(english.result).toMatchObject({
      words: expect.arrayContaining([
        expect.objectContaining({ word: '茶', pinyin: 'chá', jyutping: 'caa4' }),
      ]) as unknown,
    });
    const sentence = await runTool('explain_text', '{"text":"你好"}', cantonese);
    expect(sentence.summary).toContain('你好 nei5 hou2');
    expect(sentence.result).toMatchObject({
      words: [{ word: '你好', pinyin: 'nǐhǎo', jyutping: 'nei5 hou2' }],
    });
  });

  it('splits a phrase that is not one word, and refuses nonsense', async () => {
    const phrase = await runTool('lookup_word', '{"word":"我喝茶"}', context());
    expect(phrase.summary).toMatch(/not a word in the dictionary.*我 wǒ = I.*茶 chá = tea/);
    expect(phrase.result).toMatchObject({ notAWord: '我喝茶' });
    expect((await runTool('lookup_word', '{"word":"呵啡"}', context())).ok).toBe(false);
  });

  it('opens a lesson named by its title or by text holding its id', async () => {
    const byText = await runTool(
      'open_lesson',
      '{"id":"the sounds of pinyin (id f2-l1)"}',
      context(),
    );
    expect(byText.result).toMatchObject({ opened: 'f2-l1' });
    const missing = await runTool('open_lesson', '{"id":"how to fly"}', context());
    expect(missing.ok).toBe(false);
  });

  it('explains a sentence word by word, marking what the learner knows', async () => {
    await knowWords(['我']);
    const outcome = await runTool('explain_text', '{"text":"我喝咖啡"}', context());
    expect(outcome.summary).toBe(
      '我喝咖啡: 我 wǒ = I / me / my; 喝 hē = to drink; 咖啡 kāfēi = coffee.',
    );
    const words = (outcome.result as { words: { word: string; known: boolean }[] }).words;
    expect(words.map((word) => word.known)).toEqual([true, false, false]);
  });

  it('gives later senses too, so the everyday one is there (在 = to be at)', async () => {
    const outcome = await runTool('explain_text', '{"text":"我在银行"}', context());
    expect(outcome.summary).toContain(
      '在 zài = to exist / to be alive / (of sb or sth) to be (located) at / in;',
    );
  });

  it('flags characters that are not words when checking a sentence', async () => {
    const outcome = await runTool('check_sentence', '{"sentence":"我喝呵啡"}', context());
    expect(outcome.summary).toMatch(/not words/);
    expect(outcome.result).toMatchObject({ notWords: expect.arrayContaining(['呵']) as unknown });
  });

  it('adds words to review, says which were there already, and can undo', async () => {
    await knowWords(['茶']);
    const outcome = await runTool('add_to_review', '{"words":["咖啡","茶","呵呵"]}', context());
    expect(outcome.summary).toBe(
      'Added 咖啡 to review. 茶 was already in review. 呵呵 is not in the dictionary.',
    );
    expect(await database.cards.get(cardId('咖啡', 'recognise', 'zh-Hans'))).toBeDefined();
    await outcome.undo?.();
    expect(await database.cards.get(cardId('咖啡', 'recognise', 'zh-Hans'))).toBeUndefined();
    expect(await database.cards.get(cardId('茶', 'recognise', 'zh-Hans'))).toBeDefined();
  });

  it('summarises progress and suggests the next step', async () => {
    await knowWords(['我', '你', '好']);
    const progress = await runTool('progress_summary', '{}', context());
    expect(progress.summary).toMatch(/^The learner knows 3 words/);
    const next = await runTool('next_step', '{}', context());
    expect(next.summary).toMatch(/reviews? (is|are) due\. The next lesson is “/);
    expect(next.summary).not.toMatch(/call|tool/i);
  });

  it('opens pages and lessons, with Undo back to where the learner was', async () => {
    const write = await runTool('navigate', '{"page":"write","word":"好吗"}', context());
    expect(write.action).toEqual({ kind: 'navigated', path: `/write/${encodeURIComponent('好')}` });
    expect((await runTool('navigate', '{"page":"write"}', context())).ok).toBe(false);
    const lesson = await runTool('open_lesson', '{}', context());
    expect(lesson.ok).toBe(true);
    expect(visited.at(-1)).toMatch(/^\/learn\/f1-l1$/);
    await lesson.undo?.();
    expect(visited.at(-1)).toBe('/learn');
    expect((await runTool('open_lesson', '{"id":"next lesson"}', context())).ok).toBe(true);
    expect((await runTool('open_lesson', '{"id":"nope"}', context())).summary).toMatch(
      /no lesson “nope”/,
    );
  });

  it('asks one quiz question at a time, weakest word first, without giving answers away', async () => {
    expect((await runTool('quiz_me', '{}', context())).ok).toBe(false);
    await knowWords(['你', '好', '茶']);
    const outcome = await runTool('quiz_me', '{"count":3}', context());
    expect(outcome.summary).toMatch(/What does 茶 mean\?/);
    const result = outcome.result as Record<string, unknown>;
    expect(result['nextWords']).toEqual(['好', '你']);
    expect(JSON.stringify(result)).not.toMatch(/good|you \(informal\)/);
  });

  it('lists conversations or opens one', async () => {
    const list = await runTool('start_talk', '{}', context());
    expect(list.ok).toBe(true);
    expect(visited).toEqual(['/talk']);
    // An unknown id (often a lesson id) opens the list instead of failing.
    const unknown = await runTool('start_talk', '{"id":"f2-l1"}', context());
    expect(unknown.summary).toMatch(/^There is no conversation “f2-l1”, so I opened the list/);
    expect(visited).toEqual(['/talk', '/talk']);
  });

  it('looks up English or pinyin by meaning', async () => {
    const english = await runTool('lookup_word', '{"word":"tea"}', context());
    expect(english.summary).toMatch(/^Chinese words for “tea”: 茶 chá = tea/);
    expect((await runTool('lookup_word', '{"word":"zzqx"}', context())).ok).toBe(false);
  });

  it('saves a note with the diagrams that pass, and leaves out the rest', async () => {
    const outcome = await runTool(
      'make_note',
      JSON.stringify({
        title: 'Tones',
        body: 'Four tones.',
        diagrams: [
          { type: 'tones', text: '妈麻马骂' },
          { type: 'tones', text: 'abc' },
        ],
      }),
      context(),
    );
    expect(outcome.summary).toMatch(
      /Saved the note “Tones” with 1 diagram\. .*Left out: diagram 2/,
    );
    const notes = await database.notes.toArray();
    expect(notes).toHaveLength(1);
    expect(noteDiagrams(notes[0] as NoteRow)).toEqual([{ type: 'tones', text: '妈麻马骂' }]);
    await outcome.undo?.();
    expect(await database.notes.count()).toBe(0);
  });

  it('exports the review words as an Anki file over MCP', async () => {
    await knowWords(['茶']);
    const outcome = await runTool(
      'export_deck',
      '{}',
      context({ navigate: undefined, source: 'mcp' }),
    );
    expect(outcome.summary).toMatch(/^Exported 1 words/);
    expect((outcome.result as { tsv: string }).tsv).toContain('茶');
  });
});

describe('diagrams', () => {
  it('accepts each kind and forgives common slips', () => {
    expect(checkDiagram({ type: 'breakdown', word: '好' })).toEqual({
      ok: true,
      diagram: { type: 'breakdown', word: '好' },
    });
    // The word in "text" instead of "word".
    expect(checkDiagram({ type: 'breakdown', text: '好' }).ok).toBe(true);
    // Rows as objects keyed by column.
    const table = checkDiagram({
      type: 'table',
      columns: ['word', 'pinyin'],
      rows: [{ word: '茶', pinyin: 'chá' }],
    });
    expect(table).toEqual({
      ok: true,
      diagram: { type: 'table', columns: ['word', 'pinyin'], rows: [['茶', 'chá']] },
    });
    // Steps as plain strings.
    expect(checkDiagram({ type: 'steps', items: ['Listen', 'Repeat'] }).ok).toBe(true);
  });

  it('refuses diagrams without Chinese where Chinese is needed, or of an unknown kind', () => {
    expect(checkDiagram({ type: 'tones', text: 'ma' }).ok).toBe(false);
    expect(checkDiagram({ type: 'svg', text: '<svg/>' }).ok).toBe(false);
    expect(checkDiagram('nope').ok).toBe(false);
  });

  it('writes a note as Markdown, diagrams included', () => {
    const markdown = noteMarkdown({
      id: 'n',
      title: 'Coffee',
      body: '咖啡 is coffee.',
      diagrams: [{ type: 'table', columns: ['word', 'meaning'], rows: [['咖啡', 'coffee']] }],
      source: 'assistant',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(markdown).toMatch(/^# Coffee\n\n_2026-12-12_\n\n咖啡 is coffee\./);
    expect(markdown).toContain('| 咖啡 | coffee |');
  });
});

describe('prompt', () => {
  it('is short and fixed, names the language, and puts the situation with the message', async () => {
    await knowWords(['我']);
    const ctx = context();
    const state = await stateCard(ctx, '/learn');
    expect(state).toMatch(/- Page: \/learn\n- Knows 1 words/);
    const app = systemPrompt({
      locale: 'en',
      track: 'mandarin',
      script: 'simplified',
      place: 'app',
    });
    expect(app).toMatch(/learning Mandarin Chinese/);
    expect(app).toMatch(/navigate/);
    expect(app).not.toMatch(/Page:/);
    expect(app.length).toBeLessThan(1600);
    const message = withState('What does 咖啡 mean?', state);
    expect(message.startsWith('[Where the learner is now, from the app]\n- Page: /learn')).toBe(
      true,
    );
    expect(message.endsWith('[The learner]\nWhat does 咖啡 mean?')).toBe(true);
    expect(withState('Hi', '')).toBe('Hi');
    const mcp = systemPrompt({
      locale: 'zh-Hant',
      track: 'cantonese',
      script: 'traditional',
      place: 'mcp',
    });
    expect(mcp).toMatch(/Cantonese/);
    expect(mcp).toMatch(/Traditional/);
    expect(mcp).not.toMatch(/navigate/);
  });
});
