export type WebGpuStatus = 'checking' | 'available' | 'fallback' | 'unavailable';

interface GpuNavigator {
  gpu?: {
    requestAdapter: () => Promise<{ info?: { isFallbackAdapter?: boolean } } | null>;
  };
}

/** The API can exist even when the browser cannot provide an adapter. */
export async function webGpuStatus(
  navigator: GpuNavigator,
): Promise<Exclude<WebGpuStatus, 'checking'>> {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return 'unavailable';
    return adapter.info?.isFallbackAdapter ? 'fallback' : 'available';
  } catch {
    return 'unavailable';
  }
}
