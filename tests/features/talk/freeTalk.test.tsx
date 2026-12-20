import { existsSync } from 'node:fs';
import takes from '../../../src/ai/moLines.json';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAi } from '../../../src/ai/config';
import {
  moGreeting,
  moRecording,
  moResponse,
  TOPICS,
  freeTalkPrompt,
  newWords,
  parseFreeReply,
} from '../../../src/ai/freeTalk';
import type { ChatProvider, ChatRequest, ChatResult } from '../../../src/ai/types';
import { renderApp } from '../../app/renderApp';
import { fixtureDictionary } from '../../engines/fixtures';
import { learningFixtures } from '../words/learningSetup';

const script: { replies: string[]; requests: ChatRequest[] } = { replies: [], requests: [] };

const provider: ChatProvider = {
  label: 'Test model',
  chat: (request) => {
    script.requests.push(request);
    const result: ChatResult = {
      content: script.replies.shift() ?? '你好！',
      reasoning: '',
      toolCalls: [],
      finish: 'stop',
      usage: null,
      ms: 1,
    };
    return Promise.resolve(result);
  },
};

vi.mock('../../../src/ai/providers', () => ({
  providerFor: () => Promise.resolve(provider),
  releaseBrowserEngine: () => Promise.resolve(),
}));

const dictionary = fixtureDictionary();

describe('free chat replies', () => {
  it('keeps the Chinese, the English and a correction, dropping readings the model added', () => {
    const reply = parseFreeReply(
      '**你好 (nǐ hǎo)！你喝茶吗？**\nEN: Hello! Do you drink tea?\nFIX: 我喝茶。',
      dictionary,
    );
    expect(reply).toEqual({
      zh: '你好！你喝茶吗？',
      en: 'Hello! Do you drink tea?',
      fix: '我喝茶。',
    });
  });

  it('keeps the opening offline, in the requested script and on topic', () => {
    for (const topic of TOPICS) {
      const reply = moGreeting(topic, 'simplified');
      expect(reply.zh).toContain('？');
      expect(reply.en).toContain('?');
    }
    expect(moGreeting('free', 'traditional').zh).toContain('什麼');
    expect(moGreeting('food', 'simplified').zh).toContain('鱼');
  });

  it('separates speaker labels and inline English from Mandarin playback', () => {
    expect(parseFreeReply('小墨：你好！ EN: Hello! FIX: 你好。', null)).toEqual({
      zh: '你好！',
      en: 'Hello!',
      fix: '你好。',
    });
    expect(newWords('小墨', dictionary, new Set())).toEqual([]);
  });

  it('ignores praise, copies and unrelated sentences presented as corrections', () => {
    for (const fix of ['你的句子没问题！', '我喝茶。', '你好！']) {
      expect(parseFreeReply('你好！\nFIX: ' + fix, dictionary, '我喝茶').fix).toBe('');
    }
  });
  it('keeps translation labels out of the speech in both scripts', () => {
    for (const label of ['English translation:', '英文：', '英語：', 'Translation:']) {
      expect(parseFreeReply('你好！\n' + label + ' Hello!', null)).toEqual({
        zh: '你好！',
        en: 'Hello!',
        fix: '',
      });
    }
  });
  it('ships every prepared reply with matching audio in both scripts', () => {
    for (const [key, [simple, traditional, en]] of Object.entries(takes)) {
      const file = 'scenes/audio/chat-mo-' + key + '.mp3';
      expect(simple && traditional && en).toBeTruthy();
      expect(moRecording(simple ?? '')).toContain(file);
      expect(moRecording(traditional ?? '')).toContain(file);
      expect(existsSync('public/' + file)).toBe(true);
    }
  });
  it('drops a correction with Chinese that is not in the dictionary', () => {
    expect(parseFreeReply('你好！\nFIX: 我呵茶。', dictionary).fix).toBe('');
  });

  it('lists the words the learner does not know yet, with dictionary readings', () => {
    const words = newWords('你喝咖啡吗？', dictionary, new Set(['你', '喝']));
    expect(words.map((word) => [word.word, word.entry.pinyin])).toEqual([['咖啡', 'ka1 fei1']]);
  });

  it('asks for the learner’s words, the script and no pinyin', () => {
    const prompt = freeTalkPrompt({
      knownWords: ['你好', '茶'],
      script: 'traditional',
      topic: 'food',
    });
    expect(prompt).toMatch(/food and drink/);
    expect(prompt).toMatch(/Traditional Chinese/);
    expect(prompt).toMatch(/你好 茶/);
    expect(prompt).toMatch(/Never write pinyin/);
  });
});

