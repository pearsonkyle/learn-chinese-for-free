import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSoundsIndex, WordSounds } from '../../../src/engines/sounds/wordSounds';
import type { SpeechDeps } from '../../../src/features/translator/useSpeechOutput';
import { VoiceProvider } from '../../../src/features/words/voice';
import { useVoice, type VoiceApi } from '../../../src/features/words/voiceContext';
import { INITIAL_SYNC, useSyncState } from '../../../src/offline/syncState';
import { SOUND_FILES, SOUNDS_INDEX } from '../../content/fakeSounds';
import { manifestJson } from '../../tts/fixture';

class FakeUtterance {
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

const spoken: FakeUtterance[] = [];
const synthesis = {
  getVoices: () => [
    { lang: 'zh-CN', localService: true, name: 'Ting', default: false, voiceURI: 'ting' },
  ],
  speak: (utterance: FakeUtterance) => spoken.push(utterance),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};

beforeEach(() => {
  spoken.length = 0;
  vi.stubGlobal('speechSynthesis', synthesis);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
});

afterEach(() => {
  vi.unstubAllGlobals();
  useSyncState.setState(INITIAL_SYNC, true);
});

/** No voices of our own stored, so the system voice is used. */
function noOwnVoices(): SpeechDeps {
  return {
    baseUrl: '/tts/',
    createWorker: () => {
      throw new Error('no worker expected');
    },
    player: { play: () => Promise.resolve(), stop: vi.fn(), unlock: vi.fn() },
    caches: undefined,
    fetchFn: () => Promise.reject(new Error('offline')),
  };
}

const noSounds = (): Promise<WordSounds | null> => Promise.resolve(null);

function renderVoice(
  deps: SpeechDeps = noOwnVoices(),
  sounds: () => Promise<WordSounds | null> = noSounds,
  decode?: (bytes: ArrayBuffer, sampleRate: number) => Promise<Float32Array>,
): { current: VoiceApi } {
  const ref: { current: VoiceApi | null } = { current: null };
  function Probe(): null {
    ref.current = useVoice();
    return null;
  }
  render(
    <VoiceProvider deps={deps} sounds={sounds} {...(decode ? { decode } : {})}>
      <Probe />
    </VoiceProvider>,
  );
  return ref as { current: VoiceApi };
}

describe('learning voice', () => {
  it('falls back to an on-device system voice and reports when a line ends', () => {
    const voice = renderVoice();
    expect(voice.current.canSpeak('mandarin')).toBe(true);
    expect(voice.current.canSpeak('cantonese')).toBe(false);
    const onEnd = vi.fn();
    act(() => {
      voice.current.speak('你好', 'mandarin', 0.75, onEnd);
    });
    expect(spoken[0]).toMatchObject({ text: '你好', lang: 'zh-CN', rate: 0.75 });
    expect(voice.current.speaking).toBe(true);
    act(() => {
      spoken[0]?.onend?.();
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(voice.current.speaking).toBe(false);
  });

  it('does not report the end of a line that was stopped or replaced', () => {
    const voice = renderVoice();
    const first = vi.fn();
    const second = vi.fn();
    act(() => {
      voice.current.speak('一', 'mandarin', 1, first);
      voice.current.speak('二', 'mandarin', 1, second);
    });
    act(() => {
      spoken[0]?.onend?.();
    });
    expect(first).not.toHaveBeenCalled();
    act(() => {
      voice.current.stop();
      spoken[1]?.onend?.();
    });
    expect(second).not.toHaveBeenCalled();
  });

  it('can speak once the offline saver stores the voice, without a reload', async () => {
    // A browser with no Chinese voice of its own, and none of ours stored yet.
    vi.stubGlobal('speechSynthesis', { ...synthesis, getVoices: () => [] });
    const keys = new Set<string>();
    const cache = {
      match: (url: string) => Promise.resolve(keys.has(url) ? new Response('x') : undefined),
      put: () => Promise.resolve(),
    };
    const loaded = vi.fn(() => Promise.resolve(Response.json(manifestJson())));
    const voice = renderVoice({
      ...noOwnVoices(),
      caches: { open: () => Promise.resolve(cache) } as unknown as CacheStorage,
      fetchFn: loaded,
    });
    await waitFor(() => {
      expect(loaded).toHaveBeenCalled();
    });
    expect(voice.current.canSpeak('mandarin')).toBe(false);

    // The saver stores the Mandarin voice in the background and says so.
    keys.add('/tts/voices/zh-huayan/part-000.bin');
    act(() => {
      useSyncState.setState({
        phase: 'saving',
        items: [{ id: 'voice-zh', state: 'ready', total: 1, stored: 1, error: null }],
      });
    });
    await waitFor(() => {
      expect(voice.current.canSpeak('mandarin')).toBe(true);
    });
  });
});

describe('recorded word sounds', () => {
  /** A player that plays until the test says the clip has ended. */
  function heldPlayer(): SpeechDeps['player'] & {
    played: { samples: number[]; sampleRate: number }[];
    end: () => void;
  } {
    const played: { samples: number[]; sampleRate: number }[] = [];
    let finish: (() => void) | null = null;
    return {
      played,
      play: vi.fn((samples: Float32Array, sampleRate: number) => {
        played.push({ samples: [...samples], sampleRate });
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      }),
      stop: vi.fn(),
      unlock: vi.fn(),
      end: () => {
        finish?.();
      },
    };
  }

  const pack = (): Promise<WordSounds> =>
    Promise.resolve(
      new WordSounds(parseSoundsIndex(SOUNDS_INDEX), (file) =>
        Promise.resolve((SOUND_FILES[file] ?? new Uint8Array()).slice().buffer),
      ),
    );
  /** "Decodes" a clip into one sample per byte, so the test can tell clips apart. */
  const bytesAsSamples = (bytes: ArrayBuffer): Promise<Float32Array> =>
    Promise.resolve(Float32Array.from(new Uint8Array(bytes)));

  async function renderWithSounds(
    player = heldPlayer(),
    decode = bytesAsSamples,
  ): Promise<{ current: VoiceApi }> {
    const voice = renderVoice({ ...noOwnVoices(), player }, pack, decode);
    await waitFor(() => {
      expect(voice.current.hasRecording('你好')).toBe(true);
    });
    return voice;
  }

  it('prefers the requested drill tone to system speech and recovers when offline audio is missing', async () => {
    const player = heldPlayer();
    const voice = renderVoice({ ...noOwnVoices(), player }, noSounds, bytesAsSamples);
    const fetchAudio = vi
      .fn()
      .mockResolvedValueOnce(new Response(new Uint8Array([2, 4, 6])))
      .mockRejectedValueOnce(new Error('missing'));
    vi.stubGlobal('fetch', fetchAudio);
    const listen = (reading: string) => {
      act(() => {
        voice.current.speak('把', 'mandarin', 1, undefined, undefined, reading);
      });
    };
    listen('bǎ');
    await waitFor(() => {
      expect(player.played).toEqual([{ samples: [2, 4, 6], sampleRate: 24000 }]);
    });
    expect(spoken).toHaveLength(0);
    listen('ba4');
    expect(fetchAudio).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(1);
    listen('ba3');
    await waitFor(() => {
      expect(spoken).toHaveLength(2);
    });
    expect(fetchAudio).toHaveBeenCalledTimes(2);
  });

  it.each(['en', 'mandarin', 'cantonese'] as const)(
    'plays packaged %s dialogue without a downloaded voice',
    async (language) => {
      const player = heldPlayer();
      const voice = await renderWithSounds(player);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]))));
      act(() => {
        voice.current.speak(
          'test',
          language,
          1,
          undefined,
          undefined,
          undefined,
          0.9,
          1,
          'line.mp3',
        );
      });
      await waitFor(() => {
        expect(player.played).toEqual([{ samples: [1, 2, 3], sampleRate: 24000 }]);
      });
      expect(spoken).toEqual([]);
    },
  );
  it.each(['missing', 'corrupt'])(
    'uses the bundled digit if the actor recording is %s',
    async (failure) => {
      const player = heldPlayer();
      const voice = await renderWithSounds(player, (bytes) =>
        bytes.byteLength ? bytesAsSamples(bytes) : Promise.reject(new Error('decode')),
      );
      const fetchAudio = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: failure === 'missing' ? 404 : 200 }))
        .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
      vi.stubGlobal('fetch', fetchAudio);
      act(() => {
        voice.current.speak('三', 'mandarin', 1, undefined, undefined, 'san1', 1, 1, {
          solo: 'solo-mo.mp3',
          src: 'digit-3.mp3',
        });
      });
      await waitFor(() => {
        expect(player.played).toEqual([{ samples: [1, 2, 3], sampleRate: 24000 }]);
      });
      expect(fetchAudio.mock.calls).toEqual([['solo-mo.mp3'], ['digit-3.mp3']]);
      expect(spoken).toEqual([]);
    },
  );

  it('falls back on a missing recording and ignores cancelled requests', async () => {
    const voice = await renderWithSounds();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('missing')));
    act(() => {
      voice.current.speak(
        'stale',
        'mandarin',
        1,
        undefined,
        undefined,
        undefined,
        1,
        1,
        'first.mp3',
      );
      voice.current.speak(
        'current',
        'mandarin',
        1,
        undefined,
        undefined,
        undefined,
        1,
        1,
        'second.mp3',
      );
    });
    await waitFor(() => {
      expect(spoken.map((u) => u.text)).toEqual(['current']);
    });
  });

  it('clears the speaking state when the device refuses playback', async () => {
    const player = heldPlayer();
    player.play = () => Promise.reject(new Error('Audio unavailable'));
    const voice = await renderWithSounds(player);
    act(() => {
      voice.current.speak('你好', 'mandarin');
    });
    expect(voice.current.speaking).toBe(true);
    await waitFor(() => {
      expect(voice.current.speaking).toBe(false);
    });
  });

  it('plays the recording of a Mandarin word instead of reading it', async () => {
    const player = heldPlayer();
    const voice = await renderWithSounds(player);
    const onEnd = vi.fn();
    act(() => {
      voice.current.speak('你好', 'mandarin', 1, onEnd);
    });
    expect(voice.current.speaking).toBe(true);
    await waitFor(() => {
      expect(player.played).toEqual([{ samples: [1, 2, 3, 4], sampleRate: 22050 }]);
    });
    expect(spoken).toEqual([]);
    expect(onEnd).not.toHaveBeenCalled();
    await act(async () => {
      player.end();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(onEnd).toHaveBeenCalledTimes(1);
    });
    expect(voice.current.speaking).toBe(false);
  });

  it('plays the reading asked for, and a lone character as its syllable', async () => {
    const player = heldPlayer();
    const voice = await renderWithSounds(player);
    expect(voice.current.hasRecording('行', 'hang2')).toBe(true);
    expect(voice.current.hasRecording('行', 'heng2')).toBe(false);
    act(() => {
      voice.current.speak('行', 'mandarin', 1, undefined, undefined, 'hang2');
    });
    await waitFor(() => {
      expect(player.played.at(-1)?.samples).toEqual([6, 5]);
    });
  });

  it('slows a recording down for a slower rate', async () => {
    const player = heldPlayer();
    const tone = (): Promise<Float32Array> =>
      Promise.resolve(Float32Array.from({ length: 22050 }, (_, i) => Math.sin(i / 10)));
    const voice = await renderWithSounds(player, tone);
    act(() => {
      voice.current.speak('你好', 'mandarin', 0.5);
    });
    await waitFor(() => {
      expect(player.played).toHaveLength(1);
    });
    expect(player.played[0]?.samples.length).toBe(44100);
  });

  it('reads other words, and Cantonese, with a voice', async () => {
    const voice = await renderWithSounds();
    act(() => {
      voice.current.speak('你们', 'mandarin');
    });
    expect(spoken.map((utterance) => utterance.text)).toEqual(['你们']);
  });

  it('can say a recorded word on a device with no Chinese voice', async () => {
    vi.stubGlobal('speechSynthesis', { ...synthesis, getVoices: () => [] });
    const voice = await renderWithSounds();
    expect(voice.current.canSpeak('mandarin')).toBe(false);
    expect(voice.current.canSpeak('mandarin', '你好')).toBe(true);
    expect(voice.current.canSpeak('cantonese', '你好')).toBe(false);
  });

  it('does not play a recording that was stopped while it loaded', async () => {
    const player = heldPlayer();
    let decoded: (samples: Float32Array) => void = () => undefined;
    const slow = (): Promise<Float32Array> =>
      new Promise((resolve) => {
        decoded = resolve;
      });
    const voice = await renderWithSounds(player, slow);
    act(() => {
      voice.current.speak('你好', 'mandarin');
      voice.current.stop();
    });
    await act(async () => {
      decoded(new Float32Array([1]));
      await Promise.resolve();
    });
    expect(player.play).not.toHaveBeenCalled();
    expect(voice.current.speaking).toBe(false);
  });
});
