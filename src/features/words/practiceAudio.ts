import { readSyllable } from '../../engines/romanise/pinyin';
import readings from './drillReadings.json';
import speakers from './practiceSpeakers.json';

export const practiceSpeakers = speakers;
const drillReadings = new Map<string, string | string[]>(Object.entries(readings));
const speakerIds = new Set(practiceSpeakers.map(({ id }) => id));

/** Only use a bundled example for the exact dictionary reading. */
export function practiceRecording(
  text: string,
  reading?: string,
  speaker = practiceSpeakers[0]?.id,
): string | undefined {
  const sample = text.trim();
  const entry = drillReadings.get(sample);
  if (!entry || speaker === undefined || !speakerIds.has(speaker)) return;
  const variants = typeof entry === 'string' ? [entry] : entry;
  let suffix = '';
  if (reading?.trim()) {
    const key = reading
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .split(/\s+/u)
      .map((s) => {
        const { base, tone } = readSyllable(s);
        return base.replace(/ü/g, 'v') + String(tone);
      })
      .join(' ');
    const variant = variants.indexOf(key);
    if (variant < 0) return;
    if (variant > 0) suffix = '-' + key.replaceAll(' ', '-');
  }
  const name = Array.from(sample, (char) => (char.codePointAt(0) ?? 0).toString(16)).join('-');
  return `${import.meta.env.BASE_URL}pronunciation/${name}${suffix}-${String(speaker)}.mp3`;
}

export function canCompare(
  text: string,
  reading: string | undefined,
  castReady: boolean | undefined,
): boolean {
  const sample = text.trim();
  if (!sample) return false;
  return drillReadings.has(sample) ? !!practiceRecording(sample, reading) : !!castReady;
}