learningFixtures();

beforeEach(() => {
  script.replies = [];
  script.requests = [];
  useAi.getState().update({ provider: 'server', baseUrl: 'http://localhost:1234/v1' });
});

afterEach(() => {
  useAi.getState().update({ provider: 'off', baseUrl: '' });
});

describe('Chat freely', () => {
  it('keeps browser greetings and exact questions local and passes that exchange to follow-up inference', async () => {
    useAi.getState().update({ provider: 'browser', browserModel: 'mo-lfm3-omni-iq4-xs-v1' });
    const user = userEvent.setup();
    renderApp('/talk/free');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    const input = await screen.findByPlaceholderText(/Write in Chinese/);
    await user.type(input, '小墨，你喜欢吃鱼吗？');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(script.requests).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: /Replies from Mo/ })).toHaveLength(2);
    await user.type(input, '你喜欢吃鱼吗？为什么？');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => {
      expect(script.requests).toHaveLength(1);
    });
    expect(script.requests[0]?.messages.at(-2)?.content).toContain('我最爱吃鱼');
  });
  it('reuses the same offline takes in either script without intercepting compound messages', () => {
    const line = moResponse('小墨，你喜歡吃魚嗎？', 'traditional');
    expect(line?.zh).toContain('魚');
    expect(moRecording(line?.zh ?? '')).toMatch(/chat-mo-fish.mp3$/);
    expect(moResponse('你好，我想学数学', 'simplified')).toBeNull();
    for (const topic of TOPICS) {
      expect(moRecording(moGreeting(topic, 'simplified').zh)).toContain(
        'chat-mo-' + topic + '.mp3',
      );
      expect(moRecording(moGreeting(topic, 'traditional').zh)).toContain(
        'chat-mo-' + topic + '.mp3',
      );
    }
  });

  it('asks for a model first', async () => {
    useAi.getState().update({ provider: 'off' });
    renderApp('/talk/free');
    expect(await screen.findByRole('button', { name: 'Hear Mo' })).toBeEnabled();
    expect(await screen.findByText('To chat freely, connect a model first.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings → AI' })).toHaveAttribute('href', '/me/ai');
  });

  it('offers all eight bundled speakers for a punctuated greeting without a voice pack', async () => {
    const user = userEvent.setup();
    script.replies = ['你好！\nEN: Hello!'];
    renderApp('/talk/free');
    await user.click(await screen.findByRole('button', { name: 'Start' }));
    const group = await screen.findByRole('group', { name: 'Compare Mandarin voices' });
    expect(within(group).getAllByRole('button', { name: /^(Female|Male) \d$/ })).toHaveLength(8);
    expect(
      within(group).getByRole('button', { name: 'Play female then male' }),
    ).toBeInTheDocument();
  });

  it('opens the conversation, then replies with readings, new words and a gentle fix', async () => {
    const user = userEvent.setup();
    script.replies = [
      '你好！你喝茶吗？\nEN: Hello! Do you drink tea?',
      '我喝咖啡。\nEN: I drink coffee.\nFIX: 我喝茶。',
    ];
    renderApp('/talk/free');
    await user.click(await screen.findByRole('button', { name: 'Food and drink' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));

    const first = await screen.findByText('New words');
    expect(script.requests[0]?.messages[0]?.content).toMatch(/food and drink/);
    const turn = first.closest('li') as HTMLElement;
    await user.click(within(turn).getByRole('button', { name: 'Show English' }));
    expect(within(turn).getByText('Hello! Do you drink tea?')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Write in Chinese/), '我喝茶的');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/A more natural way to say it/)).toBeInTheDocument();
    expect(screen.getByText('我喝茶的')).toBeInTheDocument();
    await waitFor(() => {
      expect(script.requests).toHaveLength(2);
    });
    expect(script.requests[1]?.messages.at(-1)).toEqual({ role: 'user', content: '我喝茶的' });
  });
});
