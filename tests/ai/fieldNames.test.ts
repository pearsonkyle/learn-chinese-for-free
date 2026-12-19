import { expect, it } from 'vitest';
import { fieldIndex } from '../../src/ai/fieldNames';
it.each([
  ['說明', ['Author', 'Instructions'], 1],
  ['pronunciation', ['發音', '拼音'], 0],
  ['Orbital period', ['半径', '公转周期'], 1],
  ['作者', ['Subject', 'AUTHOR'], 1],
  ['temperature', ['氣溫', '温度'], 1],
  ['quantity', ['Weight', 'Total'], -1],
  ['Director', ['Notes', 'Status'], -1],
  ['price', ['Unit price', 'Total'], -1],
  ['inventory', ['Current pass', '清單'], 1],
  ['公告', ['Bulletin', 'Announcement'], -1],
  ['姓名', ['Name', '姓名'], 1],
  ['质量', ['Mass', 'Quality'], -1],
  ['Source', ['Source', 'source'], -1],
  ['字幕', ['Subject', 'Title'], -1],
] as const)('matches only an unambiguous heading for %s', (name, labels, expected) => {
  expect(fieldIndex(name, [...labels])).toBe(expected);
});
