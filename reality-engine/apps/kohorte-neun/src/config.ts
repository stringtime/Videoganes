import { isQualityTier, type QualityTier } from '@reality/engine-core';
import { isBackendPreference, type BackendPreference } from '@reality/web-runtime';

export interface KohorteConfig {
  backend: BackendPreference;
  quality: QualityTier | 'auto';
  seed: string;
  showStats: boolean;
  /** Exposes test hooks (kill all, teleport) on window.__KOHORTE__.debug. */
  debug: boolean;
}

/**
 * Stored after WebGPU rejected the scene. Its value is the Babylon version that
 * failed: later visits on this device use WebGL 2 until Babylon is updated.
 */
export const WEBGL_FALLBACK_KEY = 'kohorte.webgl2-fallback';

/** True if a stored fallback still applies to the running Babylon version. */
export function fallbackApplies(stored: string | null, babylonVersion: string): boolean {
  return stored !== null && (stored === '1' || stored === babylonVersion);
}

/**
 * URL parameters: ?renderer=auto|webgpu|webgl2 ?quality=auto|low|medium|high|ultra
 * ?seed=<text> ?stats=1 ?debug=1. Unknown values fall back to defaults.
 */
export function readConfig(search: string, fallbackToWebgl2 = false): KohorteConfig {
  const params = new URLSearchParams(search);
  const renderer = params.get('renderer');
  const quality = params.get('quality');
  const seed = params.get('seed');
  return {
    backend: isBackendPreference(renderer) ? renderer : fallbackToWebgl2 ? 'webgl2' : 'auto',
    quality: quality === 'auto' || isQualityTier(quality) ? quality : 'auto',
    seed: seed && seed.length <= 64 ? seed : 'veyra',
    showStats: params.get('stats') === '1',
    debug: params.get('debug') === '1',
  };
}
