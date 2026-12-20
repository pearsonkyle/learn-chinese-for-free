import { readFileSync } from 'node:fs';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import beginnerExtras from '../../../content/course/stories-hsk1.json';
import beginnerStories from '../../../content/course/stories.json';
import { TONE_SETS } from '../../../src/features/speak/toneDrills';
import { PracticeVoices } from '../../../src/features/words/PracticeVoices';
import { practiceRecording, practiceSpeakers } from '../../../src/features/words/practiceAudio';
import readings from '../../../src/features/words/drillReadings.json';
import { VoiceContext } from '../../../src/features/words/voiceContext';

it('ships six distinct files for every bundled Mandarin reading', () => {
  for (const set of TONE_SETS) {
    if (set.system !== 'mandarin') continue;
    for (const item of set.items) {
      expect(practiceRecording(item.text, item.readings.join(' ')), item.text).toBeDefined();
    }
  }
  for (const [word, reading] of Object.entries(readings)) {
    const files = practiceSpeakers.map(({ id }) => {
      const url = practiceRecording(word, reading, id);
      if (!url) throw new Error(word);
      const bytes = readFileSync('public/' + url.slice(import.meta.env.BASE_URL.length));
      expect(bytes.length).toBeGreaterThan(2000);
      return bytes.toString('base64');
    });
    expect(new Set(files).size, word).toBe(6);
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
});

it('offers all six voices for every line in four beginner stories', () => {
  const stories = [...beginnerStories.stories, ...beginnerExtras.stories];
  for (const id of ['hsk1-hello', 'hsk1-family', 'hsk1-work', 'hsk1-saturday']) {
    const story = stories.find((entry) => entry.id === id);
    if (!story) throw new Error(id);
    for (const { zh } of story.lines) {
      for (const { id: sid } of practiceSpeakers) {
        expect(practiceRecording(zh, undefined, sid), zh).toBeDefined();
      }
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
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual([
    'Female 1',
    'Female 2',
    'Female 3',
    'Male 1',
    'Male 2',
    'Male 3',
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
  expect(stop).toHaveBeenCalledTimes(6);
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
