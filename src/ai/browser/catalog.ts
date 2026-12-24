/**
 * Models that can run inside the browser, chosen from the benchmark in
 * docs/ai.md. Each file is pinned to a Hugging Face revision and its SHA-256,
 * so what the learner downloads is exactly what was tested.
 */

export const MAX_BROWSER_CONTEXT = 32768;
export const DEFAULT_HISTORY_TARGET = 24 * 1024;

export type ModelFileRole = 'model' | 'mmproj';

export interface ModelFile {
  role: ModelFileRole;
  path: string;
  /** Size in bytes. */
  size: number;
  sha256: string;
}

export type ModelMedia = 'image' | 'audio';

export interface BrowserModel {
  id: string;
  name: string;
  /** Hugging Face repository, e.g. pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf. */
  repo: string;
  revision: string;
  /** Optional mirror with checksums and redistribution terms. */
  releaseTag?: string;
  /** Keep a previously downloaded version available without advertising it to new learners. */
  legacy?: boolean;
  files: ModelFile[];
  /** Rough memory needed while it runs, in MB (weights plus an 8k context). */
  memoryMb: number;
  /** Earlier history rolls over near this prompt size. Current turns can use the hard context. */
  historyTarget?: number;
  licence: { name: string; url: string };
  /** What else it understands besides text. */
  media: ModelMedia[];
  /** Short reason to pick it, for the list in Settings → AI. */
  strength: 'pilot' | 'desktop';
  /** Whether a template switch turns step-by-step thinking on and off. */
  thinkingSwitch: boolean;
}

const LFM = {
  name: 'LFM Open License v1.0',
  url: 'https://huggingface.co/pearsonkyle/lfm3-omni-2b-translator-iq4-xs-gguf/blob/main/LICENSE',
};

export const BROWSER_MODELS: readonly BrowserModel[] = [
  {
    id: 'mo-lfm3-omni-iq4-xs-v1',
    name: 'LFM3 Omni · IQ4_XS',
    releaseTag: 'mo-lfm-iq4xs-v1',
    repo: 'pearsonkyle/lfm3-omni-2b-translator-iq4-xs-gguf',
    revision: '8686526f3ef31dd1e9667ed6fbb8e5a0bb16919b',
    files: [
      {
        role: 'model',
        path: 'LFM3-Omni-2B-IQ4_XS.gguf',
        size: 1003802816,
        sha256: '832b275b8a5429b956da1692019871edc87addb08424a0b16e9c3c075e466498',
      },
      {
        role: 'mmproj',
        path: 'mmproj-LFM3-Omni-2B-IQ4_XS.gguf',
        size: 255818272,
        sha256: '03b0a5aa1903c2e33b3743363fb4f9df0a18a013d2386f98230e8fbba8681829',
      },
    ],
    memoryMb: 2100,
    historyTarget: 16 * 1024,
    licence: LFM,
    media: ['image', 'audio'],
    strength: 'pilot',
    thinkingSwitch: true,
  },
  {
    id: 'mo-gemma4-e2b-iq4-xs-v2',
    name: 'Gemma 4 E2B · Mo Preview v2',
    releaseTag: 'mo-gemma-iq4xs-v2',
    repo: 'pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf',
    revision: '8b30e587c3a92cf931df04f4eb389668f2daa552',
    files: [
      {
        role: 'model',
        path: 'Gemma-4-E2B-it-IQ4_XS.gguf',
        size: 2642292352,
        sha256: '8b216f3e6667ce9e05ef10f81fd2c551c2ce70c092c711461de52024f1ef1f28',
      },
      {
        role: 'mmproj',
        path: 'mmproj-Gemma-4-E2B-it-IQ4_XS-A5.gguf',
        size: 356814688,
        sha256: '4f600a6e367306c56d535860e03618931a5cea458d12ba4fb3357259d0ea9788',
      },
    ],
    memoryMb: 4500,
    licence: {
      name: 'Apache 2.0',
      url: 'https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf/blob/main/LICENSE',
    },
    media: ['image', 'audio'],
    strength: 'desktop',
    thinkingSwitch: true,
  },
  {
    id: 'mo-gemma4-e2b-iq4-xs-v1',
    name: 'Gemma 4 E2B · IQ4_XS v1',
    legacy: true,
    releaseTag: 'mo-gemma-iq4xs-v1',
    repo: 'pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf',
    revision: '0d669e0ad9493a3d92ac761c4ba7fa8ea14fe7b5',
    files: [
      {
        role: 'model',
        path: 'Gemma-4-E2B-it-IQ4_XS.gguf',
        size: 2624106176,
        sha256: '24b8afc69e20ef4a98ca4291c8756e56689fa0082473772a9ef599d3b8414958',
      },
      {
        role: 'mmproj',
        path: 'mmproj-Gemma-4-E2B-it-IQ4_XS-A5.gguf',
        size: 356814688,
        sha256: '4f600a6e367306c56d535860e03618931a5cea458d12ba4fb3357259d0ea9788',
      },
    ],
    memoryMb: 4500,
    licence: {
      name: 'Apache 2.0',
      url: 'https://huggingface.co/pearsonkyle/gemma4-e2b-translator-iq4-xs-gguf/blob/main/LICENSE',
    },
    media: ['image', 'audio'],
    strength: 'desktop',
    thinkingSwitch: true,
  },
];

export function browserModel(id: string): BrowserModel | null {
  return BROWSER_MODELS.find((model) => model.id === id) ?? null;
}

/** Where a file is downloaded from: the pinned revision on Hugging Face. */
export function fileUrl(model: BrowserModel, file: ModelFile): string {
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.path}`;
}

export function downloadSize(model: BrowserModel): number {
  return model.files.reduce((total, file) => total + file.size, 0);
}

export function modelSource(model: BrowserModel): { url: string; mmprojUrl?: string } {
  const main = model.files.find((file) => file.role === 'model');
  const mmproj = model.files.find((file) => file.role === 'mmproj');
  if (!main) {
    throw new Error(`${model.id} has no model file`);
  }
  return {
    url: fileUrl(model, main),
    ...(mmproj ? { mmprojUrl: fileUrl(model, mmproj) } : {}),
  };
}

export type FitProblem = 'memory' | 'storage' | null;

/**
 * Whether the device can hold and run a model. `deviceMemory` is in GB and is
 * rounded down by the browser (and missing in Safari and Firefox), so it only
 * refuses when it is clearly too small.
 */
export function fitProblem(
  model: BrowserModel,
  device: { deviceMemoryGb: number | null; freeBytes: number | null },
): FitProblem {
  if (device.deviceMemoryGb !== null && device.deviceMemoryGb * 1024 < model.memoryMb * 1.5) {
    return 'memory';
  }
  if (device.freeBytes !== null && device.freeBytes < downloadSize(model) * 1.2) {
    return 'storage';
  }
  return null;
}
