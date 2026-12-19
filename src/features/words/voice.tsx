import { practiceRecording } from './practiceAudio';
import { wordWindow } from '../../engines/voice/timing';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { contentStore } from '../../content/store';
import type { WordSounds } from '../../engines/sounds/wordSounds';
import { decodeAudio, type AudioDecoder } from '../../tts/decode';
import { timeStretch } from '../../tts/stretch';
import { MAX_SPEED, MIN_SPEED } from '../../tts/types';
import { createSpeechDeps } from '../translator/speechDeps';
import { useSpeechOutput, type SpeechDeps } from '../translator/useSpeechOutput';
import { pickSystemVoice, systemSynthesis } from './systemVoices';
import {
  VoiceContext,
  type Recording,
  type ChineseVoice,
  type SpeechTiming,
  type VoiceApi,
} from './voiceContext';

function useSystemVoices(): readonly SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<readonly SpeechSynthesisVoice[]>(
    () => systemSynthesis()?.getVoices() ?? [],
  );
  useEffect(() => {
    const synthesis = systemSynthesis();
    if (!synthesis) {
      return undefined;
    }
    const update = (): void => {
      setVoices(synthesis.getVoices());
    };
    synthesis.addEventListener('voiceschanged', update);
    return () => {
      synthesis.removeEventListener('voiceschanged', update);
    };
  }, []);
  return voices;
}

const storedSounds = (): Promise<WordSounds | null> => contentStore().wordSounds();

/** The word sounds pack once it is stored, reloaded when packs change. */
function useWordSounds(load: () => Promise<WordSounds | null>): WordSounds | null {
  const [sounds, setSounds] = useState<WordSounds | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = (): void => {
      load().then(
        (found) => {
          if (live) {
            setSounds(found);
          }
        },
        () => {
          if (live) {
            setSounds(null);
          }
        },
      );
    };
    refresh();
    const unsubscribe = contentStore().subscribe(refresh);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [load]);
  return sounds;
}

/**
 * Speech for the learning pages: a recording from the word sounds pack for a
 * Mandarin word that has one; else the app's own downloaded voice when there
 * is one for the language; else a voice built into the device.
 */
