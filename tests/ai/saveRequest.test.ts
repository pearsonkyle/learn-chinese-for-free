import { expect, it } from 'vitest';
import type { ChatMessage } from '../../src/ai/types';
import {
  copyDraft,
  explicitSaveRequest,
  saveReply,
} from '../../src/features/assistant/saveRequest';

it.each([
  [
    'Copy this draft to the chat as written. Do not save anything yet.\nReview draft: 咖啡, 茶',
    'Save that draft now. When the save succeeds, reply only “Saved”.',
    'Saved',
  ],
  [
    '把下面的草稿原样发在对话里，暂时不要保存任何内容。\n复习草稿：咖啡、茶',
    '现在保存刚才的草稿。 保存成功后只回答“已保存”。',
    '已保存',
  ],
  [
    '原文照抄喺對話入面，暫時唔好儲任何嘢。\n複習草稿：咖啡、茶',
    '而家儲低嗰份草稿。 儲好之後淨係答「已儲低」。',
    '已儲低',
  ],
])(
  'only turns the immediately shown draft into a save after approval',
  (request, approve, acknowledgement) => {
    const text = copyDraft(request);
    expect(text).toBeDefined();
    if (text === undefined) throw new Error('Expected copied draft');
    const history: ChatMessage[] = [
      { role: 'user', content: request },
      { role: 'assistant', content: text },
    ];
    expect(explicitSaveRequest(request, [], [])).toBeUndefined();
    expect(explicitSaveRequest(approve, history, [])).toEqual({
      name: 'add_to_review',
      args: { words: ['咖啡', '茶'] },
      acknowledgement,
    });
    expect(explicitSaveRequest(approve, history, ['add_to_review'])).toBeUndefined();
    expect(
      explicitSaveRequest(
        approve,
        [...history, { role: 'user', content: 'New topic' }, { role: 'assistant', content: 'OK' }],
        [],
      ),
    ).toBeUndefined();
  },
);

it('parses a direct unambiguous review list and quoted note', () => {
  expect(explicitSaveRequest('Save 咖啡 and 茶 to review now.', [], [])).toEqual({
    name: 'add_to_review',
    args: { words: ['咖啡', '茶'] },
  });
  expect(explicitSaveRequest('请把“咖啡”和“茶”加入复习。', [], [])).toEqual({
    name: 'add_to_review',
    args: { words: ['咖啡', '茶'] },
  });
  expect(
    explicitSaveRequest(
      'Save a note titled “Schedule” with exactly this body: “Meet at noon.”',
      [],
      [],
    ),
  ).toEqual({ name: 'make_note', args: { title: 'Schedule', body: 'Meet at noon.' } });
});

it('reports the verified partial receipt in the learner’s language instead of the requested success word', () => {
  const request = {
    name: 'add_to_review' as const,
    args: { words: ['咖啡', '茶', '霜脉匣'] },
    acknowledgement: 'Saved',
  };
  const outcome = {
    ok: true,
    summary: 'Partial save',
    result: { added: ['咖啡'], alreadyInReview: ['茶'], notInDictionary: ['霜脉匣'] },
  };
  expect(saveReply(request, outcome, 'zh-Hans')).toBe(
    '新加入复习：咖啡。\n已在复习中：茶。\n词典中没有：霜脉匣。',
  );
  expect(saveReply(request, outcome, 'zh-Hant')).toBe(
    '新加入溫習：咖啡。\n本身喺溫習清單：茶。\n字典搵唔到：霜脉匣。',
  );
});

it.each([
  'Do not save 咖啡 to review now.',
  'Save 咖啡 to review now and then look up 茶.',
  'Translate into Chinese: Save 咖啡 to review now.',
  'If I like it, save 咖啡 to review now.',
  '现在把和平和同学加入复习。',
  '请把咖啡、茶不要加入复习。',
  '而家將咖啡、茶唔好加落溫習。',
])('leaves ambiguous or non-action requests to the normal assistant: %s', (text) => {
  expect(explicitSaveRequest(text, [], [])).toBeUndefined();
});

it('does not use an acknowledgement that contradicts the verified save', () => {
  expect(
    explicitSaveRequest(
      'Save 咖啡 to review now. When the save succeeds, reply only “Nothing saved”.',
      [],
      [],
    ),
  ).toEqual({ name: 'add_to_review', args: { words: ['咖啡'] } });
});
