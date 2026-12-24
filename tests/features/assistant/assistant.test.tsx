import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAi } from '../../../src/ai/config';
import { useSettings } from '../../../src/app/settings';
import type { ChatProvider, ChatRequest, ChatResult, ToolCall } from '../../../src/ai/types';
import { saveNote } from '../../../src/data/notes';
import { useAssistant } from '../../../src/features/assistant/store';
import { sealedPage } from '../../../src/features/assistant/sealed';
import { useAssistantUi } from '../../../src/features/assistant/ui';
import { renderApp } from '../../app/renderApp';
import { learningFixtures } from '../words/learningSetup';

const script: { steps: Partial<ChatResult>[]; requests: ChatRequest[] } = {
  steps: [],
  requests: [],
};

const provider: ChatProvider = {
  label: 'Test model',
  chat: (request) => {
    script.requests.push(request);
    const step = script.steps.shift() ?? { content: 'Done.' };
    const result: ChatResult = {
      content: '',
      reasoning: '',
      toolCalls: [],
      finish: 'stop',
      usage: null,
      ms: 1,
      ...step,
    };
    return Promise.resolve(result);
  },
};

// Browsers redraw the picture as a JPEG; jsdom cannot, so the bytes are made up.
vi.mock('../../../src/ai/media', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/ai/media')>();
  return {
    ...actual,
    prepareAttachment: (file: File) =>
      Promise.resolve({
        kind: 'image',
        mime: 'image/jpeg',
        data: new Uint8Array([1, 2, 3]).buffer,
        name: file.name,
      }),
  };
});

vi.mock('../../../src/ai/providers', () => ({
  providerFor: () => Promise.resolve(provider),
  releaseBrowserEngine: () => Promise.resolve(),
}));

function call(name: string, args: Record<string, unknown>): ToolCall {
  return { id: `call-${name}`, name, arguments: JSON.stringify(args) };
}

const fixtures = learningFixtures();

beforeEach(() => {
  script.steps = [];
  script.requests = [];
  useAi.getState().update({
    provider: 'server',
    baseUrl: 'http://localhost:1234/v1',
    playground: false,
    disabledTools: [],
  });
  useAssistant.getState().clear();
  useAssistantUi.getState().setOpen(false);
});

afterEach(() => {
  useAi.getState().update({ provider: 'off', baseUrl: '', serverMedia: [] });
});

