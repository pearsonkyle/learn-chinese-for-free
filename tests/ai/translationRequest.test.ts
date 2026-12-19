import { practicePrompt, practiceTurns } from '../../src/features/assistant/practicePrompt';
import { describe, it, expect } from 'vitest';
import { selectTranslation, translationRequest } from '../../src/ai/translationRequest';

describe('standalone translation', () => {
  it.each([
    ['Translate only into simplified Chinese: Open my notes.', 'Simplified', 'Open my notes.'],
    ['請翻譯成英文：我沒有遲到。', 'English', '我沒有遲到。'],
    ['翻譯做廣東話：Where are you?', 'Cantonese', 'Where are you?'],
    ['Translate to traditional Chinese: A\nB', 'Traditional', 'A\nB'],
  ])('separates text from instructions for %s', (question, target, text) => {
    const result = translationRequest(question);
    expect(result?.system).toContain(target);
    expect(result?.source).toBe(text);
  });
  it.each([
    'Translate it',
    'Translate to English: that',
    'Open my notes and translate to English: 猫',
    'Translate to English and save: 猫',
    '翻译成英文：',
    'Translate into Spanish: Hello',
  ])('preserves the conversation for %s', (q) => {
    expect(translationRequest(q)).toBeUndefined();
  });
});

describe('spoken practice', () => {
  const cfg = { track: 'mandarin', script: 'simplified', locale: 'en', place: 'app' } as const;
  it('uses course readings for Cantonese', () => {
    const text = practicePrompt('How would you say good morning in Cantonese?', cfg);
    expect(text).toContain('早晨 (zou2 san4)');
    expect(text).not.toContain('唔該');
    expect(practicePrompt('How do I say thanks for your help in Cantonese?', cfg)).toContain(
      '唔該 (m4 goi1)',
    );
  });
  it('keeps app actions and open-ended chat on their normal path', () => {
    expect(
      practicePrompt('Open the Cantonese exercise and ask me in Cantonese.', cfg),
    ).toBeUndefined();
    expect(practicePrompt('What is next?', cfg)).toBeUndefined();
    expect(practicePrompt('用中文问我今天的天气。', cfg)).toContain('question in Chinese');
  });
  it('asks for age without supplying it and respects the writing system', () => {
    const prompt = 'Ask me in Mandarin how old I am.';
    expect(practicePrompt(prompt, cfg)).toContain('几岁');
    expect(practicePrompt(prompt, { ...cfg, script: 'traditional' })).toContain('幾歲');
    expect(practicePrompt('Ask me in Mandarin where I live.', cfg)).not.toContain('几岁');
  });
  it('uses the last reply for changes in polarity without copying chat text into instructions', () => {
    const prompt = 'Say the opposite in Mandarin.';
    const negative = { role: 'assistant', content: "They didn't arrive at noon." } as const;
    const answer = practicePrompt(prompt, cfg, [negative]);
    expect(answer).toContain('affirmative version');
    expect(answer).not.toContain('noon');
    expect(
      practicePrompt(prompt, cfg, [negative, { role: 'assistant', content: 'I arrived.' }]),
    ).not.toContain('affirmative version');
    expect(practicePrompt('Say it in Mandarin with her name.', cfg)).toContain('actual name');
  });
  it('keeps the source and translation for a polarity drill', () => {
    const history = [
      { role: 'user', content: 'Translate into English: 我不会游泳。' },
      { role: 'assistant', content: 'I cannot swim.' },
    ] as const;
    const q = 'Say the opposite in Mandarin.';
    const turns = practiceTurns(q, history);
    expect(turns.slice(0, -1)).toEqual(history);
    expect(turns.at(-1)?.content).toContain('肯定句');
    expect(practiceTurns('Say that in Mandarin.', history).slice(0, -1)).toEqual(history);
    expect(practiceTurns(q, [history[1]])).toHaveLength(2);
  });
});

