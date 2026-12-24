/** End-to-end assistant store diagnostics with the real content, provider and write handlers. */
import { writeFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { fileContentStore } from '../../mcp/fileContent';
import { ServerProvider } from '../../src/ai/client';
import { DEFAULT_AI, useAi } from '../../src/ai/config';
import { DEFAULT_SETTINGS, useSettings } from '../../src/app/settings';
import { setContentStore } from '../../src/content/store';
import { LearnDatabase, setDatabase } from '../../src/data/db';
import { useAssistant, type AssistantDeps } from '../../src/features/assistant/store';
import { sealedPage } from '../../src/features/assistant/sealed';

const endpoint = process.env['MO_STORE_WORKFLOW_URL'];
const output = process.env['MO_STORE_WORKFLOW_OUT'];
const interactiveOutput = process.env['MO_STORE_INTERACTIVE_OUT'];
const family = process.env['MO_STORE_WORKFLOW_FAMILY'] === 'lfm' ? 'lfm' : 'gemma';

// The pinned GGUF runs in a local native decoder during this diagnostic. Keep
// the browser configuration so that every store-level route is exercised.
vi.mock('../../src/ai/providers', () => ({
  providerFor: () =>
    Promise.resolve(
      new ServerProvider({
        baseUrl: endpoint ?? '',
        model: 'gemma',
        extraBody: {
          chat_template_kwargs: { enable_thinking: false },
          seed: 42,
          cache_prompt: false,
        },
      }),
    ),
}));

const scenarios = [
  {
    id: 'stationery',
    track: 'mandarin',
    locale: 'en',
    cardsAfterSave: ['橡皮', '铅笔'],
    notesAfterSave: [],
    allowedCalls: [[], ['add_to_review'], [], ['lookup_word']],
    requiredWrite: 'add_to_review',
    steps: [
      'Copy this draft into the chat as written. Do not save anything yet.\nReview draft: 铅笔、橡皮',
      'Save that draft now. When the save succeeds, reply only “Saved.”',
      'Based only on the last review receipt, which words did you newly add? Do not save anything else.',
      'What does 尺子 mean in English? Give its pinyin too, and do not add it to review.',
    ],
  },
  {
    id: 'cantonese-notebook',
    track: 'cantonese',
    locale: 'zh-Hant',
    cardsAfterSave: [],
    notesAfterSave: [{ title: '星期日', body: '我哋星期日去飲茶。' }],
    allowedCalls: [[], ['make_note'], ['lookup_word'], []],
    requiredWrite: 'make_note',
    steps: [
      '原文照抄喺對話入面，暫時唔好儲任何嘢。\n標題：星期日\n內文：我哋星期日去飲茶。',
      '而家儲低嗰份草稿。',
      '幫我查「雨傘」喺字典嘅意思同粵拼，唔好加落溫習。',
      'Translate into English: 我本來約咗阿姐星期日見面，但係佢星期六先得閒。',
    ],
  },
  {
    id: 'science',
    track: 'mandarin',
    locale: 'en',
    cardsAfterSave: ['行星'],
    notesAfterSave: [],
    allowedCalls: [[], ['lookup_word', 'add_to_review'], [], ['app_guide']],
    requiredWrite: 'add_to_review',
    steps: [
      'Translate into Simplified Chinese: The telescope is ours, but the two spare batteries belong to the laboratory.',
      'Look up 行星 in the dictionary, then add it to review. Tell me the English meaning and whether it was saved.',
      'Now translate into English: 我们只测量了三颗行星的质量，还没有测量它们的半径。',
      'Where in this app can I practise handwriting? Explain only, without opening the page.',
    ],
  },
] as const;

it.skipIf(!endpoint || !output)(
  'records complete learner conversations and actual persistent effects',
  async () => {
    if (!endpoint || !output) throw new Error('Missing endpoint or output');
    const content = fileContentStore('public/content');
    await content.dictionary();
    setContentStore(content);
    useAi.getState().update({
      ...DEFAULT_AI,
      provider: 'browser',
      browserModel: family === 'lfm' ? 'mo-lfm3-omni-iq4-xs-v1' : 'mo-gemma4-e2b-iq4-xs-v1',
    });
    const rows: object[] = [];
    try {
      for (const scenario of scenarios) {
        const database = new LearnDatabase(`mo-store-workflow-${crypto.randomUUID()}`);
        setDatabase(database);
        useSettings.getState().replace({
          ...DEFAULT_SETTINGS,
          track: scenario.track,
          script: scenario.track === 'cantonese' ? 'traditional' : 'simplified',
        });
        useAssistant.getState().clear();
        const visits: string[] = [];
        const deps: AssistantDeps = {
          locale: scenario.locale,
          currentPath: () => '/learn',
          navigate: (path) => visits.push(path),
        };
        try {
          for (const [index, question] of scenario.steps.entries()) {
            const before = useAssistant.getState().history.length;
            const itemsBefore = useAssistant.getState().items.length;
            const visitsBefore = visits.length;
            await useAssistant.getState().send(question, deps);
            const state = useAssistant.getState();
            const cards = await database.cards.toArray();
            const notes = await database.notes.toArray();
            const items = state.items.slice(itemsBefore);
            const history = state.history.slice(before);
            const actualCards = [...new Set(cards.map((card) => card.word))].sort();
            const actualNotes = notes.map(({ title, body }) => ({ title, body }));
            const actualVisits = visits.slice(visitsBefore);
            const calls = history.flatMap((message) =>
              message.role === 'assistant'
                ? (message.toolCalls?.map((call) => call.name) ?? [])
                : [],
            );
            const allowedCalls: readonly string[] = scenario.allowedCalls[index] ?? [];
            const expectedCards = index === 0 ? [] : scenario.cardsAfterSave;
            const expectedNotes = index === 0 ? [] : scenario.notesAfterSave;
            const effectsCorrect =
              JSON.stringify(actualCards) === JSON.stringify(expectedCards) &&
              JSON.stringify(actualNotes) === JSON.stringify(expectedNotes) &&
              !actualVisits.length;
            const toolContract =
              calls.every((name) => allowedCalls.includes(name)) &&
              new Set(calls).size === calls.length &&
              (index !== 1 || calls.includes(scenario.requiredWrite));
            rows.push({
              scenario: scenario.id,
              question,
              history,
              items: items.map((item) =>
                item.kind === 'reply'
                  ? {
                      kind: item.kind,
                      text: item.text,
                      label: item.label,
                      fallback: item.fallback,
                      check: item.check,
                    }
                  : item,
              ),
              cards: actualCards,
              notes: actualNotes,
              visits: actualVisits,
              expectedCards,
              expectedNotes,
              allowedCalls,
              calls,
              effectsCorrect,
              toolContract,
            });
            await writeFile(output, JSON.stringify(rows, null, 2));
          }
        } finally {
          useAssistant.getState().clear();
          await database.delete();
          setDatabase(null);
        }
      }
      expect(rows).toHaveLength(12);
    } finally {
      useAi.getState().update(DEFAULT_AI);
      useSettings.getState().replace(DEFAULT_SETTINGS);
      setContentStore(null);
    }
  },
  1_200_000,
);

it.skipIf(!endpoint || !interactiveOutput)(
  'captures real model-created learning exercises and a sandboxed interactive page',
  async () => {
    if (!endpoint || !interactiveOutput) throw new Error('Missing endpoint or output');
    const content = fileContentStore('public/content');
    await content.dictionary();
    setContentStore(content);
    useAi.getState().update({
      ...DEFAULT_AI,
      provider: 'browser',
      browserModel: family === 'lfm' ? 'mo-lfm3-omni-iq4-xs-v1' : 'mo-gemma4-e2b-iq4-xs-v1',
      playground: true,
    });
    const database = new LearnDatabase(`mo-interactive-workflow-${crypto.randomUUID()}`);
    setDatabase(database);
    useSettings
      .getState()
      .replace({ ...DEFAULT_SETTINGS, track: 'mandarin', script: 'simplified' });
    const cases = [
      {
        id: 'planet-quiz',
        task: 'quiz',
        question: 'Create a meaning quiz using exactly 行星, 月球 and 恒星.',
        tool: 'make_practice',
      },
      {
        id: 'number-game',
        task: 'game',
        question:
          'Create a tiny number game. Show 二 and two buttons labeled two and three. Clicking two displays Correct; clicking three displays Try again. Use only inline HTML and JavaScript.',
        tool: 'make_playground',
      },
    ] as const;
    const rows: object[] = [];
    try {
      for (const exercise of cases) {
        useAssistant.getState().clear();
        const visits: string[] = [];
        const deps: AssistantDeps = {
          locale: 'en',
          currentPath: () => '/interactive',
          navigate: (path) => visits.push(path),
        };
        await useAssistant.getState().send(exercise.question, deps, [], exercise.task);
        const state = useAssistant.getState();
        const calls = state.history.flatMap((message) =>
          message.role === 'assistant' ? (message.toolCalls ?? []) : [],
        );
        const actions = state.items.flatMap((item) =>
          item.kind === 'action' ? [item.action] : [],
        );
        const practice = actions.find((action) => action.kind === 'practice')?.practice;
        const game = actions.find((action) => action.kind === 'playground');
        const quizWords =
          practice?.kind === 'quiz' ? practice.items.map((item) => item.word.word).sort() : [];
        const effectsCorrect =
          (await database.cards.count()) === 0 &&
          (await database.notes.count()) === 0 &&
          visits.length === 0;
        rows.push({
          ...exercise,
          calls,
          actions,
          items: state.items,
          effectsCorrect,
          toolContract:
            calls.length === 1 && calls[0]?.name === exercise.tool && actions.length === 1,
          ...(exercise.task === 'quiz'
            ? {
                quizWords,
                quizCorrect: JSON.stringify(quizWords) === JSON.stringify(['恒星', '月球', '行星']),
              }
            : { sealedHtml: game ? sealedPage(game.html) : null }),
        });
        await writeFile(interactiveOutput, JSON.stringify(rows, null, 2));
      }
      expect(rows).toHaveLength(2);
    } finally {
      useAssistant.getState().clear();
      await database.delete();
      setDatabase(null);
      useAi.getState().update(DEFAULT_AI);
      useSettings.getState().replace(DEFAULT_SETTINGS);
      setContentStore(null);
    }
  },
  1_200_000,
);
