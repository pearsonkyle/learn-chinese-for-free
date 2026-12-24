import { describe, expect, it } from 'vitest';
import {
  checkFound,
  checkReply,
  guessedWords,
  notWords,
  readingSlips,
  unsupportedNumbers,
} from '../../src/ai/facts';
import { Dictionary } from '../../src/engines/dictionary/dictionary';
import { parseWords } from '../../src/engines/dictionary/parse';
import { fixtureDictionary, WORDS_TSV } from '../engines/fixtures';

const dictionary = fixtureDictionary();

function withWords(...lines: string[]): Dictionary {
  return new Dictionary(parseWords([WORDS_TSV, ...lines].join('\n')));
}

describe('readingSlips', () => {
  it('accepts correct readings, marked or numbered, spaced or not', () => {
    for (const reply of [
      '咖啡 (kāfēi) means coffee.',
      '**咖啡** (kā fēi)',
      '咖啡（ka1 fei1）',
      '我喝茶 (wǒ hē chá) is a sentence.',
      '你好 (ní hǎo) uses tone sandhi.',
      'Bank: 银行 (yínháng).',
    ]) {
      expect(readingSlips(reply, dictionary), reply).toEqual([]);
    }
  });

  it('flags a wrong tone or a wrong syllable, with the right reading', () => {
    expect(readingSlips('咖啡 (kāfěi) is coffee', dictionary)).toEqual([
      { text: '咖啡', said: 'kāfěi', expected: 'kāfēi' },
    ]);
    expect(readingSlips('咖啡 (kāi fēn)', dictionary)).toHaveLength(1);
    expect(readingSlips('茶 (chà)', dictionary)[0]?.expected).toBe('chá');
  });

  it('checks Cantonese readings against Jyutping with all six tones', () => {
    const words = withWords('雨伞\t雨傘\tyu3 san3\tjyu5 saan3\t10\t\tumbrella');
    expect(readingSlips('雨傘 (jyu5 saan3)', words, 'jyutping')).toEqual([]);
    expect(readingSlips('雨傘 (jyu5saan3)', words, 'jyutping')).toEqual([]);
    expect(readingSlips('雨傘 (jiu3 saap3)', words, 'jyutping')).toEqual([
      { text: '雨傘', said: 'jiu3 saap3', expected: 'jyu5 saan3' },
    ]);
    expect(readingSlips('工作日 (gung1 zok3 jat6)', words, 'jyutping')).toEqual([]);
    expect(readingSlips('工作日 (gung1 zok3 jat5)', words, 'jyutping')).toHaveLength(1);
    expect(readingSlips('雨傘 (jy5u saan3)', words, 'jyutping')).toHaveLength(1);
    expect(readingSlips('雨傘 (yǔsǎn)', words, 'jyutping')).toEqual([]);
    expect(checkReply('雨傘 (jyu5 saan3)', words, [], 'jyutping').readings).toEqual([]);
  });

  it('accepts any of a word’s readings', () => {
    expect(readingSlips('行 (háng) and 行 (xíng)', dictionary)).toEqual([]);
  });

  it('leaves English glosses and unknown words alone', () => {
    expect(readingSlips('咖啡 (coffee) and 呵啡 (hēfēi)', dictionary)).toEqual([]);
  });

  it('is lenient with neutral tones and with 一 and 不', () => {
    const words = withWords(
      '谢谢\t謝謝\txie4 xie5\tze6 ze6\t1000\t1\tthank you',
      '不是\t\tbu4 shi4\tbat1 si6\t1000\t1\tnot to be',
    );
    expect(readingSlips('谢谢 (xièxie), 谢谢 (xièxiè), 不是 (búshì)', words)).toEqual([]);
  });
});

describe('notWords', () => {
  it('lists Chinese that is not in the dictionary', () => {
    expect(notWords('我喝呵', dictionary)).toEqual(['呵']);
    expect(notWords('我喝茶。', dictionary)).toEqual([]);
  });
});

describe('unsupportedNumbers', () => {
  it('flags numbers about the learner that no tool returned', () => {
    expect(
      unsupportedNumbers('You know 50 words and studied 3 days.', ['{"wordsKnown":3}']),
    ).toEqual(['50 words']);
    expect(unsupportedNumbers('You have learned 10 of the 504 HSK 1 words.', ['10'])).toEqual([]);
  });

  it('ignores numbers that are not about the learner', () => {
    expect(unsupportedNumbers('Mandarin has 4 tones. HSK 1 has 500 words.', [])).toEqual([]);
  });
});

describe('guessedWords', () => {
  it('flags single characters run together and given a meaning', () => {
    expect(guessedWords('**茶喝 (chá hē)** – “tea drink”.', dictionary, [])).toEqual(['茶喝']);
    expect(guessedWords('茶喝 (chá hē) means tea drink.', dictionary, [])).toEqual(['茶喝']);
  });

  it('leaves real words and honest answers alone', () => {
    expect(guessedWords('**我们** (wǒmen) means we.', dictionary, [])).toEqual([]);
    expect(guessedWords('**茶喝** is not a word in the dictionary.', dictionary, [])).toEqual([]);
    expect(guessedWords('茶喝 不是一个词。', dictionary, [])).toEqual([]);
  });

  it('flags a longer phrase a tool said is not a word', () => {
    const reply = '**中国银行 (Zhōngguó Yínháng)** is a famous bank.';
    expect(guessedWords(reply, dictionary, [])).toEqual([]);
    expect(guessedWords(reply, dictionary, ['{"notAWord":"中国银行"}'])).toEqual(['中国银行']);
  });
});

describe('checkReply', () => {
  it('puts the three checks together', () => {
    const check = checkReply('You know 9 words. 咖啡 (kàfēi). 呵', dictionary, ['{"known":3}']);
    expect(check.numbers).toEqual(['9 words']);
    expect(check.readings).toHaveLength(1);
    expect(check.notWords).toEqual(['呵']);
    expect(check.guesses).toEqual([]);
    expect(checkFound(check)).toBe(true);
    expect(checkFound(checkReply('**茶喝 (chá hē)**: tea drink', dictionary, []))).toBe(true);
    expect(checkFound(checkReply('咖啡 (kāfēi)', dictionary, []))).toBe(false);
  });
});
