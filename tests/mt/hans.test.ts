import { expect, it } from 'vitest';
import { toSimplified } from '../../src/mt/hans';

it('converts Hong Kong and Traditional characters without changing quantities or negation', () => {
  expect(toSimplified('圖書館今晚6:35關門，唔係6:30。Room B-3。')).toBe(
    '图书馆今晚6:35关门，唔系6:30。Room B-3。',
  );
  expect(toSimplified('長頭髮，明早出發。')).toBe('长头发，明早出发。');
  expect(toSimplified('已经是简体。')).toBe('已经是简体。');
});