async function ask(text: string): Promise<HTMLElement> {
  const user = userEvent.setup();
  if (!screen.queryByRole('complementary', { name: 'Helper' })) {
    await user.click(await screen.findByRole('button', { name: 'Ask the helper' }));
  }
  const panel = await screen.findByRole('complementary', { name: 'Helper' });
  await user.type(within(panel).getByLabelText(/Ask about Chinese/), text);
  await user.click(within(panel).getByRole('button', { name: 'Send' }));
  await waitFor(() => {
    expect(within(panel).getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });
  return panel;
}

describe('the helper', () => {
  it('uses the local dictionary for explicit word meanings and leaves ambiguous questions to the model', async () => {
    useAi.getState().update({ provider: 'browser', browserModel: 'mo-lfm3-omni-iq4-xs-v1' });
    renderApp('/learn');
    const panel = await ask('Translate 你好 into English. One word only.');
    expect(await within(panel).findByText('hello')).toBeInTheDocument();
    expect(script.requests).toHaveLength(0);
    await ask('What does 行 mean?');
    expect(script.requests).toHaveLength(1);
  });

  it('answers explicit single-word reading requests using the local dictionary in Cantonese', async () => {
    useAi.getState().update({ provider: 'browser', browserModel: 'mo-lfm3-omni-iq4-xs-v1' });
    useSettings.getState().update({ track: 'cantonese', script: 'traditional' });
    const question = '幫我查「咖啡」喺字典嘅意思同粵拼，唔好加落溫習。';
    await useAssistant
      .getState()
      .send(question, { locale: 'zh-Hant', currentPath: () => '/learn', navigate: vi.fn() });
    const reply = useAssistant.getState().items.find((item) => item.kind === 'reply');
    expect(reply).toMatchObject({ text: '咖啡 (gaa3 fe1) — coffee', check: { readings: [] } });
    expect(script.requests).toHaveLength(0);
    expect(await fixtures.database.cards.count()).toBe(0);
  });

  it('answers an explicit Mandarin meaning and pinyin question without saving', async () => {
    useAi.getState().update({ provider: 'browser', browserModel: 'mo-lfm3-omni-iq4-xs-v1' });
    const question =
      'What does 咖啡 mean in English? Give its pinyin too, and do not add it to review.';
    await useAssistant
      .getState()
      .send(question, { locale: 'en', currentPath: () => '/learn', navigate: vi.fn() });
    expect(useAssistant.getState().items.find((item) => item.kind === 'reply')).toMatchObject({
      text: '咖啡 (kāfēi) — coffee',
    });
    expect(script.requests).toHaveLength(0);
    expect(await fixtures.database.cards.count()).toBe(0);
  });

  it('answers a dictionary request without offering a page change or unsolicited writes', async () => {
    const navigate = vi.fn();
    const q = 'Look up 咖啡 in the dictionary.';
    script.steps = [
      { toolCalls: [call('navigate', { page: 'dictionary' })] },
      { toolCalls: [call('lookup_word', { word: '咖啡' })] },
      { content: '咖啡 (kāfēi) means coffee.' },
    ];
    await useAssistant.getState().send(q, { locale: 'en', currentPath: () => '/learn', navigate });
    expect(navigate).not.toHaveBeenCalled();
    expect(script.requests[0]?.tools?.map((t) => t.name)).toEqual(['lookup_word']);
    expect(script.requests[0]?.messages.at(-1)?.content).toBe(q);
    expect(script.requests[1]?.messages.at(-1)?.content).toContain('unavailable');
    expect(script.requests[2]?.messages.at(-1)?.content).toContain('coffee');
  });

  it('is hidden until a model is set up', async () => {
    useAi.getState().update({ provider: 'off' });
    renderApp('/learn');
    await screen.findByRole('navigation');
    expect(screen.queryByRole('button', { name: 'Ask the helper' })).toBeNull();
  });

  it('flags a wrong reading and an unknown word in the reply', async () => {
    script.steps = [{ content: '咖啡 (kā fèi) means coffee. 呵呵 is a laugh.' }];
    renderApp('/learn');
    const panel = await ask('What is 咖啡?');
    const note = await within(panel).findByRole('note');
    expect(note).toHaveTextContent('咖啡 is read kāfēi, not kā fèi.');
    expect(note).toHaveTextContent('Not words in the dictionary: 呵');
    expect(within(panel).getByText(/Test model/)).toBeInTheDocument();
    // Words in the reply open the word sheet.
    const [word] = within(panel).getAllByRole('button', { name: '咖啡' });
    await userEvent.setup().click(word as HTMLElement);
    expect(await screen.findByRole('dialog', { name: 'Word' })).toHaveTextContent('coffee');
  });

  it('takes a picture when the model can see, and sends it with the question', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:picture');
    URL.revokeObjectURL = vi.fn();
    script.steps = [{ content: 'It says 咖啡 (kāfēi), coffee.' }];
    renderApp('/learn');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ask the helper' }));
    let panel = await screen.findByRole('complementary', { name: 'Helper' });
    // A text-only model: no button.
    expect(within(panel).queryByRole('button', { name: /Attach/ })).toBeNull();
    act(() => {
      useAi.getState().update({ serverMedia: ['image'] });
    });
    panel = await screen.findByRole('complementary', { name: 'Helper' });
    expect(within(panel).getByRole('button', { name: 'Attach a picture' })).toBeInTheDocument();
    await user.upload(
      within(panel).getByTestId('assistant-file'),
      new File([new Uint8Array(4)], 'sign.jpg', { type: 'image/jpeg' }),
    );
    expect(await within(panel).findByRole('img', { name: 'sign.jpg' })).toBeInTheDocument();
    // No words needed: a picture alone asks what it says.
    await user.click(within(panel).getByRole('button', { name: 'Send' }));
    expect(
      await within(panel).findByText(/The model read the picture or clip itself/),
    ).toBeInTheDocument();
    const asked = script.requests[0]?.messages.at(-1);
    expect(asked).toMatchObject({
      role: 'user',
      attachments: [{ kind: 'image', name: 'sign.jpg' }],
    });
    expect(asked?.content).toContain('[Attached by the learner]');
    expect(asked?.content).toContain('What does the Chinese in this picture say?');
    // The picture stays in the chat, and the box is ready for the next question.
    expect(within(panel).getByRole('img', { name: 'sign.jpg' })).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: 'Remove sign.jpg' })).toBeNull();
    // The next question goes without the old picture, which the reply described.
    await user.type(within(panel).getByLabelText(/Ask about Chinese/), 'And the price?');
    await user.click(within(panel).getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(script.requests).toHaveLength(2);
    });
    const earlier = script.requests[1]?.messages.find((message) => message.role === 'user');
    expect(earlier).not.toHaveProperty('attachments');
    expect(earlier?.content).toContain('[Attached then: picture sign.jpg]');
  });

  it('says when a reply matches the dictionary', async () => {
    script.steps = [{ content: '你好 (nǐ hǎo) means hello.' }];
    renderApp('/learn');
    const panel = await ask('How do I say hello?');
    expect(
      await within(panel).findByText(/Words and readings match the dictionary/),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('note')).toBeNull();
    const group = within(panel).getByRole('group', { name: 'Compare Mandarin voices' });
    expect(within(group).getAllByRole('button', { name: /^(Female|Male) \d$/ })).toHaveLength(8);
    expect(
      within(group).getByRole('button', { name: 'Play female then male' }),
    ).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Female 4' })).toBeEnabled();
    expect(within(group).getByRole('button', { name: 'Male 4' })).toBeEnabled();
  });

  it('opens a page for the learner and can undo it', async () => {
    script.steps = [
      { toolCalls: [call('navigate', { page: 'tones' })], finish: 'tool_calls' },
      { content: 'Here is the tone trainer.' },
    ];
    renderApp('/learn');
    const panel = await ask('I want to practise tones');
    expect(await within(panel).findByText('Opened /tones')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: /Tones/i })).toBeInTheDocument();
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Undo' }));
    expect(await within(panel).findByText('Undone')).toBeInTheDocument();
  });

  it('makes a quiz from the dictionary, not from the model', async () => {
    script.steps = [
      {
        toolCalls: [call('make_practice', { kind: 'quiz', words: ['咖啡', '工作', '银行', '茶'] })],
        finish: 'tool_calls',
      },
      { content: 'Try this quiz.' },
    ];
    renderApp('/learn');
    const panel = await ask('Quiz me');
    const card = await within(panel).findByRole('region', { name: /./ });
    expect(card).toHaveClass('practice-card');
    const user = userEvent.setup();
    // Answer every question with its right meaning, from the dictionary.
    const answers: Record<string, RegExp> = {
      咖啡: /^coffee/,
      工作: /^to work/,
      银行: /^bank/,
      茶: /^tea/,
    };
    for (let round = 0; round < 4; round += 1) {
      const group = within(card).getAllByRole('group')[0] as HTMLElement;
      const right = answers[group.getAttribute('aria-label') ?? ''] ?? /^never$/;
      await user.click(within(group).getByRole('button', { name: right }));
      const next = within(card).queryByRole('button', { name: /Next|Check/ });
      if (next) {
        await user.click(next);
      }
      if (within(card).queryByText(/of 4 right/)) {
        break;
      }
    }
    expect(within(card).getByText('4 of 4 right')).toBeInTheDocument();
  });

  it('offers the playground tool only when it is switched on, and seals the page', async () => {
    renderApp('/learn');
    await ask('Make me a game');
    const names = (request: ChatRequest | undefined): string[] =>
      (request?.tools ?? []).map((tool) => tool.name);
    expect(names(script.requests[0])).not.toContain('make_playground');
    expect(names(script.requests[0])).toContain('make_practice');
    expect(names(script.requests[0])).toContain('app_guide');

    act(() => {
      useAi.getState().update({ playground: true });
    });
    script.steps = [
      {
        toolCalls: [
          call('make_playground', {
            title: 'Tone game',
            html: '<button onclick="alert(1)">Play</button><meta http-equiv="refresh" content="0;url=https://example.com">',
          }),
        ],
        finish: 'tool_calls',
      },
      { content: 'Have fun.' },
    ];
    const panel = await ask('Make me a game');
    expect(names(script.requests.at(-2))).toContain('make_playground');
    const frame = await within(panel).findByTitle('Tone game');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    const page = frame.getAttribute('srcdoc') ?? '';
    expect(page).toContain("default-src 'none'");
    expect(page).not.toContain('refresh');
    expect(page).toContain('<button onclick="alert(1)">Play</button>');
  });
});

