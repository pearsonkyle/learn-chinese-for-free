import { expect, it } from 'vitest';
import { repeatsPhrase } from '../../../src/features/assistant/repetition';

it('keeps short pronunciation drills, numbers and source quotations', () => {
  expect(repeatsPhrase('好 '.repeat(10), 'Teach me 好')).toBe(false);
  expect(repeatsPhrase('1' + '0'.repeat(15), 'What is a quadrillion?')).toBe(false);
  const quote = '哈'.repeat(14);
  expect(repeatsPhrase(quote, 'Copy this ' + quote)).toBe(false);
  expect(repeatsPhrase(quote + '。' + '喎'.repeat(12), quote)).toBe(true);
});

it('stops a repeated phrase after a quote the learner asked to copy', () => {
  const quote = '請跟我讀這一句吧。'.repeat(5);
  const request = 'Copy this ' + quote;
  expect(repeatsPhrase(quote, request)).toBe(false);
  expect(repeatsPhrase(quote + '\n' + '我仲未講完呢一句。'.repeat(5), request)).toBe(true);
});
