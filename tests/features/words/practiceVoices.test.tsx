import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import healthUnit from '../../../content/course/hsk2-u5.json';
import travelUnit from '../../../content/course/hsk2-u1.json';
import beginnerExtras from '../../../content/course/stories-hsk1.json';
import intermediateStories from '../../../content/course/stories-hsk2.json';
import beginnerStories from '../../../content/course/stories.json';
import { TONE_SETS } from '../../../src/features/speak/toneDrills';
import { PracticeVoices } from '../../../src/features/words/PracticeVoices';
import { SoundBySound } from '../../../src/features/words/SoundBySound';
import { practiceRecording, practiceSpeakers } from '../../../src/features/words/practiceAudio';
import readings from '../../../src/features/words/drillReadings.json';
import { VoiceContext } from '../../../src/features/words/voiceContext';

it('ships eight distinct files for every bundled Mandarin reading', () => {
  for (const set of TONE_SETS) {
    if (set.system !== 'mandarin') continue;
    for (const item of set.items) {
      expect(practiceRecording(item.text, item.readings.join(' ')), item.text).toBeDefined();
    }
  }
  for (const [word, entry] of Object.entries(readings)) {
    const takes = (typeof entry === 'string' ? [entry] : entry).flatMap((reading) =>
      practiceSpeakers.map(({ id }) => {
        const url = practiceRecording(word, reading, id);
        if (!url) throw new Error(`${word} ${reading}`);
        const bytes = readFileSync('public/' + url.slice(import.meta.env.BASE_URL.length));
        expect(bytes.length).toBeGreaterThan(2000);
        return bytes.toString('base64');
      }),
    );
    expect(new Set(takes).size, word).toBe(takes.length);
  }
  expect(practiceRecording('咖啡', 'kā fēi')).toBeDefined();
  expect(practiceRecording('女儿', 'nu:3 er2')).toBeDefined();
  expect(practiceRecording('办公室', 'ban4 gong1 shi4')).toBeDefined();
  expect(practiceRecording('好', 'hǎo')).toBeDefined();
  expect(practiceRecording('好', 'hào')).toBeUndefined();
  expect(practiceRecording(' 好\n', 'hǎo')).toEqual(practiceRecording('好', 'hǎo'));
  expect(practiceRecording('好', 'hǎo', 99)).toBeUndefined();
  expect(practiceRecording('绿', 'lu:4')).toEqual(practiceRecording('绿', 'lǜ'));
  expect(practiceRecording('把', 'ba4')).toBeUndefined();
  expect(practiceRecording('银行', 'yín háng')).toBeDefined();
  expect(practiceRecording('银行', 'yín xíng')).toBeUndefined();
  expect(practiceRecording('睡觉', 'shuì jiào')).toBeDefined();
  expect(practiceRecording('睡觉', 'shuì jué')).toBeUndefined();
  expect(practiceRecording('行', 'xíng')).toBeDefined();
  expect(practiceRecording('行', 'háng')).toMatch(/-hang2-6\.mp3$/);
  expect(practiceRecording('行')).toEqual(practiceRecording('行', 'xíng'));
  expect(practiceRecording('行', 'xìng')).toBeUndefined();
  expect(practiceRecording('中', 'zhòng')).toMatch(/-zhong4-6\.mp3$/);
  expect(practiceRecording('长', 'zhǎng')).toMatch(/-zhang3-6\.mp3$/);
  expect(practiceRecording('一下', 'yī xià')).toBeDefined();
  expect(practiceRecording('一下', 'yí xià')).toBeUndefined();
  expect(practiceRecording('衣服', 'yī fu')).toBeDefined();
  expect(practiceRecording('去', 'qù')).toBeDefined();
  expect(practiceRecording('菜', 'cài')).toBeDefined();
  expect(practiceRecording('妈妈骂马吗？', 'mā ma mà mǎ ma')).toBeDefined();
  expect(practiceRecording('学生')).toEqual(practiceRecording('学生', 'xué shēng'));
  expect(practiceRecording('学生', 'xué sheng')).toMatch(/-xue2-sheng5-6\.mp3$/);
  const checkup = healthUnit.lessons
    .flatMap((lesson) => lesson.words)
    .find((word) => word.word === '检查');
  expect(checkup).toBeDefined();
  expect(practiceRecording('检查', checkup?.pinyin)).toBeDefined();
  expect(practiceRecording('检查', 'jiǎn cháo')).toBeUndefined();
  expect(practiceRecording('睡着', 'shuì zháo')).toBeDefined();
  expect(practiceRecording('睡着', 'shuì zhe')).toBeUndefined();
  expect(practiceRecording('空调', 'kōng tiáo')).toBeDefined();
  expect(practiceRecording('空调', 'kōng diào')).toBeUndefined();
});