describe('sealed pages', () => {
  it('drops tags that fetch or redirect and puts the policy first', () => {
    const page = sealedPage(
      '<META HTTP-EQUIV="refresh" content="0"><link rel="stylesheet" href="https://x.test/a.css"><base href="https://x.test/"><p>Hi</p>',
    );
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<p>Hi</p>'));
    expect(page).not.toMatch(/refresh|x\.test/i);
  });
});

describe('notes', () => {
  it('lists notes and draws their diagrams from the app’s data', async () => {
    const note = await saveNote(
      fixtures.database,
      {
        title: 'Ordering coffee',
        body: 'Use **喝** for drinks.',
        diagrams: [
          { type: 'tones', text: '咖啡' },
          {
            type: 'structure',
            parts: [
              { text: '我', role: 'subject', gloss: 'I' },
              { text: '喝', role: 'verb' },
              { text: '咖啡', role: 'object' },
            ],
            translation: 'I drink coffee.',
          },
          { type: 'table', columns: ['Word', 'Meaning'], rows: [['茶', 'tea']] },
        ],
        source: 'assistant',
      },
      Date.now(),
    );
    renderApp('/notes');
    await userEvent.setup().click(await screen.findByRole('link', { name: /Ordering coffee/ }));
    const view = await screen.findByRole('article', { name: 'Ordering coffee' });
    // Readings come from the dictionary.
    expect(within(view).getAllByText('kā').length).toBeGreaterThan(0);
    expect(within(view).getByText('fēi')).toBeInTheDocument();
    expect(within(view).getByText('subject')).toBeInTheDocument();
    expect(within(view).getByText('I drink coffee.')).toBeInTheDocument();
    expect(within(view).getByRole('columnheader', { name: 'Meaning' })).toBeInTheDocument();
    expect(note.id).toBeTruthy();
  });

  it('shows how to get notes when there are none', async () => {
    renderApp('/notes');
    expect(await screen.findByText(/No notes yet/)).toBeInTheDocument();
  });
});

