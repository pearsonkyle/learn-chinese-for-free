import { useState } from 'react';
import { moRecording } from '../../ai/moVoice';
import { useLocale } from '../../i18n/context';
import { deliveryFor, englishSpeaker, speakerId } from '../clips/cast';
import type { Mouth } from '../clips/scene/timing';
import { useVoice, type SpeechTiming, type ChineseVoice } from '../words/voiceContext';
export type Track = { start: number; frames: Mouth[] };
export const STEP = 50;

/** One jaw pose per 50 ms of actual playback, including leading and internal silence.
 * Keep only poses after analysis, so long replies don't hold on to audio buffers. */
export function jawTrack(timing: SpeechTiming, text: string): Track {
  if (timing.kind === 'system') {
    // Browser speech exposes no samples. Alternate small openings with rests.
    const frames: Mouth[] = [];
    for (const char of text) {
      const pattern: Mouth[] = /[\p{L}\d]/u.test(char)
        ? ['mid', 'open', 'mid', 'closed']
        : ['closed', 'closed'];
      const n = Math.max(
        1,
        Math.round(
          (pattern.length * (/[a-z]/i.test(char) ? 0.42 : 1)) / Math.max(0.4, timing.rate),
        ),
      );
      for (let i = 0; i < n; i++)
        frames.push(pattern[Math.floor((i * pattern.length) / n)] ?? 'closed');
    }
    return { start: timing.startedAt, frames };
  }
  const { samples, sampleRate } = timing;
  const size = Math.max(1, Math.round((sampleRate * STEP) / 1000));
  const levels: number[] = [];
  let peak = 0;
  for (let offset = 0; offset < samples.length; offset += size) {
    let energy = 0;
    const end = Math.min(offset + size, samples.length);
    for (let i = offset; i < end; i++) {
      const value = samples[i] ?? 0;
      energy += value * value;
    }
    const rms = Math.sqrt(energy / (end - offset));
    peak = Math.max(peak, rms);
    levels.push(rms);
  }
  const floor = Math.max(0.003, peak * 0.06);
  const frames: Mouth[] = levels.map((v, i) => {
    const smooth = (v * 2 + (levels[i - 1] ?? 0) + (levels[i + 1] ?? 0)) / 4;
    if (v < floor && smooth < floor * 2) return 'closed';
    return smooth >= Math.max(0.009, peak * 0.37) ? 'open' : 'mid';
  });
  return { start: timing.startedAt, frames };
}

export function useMo() {
  const voice = useVoice();
  const [track, setTrack] = useState<Track | null>(null);
  const locale = useLocale();
  const speak = (text: string, language: ChineseVoice | 'en' = 'mandarin', file?: string) => {
    const recording = file ?? (language === 'mandarin' ? moRecording(text) : undefined);
    const [pace, pitch] = deliveryFor('mo');
    setTrack(null);
    voice.speak(
      text,
      language,
      recording ? 1 : pace,
      () => {
        setTrack(null);
      },
      (timing) => {
        setTrack(jawTrack(timing, text));
      },
      undefined,
      pitch,
      language === 'en' ? englishSpeaker('mo') : speakerId('mo'),
      recording,
    );
  };
  return {
    clearTrack: () => {
      setTrack(null);
    },
    track: voice.speaking ? track : null,
    speak,
    voice,
    name: locale === 'en' ? 'Mo · 小墨' : '小墨 · Mo',
  };
}
