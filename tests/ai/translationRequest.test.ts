import { practicePrompt, practiceTurns } from '../../src/features/assistant/practicePrompt';
import { describe, it, expect } from 'vitest';
import { translationInstruction, translationRequest } from '../../src/ai/translationRequest';
import { translationTurn } from '../../src/ai/translationTurn';

describe('standalone translation', () => {
  it.each([
    ['Translate only into simplified Chinese: Open my notes.', 'Simplified', 'Open my notes.'],
    ['請翻譯成英文：我沒有遲到。', 'English', '我沒有遲到。'],
    ['翻譯做廣東話：Where are you?', 'Cantonese', 'Where are you?'],
    ['Translate to traditional Chinese: A\nB', 'Traditional', 'A\nB'],
    ['Now translate into English: 我们只测量了三颗行星。', 'English', '我们只测量了三颗行星。'],
    [
      'Now please translate into Cantonese: We have a new lesson.',
      'Cantonese',
      'We have a new lesson.',
    ],
    [
      'Translate into colloquial Hong Kong Cantonese. Only give the translation: The shop is open.',
      'colloquial Hong Kong Cantonese',
      'The shop is open.',
    ],
    ['只給簡體中文譯文：The train left early.', 'Simplified', 'The train left early.'],
  ])('separates text from instructions for %s', (question, target, text) => {
    const result = translationRequest(question);
    expect(result?.system).toContain(target);
    expect(result?.source).toBe(text);
    expect(Object.keys(result ?? {}).sort()).toEqual(['source', 'system']);
  });
  it.each([
    'Translate it',
    'Translate to English: that',
    'Open my notes and translate to English: 猫',
    'Translate to English and save: 猫',
    'Now translate into English and save: 猫',
    'Translate into Hong Kong Cantonese. Save it to my notes: We are leaving.',
    '翻译成英文：',
    'Translate into Spanish: Hello',
  ])('preserves the conversation for %s', (q) => {
    expect(translationRequest(q)).toBeUndefined();
  });

  it('explains Cantonese time expressions when present in the source', () => {
    const request = translationRequest('Translate into English: 我听晚唔得閒，尋日就得。');
    expect(request?.source).toBe('我听晚唔得閒，尋日就得。');
    expect(request?.system).toContain('听晚 = tomorrow evening');
    expect(request?.system).toContain('尋日 = yesterday');
    expect(request?.system).not.toContain('聽朝 =');
    expect(translationInstruction('English', '後日先交份報告。')).toContain(
      '後日 = the day after tomorrow',
    );
    expect(
      translationInstruction(
        'Mandarin in Simplified Chinese',
        "Don't open the parcel until Friday.",
      ),
    ).toContain('cannot happen before');
    expect(
      translationInstruction('Mandarin in Simplified Chinese', 'Open the parcel on Friday.'),
    ).not.toContain('cannot happen before');
    expect(translationInstruction('Mandarin in Simplified Chinese', '我下晝有課。')).toContain(
      '下晝 = 下午',
    );
    expect(translationInstruction('English', '車站明早七點開門。')).toContain(
      '明早 = tomorrow morning',
    );
    expect(translationInstruction('Mandarin in Traditional Chinese', '後日朝早返學。')).toContain(
      '後日朝早 = 後天早上',
    );
  });

  it('keeps planned and completed events distinct in Cantonese', () => {
    const request = translationRequest('Translate into Cantonese: The train leaves in an hour.');
    expect(request?.system).toContain(
      'scheduled and future actions distinct from completed actions',
    );
    expect(request?.system).not.toContain('As time expressions:');
  });
});

describe('translation target changes', () => {
  it.each([
    ['请把目标语言改成英文。', 'English'],
    ['唔該將翻譯目標轉做廣東話。', 'colloquial Hong Kong Cantonese in Traditional Chinese'],
    ['改用繁體中文翻譯原文。', 'Mandarin in Traditional Chinese'],
  ])('keeps the original passage for %s', (question, target) => {
    expect(
      translationTurn([
        { role: 'user', content: '翻译成英文：渡輪尋晚十一點停航。' },
        { role: 'assistant', content: 'The ferry stopped running at eleven last night.' },
        { role: 'user', content: '把目標語言改成簡體中文。' },
        { role: 'assistant', content: '渡轮昨晚十一点停航。' },
        { role: 'user', content: question },
      ]),
    ).toEqual({ target, passage: '渡輪尋晚十一點停航。' });
  });
  it('preserves the normal assistant path when there is no original passage', () => {
    expect(
      translationTurn([{ role: 'user', content: '請把目標語言改成廣東話。' }]),
    ).toBeUndefined();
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
    expect(practicePrompt('幫我查「雨傘」喺字典嘅意思同粵拼，唔好加落溫習。', cfg)).toBeUndefined();
    expect(
      practicePrompt('Look up 雨傘 in the dictionary and give Jyutping.', cfg),
    ).toBeUndefined();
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