it('opens an explicit page locally, with undo, without asking the model', async () => {
  const navigate = vi.fn();
  const deps = { navigate, currentPath: () => '/learn', locale: 'en' as const };
  await useAssistant.getState().send('帶我去看動畫短片。', deps);
  expect(script.requests).toHaveLength(0);
  expect(navigate).toHaveBeenCalledWith('/clips');
  const action = useAssistant.getState().items.at(-1);
  expect(action?.kind).toBe('action');
  if (action?.kind === 'action') await useAssistant.getState().undo(action.id);
  expect(navigate).toHaveBeenLastCalledWith('/learn');
  expect(useAssistant.getState().busy).toBe(false);
});

it('copies a draft locally and saves it only on explicit approval with a verified receipt', async () => {
  const deps = { navigate: vi.fn(), currentPath: () => '/learn', locale: 'en' as const };
  const draft = 'Title: Coffee plan\nBody: Read the notes at noon.';
  await useAssistant
    .getState()
    .send(`Copy this draft to the chat as written. Do not save anything yet.\n${draft}`, deps);
  expect(useAssistant.getState().items.at(-1)).toMatchObject({ kind: 'reply', text: draft });
  expect(await fixtures.database.notes.count()).toBe(0);
  await useAssistant
    .getState()
    .send('Save that draft now. When the save succeeds, reply only “Saved”.', deps);
  expect(await fixtures.database.notes.toArray()).toEqual([
    expect.objectContaining({ title: 'Coffee plan', body: 'Read the notes at noon.' }),
  ]);
  const state = useAssistant.getState();
  expect(state.items.at(-1)).toMatchObject({ kind: 'reply', text: 'Saved' });
  expect(state.history.at(-2)).toMatchObject({ role: 'tool', name: 'make_note' });
  const action = state.items.find((item) => item.kind === 'action');
  expect(action).toMatchObject({ kind: 'action', action: { kind: 'note' } });
  if (action?.kind === 'action') await state.undo(action.id);
  expect(await fixtures.database.notes.count()).toBe(0);
  expect(script.requests).toHaveLength(0);
});