export function VoiceProvider({
  children,
  deps,
  sounds: loadSounds = storedSounds,
  decode = decodeAudio,
}: {
  children: ReactNode;
  deps?: SpeechDeps | undefined;
  /** Where the word sounds come from (tests give their own). */
  sounds?: () => Promise<WordSounds | null>;
  decode?: AudioDecoder;
}): JSX.Element {
  /** The line in progress and what to do when it starts and ends; null after stop(). */
  const pendingRef = useRef<{
    key: number;
    started: boolean;
    onEnd: (() => void) | undefined;
    onStart?: ((timing: SpeechTiming) => void) | undefined;
  } | null>(null);
  const onAudio = useCallback((key: number, samples: Float32Array, sampleRate: number) => {
    const pending = pendingRef.current;
    if (pending?.key === key) {
      pending.onStart?.({ kind: 'audio', samples, sampleRate, startedAt: performance.now() });
    }
  }, []);
  const speech = useSpeechOutput(deps ?? createSpeechDeps(), { onAudio });
  const { voiceFor, speak: speakOwn, playAudio, stop: stopOwn, unlock, reading } = speech;
  const castReady = speech.voices.some(
    (v) => v.voice.id === 'zh-cast' && v.status.state === 'stored',
  );
  const systemVoices = useSystemVoices();
  const sounds = useWordSounds(loadSounds);
  const [systemSpeaking, setSystemSpeaking] = useState(false);
  const keyRef = useRef(1);

  // Our own voice reports progress through `reading`: once the line has
  // started and then is no longer the one reading, it has ended.
  useEffect(() => {
    const pending = pendingRef.current;
    if (!pending) {
      return;
    }
    if (reading?.key === pending.key) {
      pending.started = pending.started || reading.phase === 'playing';
      return;
    }
    if (pending.started) {
      pendingRef.current = null;
      pending.onEnd?.();
    }
  }, [reading]);

  const hasRecording = useCallback(
    (text: string, reading?: string) => sounds?.find(text, reading) != null,
    [sounds],
  );

  const canSpeak = useCallback(
    (language: ChineseVoice | 'en', text?: string, reading?: string) =>
      (language === 'mandarin' &&
        text !== undefined &&
        (hasRecording(text, reading) || !!practiceRecording(text, reading))) ||
      voiceFor(language) !== null ||
      pickSystemVoice(systemVoices, language) !== null,
    [hasRecording, voiceFor, systemVoices],
  );

  const stop = useCallback(() => {
    pendingRef.current = null;
    stopOwn();
    systemSynthesis()?.cancel();
    setSystemSpeaking(false);
  }, [stopOwn]);

  const speak = useCallback(
    (
      text: string,
      language: ChineseVoice | 'en',
      rate = 1,
      onEnd?: () => void,
      onStart?: (timing: SpeechTiming) => void,
      wordReading?: string,
      pitch = 1,
      sid?: number,
      requestedRecording?: Recording,
      onUnavailable?: () => void,
    ) => {
      stop();
      unlock();
      keyRef.current += 1;
      const key = keyRef.current;
      const fallback = (): void => {
        if (voiceFor(language)) {
          pendingRef.current = { key, started: false, onEnd, onStart };
          speakOwn(key, text, language, rate, pitch, sid);
          return;
        }
        const synthesis = systemSynthesis();
        const voice = pickSystemVoice(systemVoices, language);
        if (!synthesis || !voice) {
          pendingRef.current = null;
          onUnavailable?.();
          return;
        }
        const pending = { key, started: true, onEnd };
        pendingRef.current = pending;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.rate = rate;
        utterance.pitch = pitch;
        utterance.onstart = () => {
          if (pendingRef.current === pending) {
            onStart?.({ kind: 'system', rate, startedAt: performance.now() });
          }
        };
        utterance.onend = () => {
          if (pendingRef.current === pending) {
            pendingRef.current = null;
            setSystemSpeaking(false);
            onEnd?.();
          }
        };
        utterance.onerror = () => {
          if (pendingRef.current === pending) {
            pendingRef.current = null;
            setSystemSpeaking(false);
            onUnavailable?.();
          }
        };
        setSystemSpeaking(true);
        synthesis.speak(utterance);
      };
      // A device voice reads characters without knowing the requested tone.
      const recording =
        requestedRecording ??
        (language === 'mandarin' &&
        sid === undefined &&
        pitch === 1 &&
        !sounds?.find(text, wordReading) &&
        (wordReading?.trim() || (!voiceFor(language) && !pickSystemVoice(systemVoices, language)))
          ? practiceRecording(text, wordReading)
          : undefined);
      if (recording) {
        pendingRef.current = { key, started: false, onEnd, onStart };
        playAudio(key, async () => {
          try {
            const sampleRate = 24000;
            const load = async (src: string) => {
              const response = await fetch(src);
              if (!response.ok) throw new Error('Missing scene recording');
              return decode(await response.arrayBuffer(), sampleRate);
            };
            // The slower standalone take is optional. Older caches still have the dialogue.
            if (typeof recording !== 'string' && recording.solo) {
              const solo = await load(recording.solo).catch(() => null);
              if (solo?.length)
                return { samples: timeStretch(solo, sampleRate, Math.min(rate, 0.94)), sampleRate };
              if (pendingRef.current?.key !== key) return null;
            }
            let samples = await load(typeof recording === 'string' ? recording : recording.src);
            const excerpt = typeof recording !== 'string' && 'first' in recording;
            if (excerpt) {
              const span = wordWindow(samples, sampleRate, recording);
              const start = span?.start;
              const end = span?.end;
              if (start === undefined || end === undefined || end <= start)
                throw new Error('No spoken word');
              samples = samples.slice(Math.floor(start * sampleRate), Math.ceil(end * sampleRate));
              // Taper the cut so a mid-wave boundary cannot click.
              const fade = Math.min(Math.floor(samples.length / 2), Math.round(0.005 * sampleRate));
              for (let i = 0; i < fade; i++) {
                samples[i] = ((samples[i] ?? 0) * i) / fade;
                const j = samples.length - i - 1;
                samples[j] = ((samples[j] ?? 0) * i) / fade;
              }
            }
            const speed = !excerpt
              ? rate
              : Math.min(rate, 0.78, Math.max(0.62, samples.length / (sampleRate * 0.4)));
            return { samples: timeStretch(samples, sampleRate, speed), sampleRate };
          } catch {
            // A stopped line must never restart after a late decode failure.
            if (pendingRef.current?.key === key) fallback();
            return null;
          }
        });
        return;
      }
      const clip =
        language === 'mandarin' && !(castReady && sid !== undefined)
          ? (sounds?.find(text, wordReading) ?? null)
          : null;
      if (sounds && clip) {
        pendingRef.current = { key, started: false, onEnd, onStart };
        const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, rate / pitch));
        playAudio(key, async () => {
          const samples = await decode(await sounds.bytes(clip), sounds.sampleRate);
          return {
            samples: timeStretch(samples, sounds.sampleRate, speed),
            sampleRate: Math.round(sounds.sampleRate * pitch),
          };
        });
        return;
      }
      fallback();
    },
    [castReady, stop, unlock, sounds, playAudio, decode, voiceFor, speakOwn, systemVoices],
  );

  const value = useMemo<VoiceApi>(
    () => ({
      canSpeak,
      castReady,
      hasRecording,
      speak,
      stop,
      speaking: systemSpeaking || reading !== null,
    }),
    [castReady, canSpeak, hasRecording, speak, stop, systemSpeaking, reading],
  );
  return <VoiceContext value={value}>{children}</VoiceContext>;
}
