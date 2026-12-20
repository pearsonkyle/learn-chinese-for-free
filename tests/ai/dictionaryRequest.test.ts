import { expect, it } from 'vitest';
import { toolDefinitions } from '../../src/ai/toolspec';
import { dictionaryRequest } from '../../src/features/assistant/dictionaryRequest';

const app = toolDefinitions('app');
const names = (q: string) => dictionaryRequest(q, app)?.tools.map((t) => t.name);
it('keeps dictionary questions in the current conversation', () => {
  expect(names('Look up 帽子.')).toEqual(['lookup_word']);
  expect(names('查一下字典，彩虹是什么意思？')).toEqual(['lookup_word']);
  expect(names('請查詞典，查一下飛機。')).toEqual(['lookup_word']);
  expect(names('Is this spelling in the dictionary?')).toEqual(['lookup_word']);
});
it('keeps only requested write tools and respects settings', () => {
  expect(names('Look up 香蕉 and add it to review.')).toEqual(['lookup_word', 'add_to_review']);
  expect(names('Look up 今天 and create a note.')).toEqual(['lookup_word', 'make_note']);
  expect(names("Look up 雨. Don't save anything.")).toEqual(['lookup_word']);
  expect(names('查词典，不要收藏。')).toEqual(['lookup_word']);
  expect(
    dictionaryRequest(
      'Look up 花 and save it',
      toolDefinitions('app', ['add_to_review']),
    )?.tools.map((t) => t.name),
  ).toEqual(['lookup_word']);
  expect(dictionaryRequest('Look up 花', toolDefinitions('app', ['lookup_word']))).toBeUndefined();
});
it.each([
  'Open the dictionary for me',
  '带我去字典',
  '打開詞典',
  'Look up 苹果 and start a quiz',
  'How can I use the dictionary offline?',
  'Where is the dictionary?',
  'Where can I check the dictionary for a word I only know in English?',
  '只记得英文意思，也能查词典找到汉语词吗？应该去哪儿？',
  '我要到哪裡查詞典，才可以看到讀音？',
  '淨係記得英文意思，喺邊度查詞典搵返個中文詞？',
  'Show the meaning of 海 and explain its grammar',
  '查一下词典，然后打开我的笔记',
  'What is my next lesson?',
])('leaves other requests on the full route: %s', (q) => {
  expect(dictionaryRequest(q, app)).toBeUndefined();
});

it.each(['Look up qvzx. If missing, try 太阳 instead.', '查词典，找不到的话再查月亮。'])(
  'permits only named alternatives after a miss: %s',
  (q) => {
    expect(names(q)).toEqual(['lookup_word']);
    expect(dictionaryRequest(q, app)?.system).toContain('explicitly named');
  },
);

it('separates a membership check from opening the dictionary and preserves write settings', () => {
  const q = 'Put that word in review once and then check the dictionary to verify it is there.';
  expect(names(q)).toEqual(['lookup_word', 'add_to_review']);
  expect(dictionaryRequest(q, app)?.system).toContain('inReview');
  expect(
    dictionaryRequest(q, toolDefinitions('app', ['add_to_review']))?.tools.map((t) => t.name),
  ).toEqual(['lookup_word']);
  expect(names('换个词，查一下“花园”的拼音，别加到复习里。')).toEqual(['lookup_word']);
  expect(names('Open the dictionary so I can check the dictionary myself.')).toBeUndefined();
});