it('reports a local partial review save instead of claiming that everything was saved', async () => {
  const deps = { navigate: vi.fn(), currentPath: () => '/learn', locale: 'en' as const };
  await useAssistant
    .getState()
    .send('Save 咖啡, 霜脉匣 to review now. When the save succeeds, reply only “Saved”.', deps);
  const state = useAssistant.getState();
  const reply = state.items.at(-1);
  expect(reply?.kind).toBe('reply');
  if (reply?.kind !== 'reply') throw new Error('Expected a save receipt');
  expect(reply.text).toContain('霜脉匣 is not in the dictionary');
  expect(state.history.at(-2)).toMatchObject({ role: 'tool', name: 'add_to_review' });
  expect((await fixtures.database.cards.toArray()).map((card) => card.word)).toContain('咖啡');
  expect(script.requests).toHaveLength(0);
});

it('keeps a translation isolated and restores the exchange for the next turn', async () => {
  const deps = { navigate: vi.fn(), currentPath: () => '/learn', locale: 'en' as const };
  script.steps = [{ content: 'Hello.' }, { content: '你好。' }];
  await useAssistant.getState().send('Translate into English: 你好。', deps);
  expect(script.requests[0]?.tools).toEqual([]);
  expect(script.requests[0]?.messages.at(-1)?.content).toBe('你好。');
  await useAssistant.getState().send('Say that in Mandarin.', deps);
  expect(script.requests[1]?.messages.map((m) => m.content)).toContain('Hello.');
  expect(script.requests[1]?.tools).toEqual([]);
  expect(deps.navigate).not.toHaveBeenCalled();
});

it('translates the original passage when changing languages in the helper', async () => {
  const deps = { navigate: vi.fn(), currentPath: () => '/talk', locale: 'zh-Hant' as const };
  const passage = '小敏今天没有给月季浇水。';
  script.steps = [
    { content: '小敏今日冇淋啲月季。' },
    { content: 'Xiaomin did not water the roses today.' },
  ];
  await useAssistant.getState().send(`請翻譯做廣東話：${passage}`, deps);
  await useAssistant.getState().send('請把目標語言改成英文。', deps);
  expect(script.requests).toHaveLength(2);
  for (const request of script.requests) {
    expect(request.tools).toEqual([]);
    expect(request.temperature).toBe(0);
    expect(request.messages).toHaveLength(2);
    expect(request.messages[1]).toEqual({ role: 'user', content: passage });
  }
  expect(script.requests[0]?.messages[0]?.content).toContain('Cantonese in Traditional Chinese');
  expect(script.requests[1]?.messages[0]?.content).toContain('into English');
  expect(deps.navigate).not.toHaveBeenCalled();
});

it('keeps a translation topic in the interactive lesson tool when the learner selects it', async () => {
  useAi.getState().update({ playground: true });
  const deps = { navigate: vi.fn(), currentPath: () => '/interactive', locale: 'en' as const };
  const topic = 'Translate into Cantonese: Where are you?';
  script.steps = [
    {
      toolCalls: [
        call('make_playground', { title: 'Cantonese practice', html: '<button>Try it</button>' }),
      ],
      finish: 'tool_calls',
    },
    { content: 'Try the practice page.' },
  ];
  await useAssistant.getState().send(topic, deps, [], 'game');
  expect(script.requests[0]?.tools?.map((tool) => tool.name)).toEqual(['make_playground']);
  expect(script.requests[0]?.messages.at(-1)).toEqual({ role: 'user', content: topic });
  expect(deps.navigate).not.toHaveBeenCalled();
});