it('ships every vocabulary reading and grammar example in the HSK 2 travel unit', () => {
  for (const { words, grammar } of travelUnit.lessons) {
    for (const { word, pinyin } of words)
      expect(practiceRecording(word, pinyin), `${word} ${pinyin}`).toBeDefined();
    for (const { zh } of grammar.examples) expect(practiceRecording(zh), zh).toBeDefined();
  }
  expect(practiceRecording('我去过北京。', 'wǒ qù guo běi jīng')).toBeDefined();
  expect(practiceRecording('我去过北京。', 'wǒ qù guò běi jīng')).toBeUndefined();
});

it('compares bundled syllables without the optional word sounds pack', () => {
  const speak = vi.fn();
  render(
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop: vi.fn(),
      }}
    >
      <SoundBySound word="喝茶" pinyin="he1 cha2" lang="zh-Hans" toneColours />
    </VoiceContext>,
  );
  const summary = screen.getByText('Compare Mandarin voices · chá');
  fireEvent.click(summary);
  const details = summary.closest('details');
  if (!details) throw new Error('Missing syllable comparison');
  fireEvent.click(within(details).getByRole('button', { name: 'Male 2' }));
  expect(speak.mock.calls[0]).toEqual([
    '茶',
    'mandarin',
    1,
    undefined,
    undefined,
    'cha2',
    1,
    58,
    practiceRecording('茶', 'cha2', 58),
  ]);
});

it('offers all eight voices for every line in supported HSK 1 and HSK 2 stories', () => {
  const stories = [
    ...beginnerStories.stories,
    ...beginnerExtras.stories,
    ...intermediateStories.stories,
  ];
  for (const id of [
    'hsk1-hello',
    'hsk1-family',
    'hsk1-dates',
    'hsk1-talent',
    'hsk1-work',
    'hsk1-saturday',
    'hsk1-cafe',
    'hsk2-travel',
    'hsk2-team',
  ]) {
    const story = stories.find((entry) => entry.id === id);
    if (!story) throw new Error(id);
    for (const { zh } of story.lines) {
      for (const { id: sid } of practiceSpeakers) {
        expect(practiceRecording(zh, undefined, sid), zh).toBeDefined();
      }
    }
  }
  const travel = '安娜在长城上照相。';
  expect(practiceRecording(travel, 'ān nà zài cháng chéng shàng zhào xiàng')).toBeDefined();
  expect(practiceRecording(travel, 'ān nà zài zhǎng chéng shàng zhào xiàng')).toBeUndefined();
  const phone = stories.find(({ id }) => id === 'hsk1-phone');
  if (!phone) throw new Error('hsk1-phone');
  for (const { zh } of phone.lines) {
    for (const { id: sid } of practiceSpeakers) {
      if (zh.includes('哪儿')) expect(practiceRecording(zh, undefined, sid), zh).toBeUndefined();
      else expect(practiceRecording(zh, undefined, sid), zh).toBeDefined();
    }
  }
});

it('works without a voice pack, respects microphone use and never substitutes another reading or language', () => {
  const speak = vi.fn(),
    stop = vi.fn();
  const view = (
    text: string,
    reading: string,
    castReady = false,
    disabled = false,
    canto = false,
  ) => (
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop,
        castReady,
      }}
    >
      <PracticeVoices
        text={text}
        reading={reading}
        language={canto ? 'cantonese' : 'mandarin'}
        beforePlay={stop}
        disabled={disabled}
      />
    </VoiceContext>
  );
  const { rerender } = render(view('你好', 'ni3 hao3'));
  const buttons = screen.getAllByRole('button', { name: /^(Female|Male) \d$/ });
  expect(buttons.map((b) => b.textContent)).toEqual([
    'Female 1',
    'Female 2',
    'Female 3',
    'Female 4',
    'Male 1',
    'Male 2',
    'Male 3',
    'Male 4',
  ]);
  buttons.forEach((b, i) => {
    const id = practiceSpeakers[i]?.id;
    fireEvent.click(b);
    expect(speak).toHaveBeenLastCalledWith(
      '你好',
      'mandarin',
      1,
      undefined,
      undefined,
      'ni3 hao3',
      1,
      id,
      practiceRecording('你好', 'ni3 hao3', id),
    );
  });
  expect(stop).toHaveBeenCalledTimes(8);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Slow playback' }));
  fireEvent.click(screen.getByRole('button', { name: 'Male 2' }));
  expect(speak).toHaveBeenLastCalledWith(
    '你好',
    'mandarin',
    0.75,
    undefined,
    undefined,
    'ni3 hao3',
    1,
    58,
    practiceRecording('你好', 'ni3 hao3', 58),
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Slow playback' }));
  rerender(view('妈', 'ma1', false, true));
  for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
  rerender(view('把', 'ba4', true));
  expect(screen.queryByRole('button')).toBeNull();
  rerender(view('妈', 'ma1', true, false, true));
  expect(screen.queryByRole('button')).toBeNull();
  rerender(view('青蛙', 'qing1 wa1'));
  expect(screen.queryByRole('button')).toBeNull();
  rerender(view('青蛙', 'qing1 wa1', true));
  fireEvent.click(screen.getByRole('button', { name: 'Male 2' }));
  expect(speak).toHaveBeenLastCalledWith(
    '青蛙',
    'mandarin',
    0.88,
    undefined,
    undefined,
    'qing1 wa1',
    1,
    58,
    undefined,
  );
});