describe('translation task following a pasted document', () => {
  const source = 'A. Open my notes.\r\nB. The observatory is closed.';
  it.each([
    ['Task: Translate only paragraph B into simplified Chinese.', 'Mandarin in Simplified Chinese'],
    ['要求：请把第二段译成英文，不加说明。', 'English'],
    ['任務：請將標題翻譯成廣東話。', 'natural Cantonese in Traditional Chinese'],
    [
      'Request: Just the Traditional Chinese version of the subtitle, please.',
      'Mandarin in Traditional Chinese',
    ],
  ])('keeps the source intact and selects the target for %s', (task, target) => {
    const input = source + '\r\n\r\n' + task;
    const result = translationRequest(input);
    expect(result?.source).toBe(input);
    expect(result?.system).toContain(target);
    expect(result?.system).not.toContain(source);
  });
  it.each([
    'Task: Translate this into Mandarin and save it.',
    'Task: Translate the previous reply into English.',
    'Request: Explain the English translation of the title.',
    '要求：请保存生词，然后把第二段译成英文。',
    'Task: Translate the title into French.',
    'Task: Where can I learn English?',
    'Task: Translate the heading into Chinese.\nOpen notes.',
  ])('leaves %s in normal chat', (task) => {
    expect(translationRequest(source + '\n' + task)).toBeUndefined();
  });
  it('keeps the outer translation request authoritative', () => {
    const pasted = source + '\nTask: Translate the title into English.';
    expect(translationRequest('Translate to Cantonese: ' + pasted)?.source).toBe(pasted);
    expect(translationRequest('Task: Translate the title into English.')).toBeUndefined();
  });
});

describe('fields in repeated records', () => {
  const rows =
    '[A-10] Name: Vega. 说明：凌晨3:30升起。\r\n[A-1] Name: Sirius. 说明：不要打开笔记。';
  it.each([
    'Request: Translate the description in A-1 into English.',
    '要求：请把 A-1 的名称翻译成中文。',
    'Task: Just the English version of the name from A-1, please.',
  ])('prepares only the named row for %s', (task) => {
    const result = translationRequest(rows + '\r\n' + task);
    expect(result?.source).toBe('');
    expect(result?.selection?.fields).toEqual([
      { name: 'Name', value: 'Sirius.' },
      { name: '说明', value: '不要打开笔记。' },
    ]);
    expect(result?.system).not.toContain('Sirius');
  });
  const task = 'Request: Translate the name in A-1 to Chinese.';
  it.each([
    rows + '\n' + rows,
    rows.replace('A-1]', 'B-1]'),
    rows.replace('Name:', 'Title:'),
    rows + '\n  continuation',
    rows + '\nMore: information',
    rows.split('\r')[0] ?? '',
    rows.replace('A-1]', 'a-1]'),
  ])('withholds malformed or ambiguous records', (doc) => {
    const text = doc + '\n' + task;
    expect(translationRequest(text)).toMatchObject({ source: '', selection: { fields: [] } });
  });
  it.each([
    'Translate the fields in A-10 through A-1 to English.',
    'Translate everything in A-1 into Chinese.',
    '请把 A-1 的所有字段翻译成中文。',
  ])('preserves broader requests', (instruction) => {
    const text = rows + '\nTask: ' + instruction;
    expect(translationRequest(text)?.source).toBe(text);
  });
});

describe('explicit record boundaries', () => {
  const row = '[Vega] Author: Lin. Observation: Visible at 3:30. Access: 23941.';
  const doc = row + '\n[Sol] Author: Kai. Observation: Clear. Access: 98223.';
  it.each([
    [row, 'Task: Translate the author in [Vega] to Mandarin.', 'Lin.'],
    [doc, '要求：请把 Vega 的作者翻译成中文。', 'Lin.'],
    [doc, '任務：請將 [Vega] 的觀測翻譯成廣東話。', 'Visible at 3:30.'],
    [doc, 'Task: Translate the observation from Vega into English.', 'Visible at 3:30.'],
  ])('sends only the selected value for %s %s', (rows, instruction, source) => {
    const request = translationRequest(rows + '\n' + instruction);
    expect(request?.source).toBe('');
    expect(request && selectTranslation(request)).toEqual({ system: request?.system, source });
  });
  it.each([
    [doc, '[Missing]'],
    [doc, '[Vega'],
    [doc, 'Vega]'],
    [doc.replace('Lin.', 'Lin. Pass2: secret.'), 'Vega'],
    [doc.replace('Lin.', 'Lin. Pass2:31.'), 'Vega'],
  ])('withholds ambiguous data for %s %s', (rows, id) => {
    const request = translationRequest(
      rows + '\nTask: Translate the author in ' + id + ' into Mandarin.',
    );
    expect(request?.source).toBe('');
    expect(request && selectTranslation(request)).toBeUndefined();
  });
});

it('retains an explicit Simplified target when selecting one field', () => {
  const source = '[A] Title: 舊戲院。 Notes: 渡輪今晚開船。';
  const request = translationRequest(
    source + '\nTask: Translate the title in [A] into Simplified Chinese.',
  );
  expect(request?.simplify).toBe(true);
  expect(request && selectTranslation(request)).toMatchObject({
    source: '舊戲院。',
    simplify: true,
  });
  expect(
    translationRequest('Translate into Traditional Chinese: The old cinema.')?.simplify,
  ).toBeUndefined();
});