it.each([
  [true, '我想喝茶。' + '用 成语 表达 我的 意愿 '.repeat(6)],
  [false, '我想喝茶。' + '用 成语 表达 我的 意愿 '.repeat(6)],
  [true, '我哋嘅年幼弟弟' + '喎'.repeat(12)],
  [false, '我哋嘅年幼弟弟' + '喎 '.repeat(12) + '。'],
] as const)(
  'keeps stuck replies out of future turns (streaming %s, case %#)',
  async (streaming, loop) => {
    const deps = { navigate: vi.fn(), currentPath: () => '/learn', locale: 'en' as const };
    if (streaming) {
      vi.spyOn(provider, 'chat').mockImplementationOnce((request) => {
        request.onText?.(loop);
        expect(request.signal?.aborted).toBe(true);
        return Promise.reject(new DOMException('Stopped', 'AbortError'));
      });
    } else {
      script.steps = [{ content: loop }];
    }
    await useAssistant.getState().send('How do I say I would like tea?', deps);
    expect(useAssistant.getState().items.at(-1)).toMatchObject({
      kind: 'error',
      error: 'repetition',
    });
    expect(useAssistant.getState().history).toHaveLength(0);
    expect(useAssistant.getState().draft).toBe('');
    await useAssistant.getState().send('Tell me something else.', deps);
    expect(useAssistant.getState().items.at(-1)).toMatchObject({ kind: 'reply', text: 'Done.' });
  },
);

it('preserves intentional repetition in the source sentence', async () => {
  const source = 'Please come home. '.repeat(6);
  script.steps = [{ content: source }];
  await useAssistant.getState().send('Repeat this exactly. ' + source, {
    navigate: vi.fn(),
    currentPath: () => '/learn',
    locale: 'en',
  });
  expect(useAssistant.getState().items.at(-1)).toMatchObject({ kind: 'reply', text: source });
});

it('grounds a browser follow-up in the learner’s two words without sending unrelated history or tools', async () => {
  const deps = { navigate: vi.fn(), currentPath: () => '/learn', locale: 'en' as const };
  useAi.getState().update({ provider: 'browser', browserModel: 'mo-lfm3-omni-iq4-xs-v1' });
  useAssistant.setState({
    history: [
      { role: 'user', content: 'Compare 银 and 银行.' },
      { role: 'assistant', content: 'Earlier explanation.' },
    ],
  });
  const q = 'Which of those means bank? Give just the word and pinyin.';
  script.steps = [{ content: '银行 (yínháng)' }];
  await useAssistant.getState().send(q, deps);
  const request = script.requests[0];
  expect(request?.tools).toEqual([]);
  expect(request?.messages.map((m) => m.role)).toEqual(['system', 'user']);
  expect(request?.messages[0]?.content).toContain('银行 (yínháng) = bank');
  expect(request?.messages[0]?.content).toContain('银 (yín) = silver');
  expect(request?.messages[1]?.content).toBe(q);
  expect(useAssistant.getState().history).toHaveLength(4);
});

it('opens an editable game draft without sending, limits the tool surface and keeps the page in chat', async () => {
  const user = userEvent.setup();
  useAi.getState().update({ playground: true });
  renderApp('/interactive');
  await user.type(await screen.findByPlaceholderText(/Ordering tea/), 'planets');
  await user.click(screen.getByRole('button', { name: 'Draft a game' }));
  const panel = await screen.findByRole('complementary', { name: 'Helper' });
  expect(within(panel).getByLabelText<HTMLTextAreaElement>(/Ask about Chinese/).value).toContain(
    'planets',
  );
  expect(script.requests).toHaveLength(0);
  script.steps = [
    {
      toolCalls: [
        call('make_playground', {
          title: 'Planet drill',
          html: '<button>Try the planets</button>',
        }),
      ],
      finish: 'tool_calls',
    },
    { content: 'Play.' },
  ];
  await user.click(within(panel).getByRole('button', { name: 'Send' }));
  expect(await within(panel).findByTitle('Planet drill')).toHaveAttribute(
    'sandbox',
    'allow-scripts',
  );
  expect(script.requests[0]?.tools?.map((t) => t.name)).toEqual(['make_playground']);
  expect(screen.getByRole('button', { name: 'Planet drill' })).toBeInTheDocument();
});