it('offers a collapsed comparison for a bundled story line without a voice pack', () => {
  const speak = vi.fn();
  const stopNarration = vi.fn();
  render(
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop: vi.fn(),
        castReady: false,
      }}
    >
      <PracticeVoices text="我想喝茶。" collapsed beforePlay={stopNarration} />
    </VoiceContext>,
  );
  const summary = screen.getByText('Compare Mandarin voices');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(summary);
  expect(summary.closest('details')).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: 'Female 3' }));
  expect(stopNarration).toHaveBeenCalledOnce();
  expect(speak).toHaveBeenCalledWith(
    '我想喝茶。',
    'mandarin',
    1,
    undefined,
    undefined,
    undefined,
    1,
    31,
    practiceRecording('我想喝茶。', undefined, 31),
  );
});

it('plays both members of a sound pair in the chosen voice at the chosen speed', () => {
  const speak = vi.fn<React.ContextType<typeof VoiceContext>['speak']>();
  render(
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop: vi.fn(),
      }}
    >
      <PracticeVoices
        text="趴"
        reading="pā"
        sequence={[
          { text: '八', reading: 'bā' },
          { text: '趴', reading: 'pā' },
        ]}
      />
    </VoiceContext>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Play both sounds' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Slow playback' }));
  fireEvent.click(screen.getByRole('button', { name: 'Male 4' }));
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    '八',
    'mandarin',
    0.75,
    expect.any(Function),
    undefined,
    'bā',
    1,
    21,
    practiceRecording('八', 'bā', 21),
  );
  speak.mock.calls[0]?.[3]?.();
  expect(speak).toHaveBeenLastCalledWith(
    '趴',
    'mandarin',
    0.75,
    undefined,
    undefined,
    'pā',
    1,
    21,
    practiceRecording('趴', 'pā', 21),
  );
});

it('plays all four tones in order with the same selected speaker', () => {
  const speak = vi.fn<React.ContextType<typeof VoiceContext>['speak']>();
  const sequence = [
    { text: '妈', reading: 'mā' },
    { text: '麻', reading: 'má' },
    { text: '马', reading: 'mǎ' },
    { text: '骂', reading: 'mà' },
  ];
  render(
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop: vi.fn(),
      }}
    >
      <PracticeVoices text="马" reading="mǎ" sequence={sequence} />
    </VoiceContext>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Play all four tones' }));
  fireEvent.click(screen.getByRole('button', { name: 'Female 2' }));
  for (const [i, { text, reading }] of sequence.entries()) {
    expect(speak.mock.calls[i]?.slice(6)).toEqual([1, 13, practiceRecording(text, reading, 13)]);
    expect(speak.mock.calls[i]?.[0]).toBe(text);
    speak.mock.calls[i]?.[3]?.();
  }
  expect(speak).toHaveBeenCalledTimes(4);
});

it('plays the same reading in a female and male voice at the selected speed', () => {
  const speak = vi.fn<React.ContextType<typeof VoiceContext>['speak']>();
  const beforePlay = vi.fn();
  render(
    <VoiceContext
      value={{
        canSpeak: () => true,
        hasRecording: () => false,
        speaking: false,
        speak,
        stop: vi.fn(),
      }}
    >
      <PracticeVoices text="学生" reading="xué sheng" beforePlay={beforePlay} />
    </VoiceContext>,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Slow playback' }));
  fireEvent.click(screen.getByRole('button', { name: 'Play female then male' }));
  expect(beforePlay).toHaveBeenCalledOnce();
  expect(speak).toHaveBeenCalledExactlyOnceWith(
    '学生',
    'mandarin',
    0.75,
    expect.any(Function),
    undefined,
    'xué sheng',
    1,
    6,
    expect.stringContaining('-xue2-sheng5-6.mp3'),
  );
  speak.mock.calls[0]?.[3]?.();
  expect(speak).toHaveBeenLastCalledWith(
    '学生',
    'mandarin',
    0.75,
    undefined,
    undefined,
    'xué sheng',
    1,
    10,
    expect.stringContaining('-xue2-sheng5-10.mp3'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Play female then male' }));
  speak.mock.calls[2]?.[3]?.();
  expect(speak.mock.calls.map((call) => call[7])).toEqual([6, 10, 13, 58]);
});
