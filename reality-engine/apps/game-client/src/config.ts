import { isQualityTier, type QualityTier } from '@reality/engine-core';
import { isBackendPreference, type BackendPreference } from '@reality/web-runtime';

export interface ClientConfig {
  backend: BackendPreference;
  quality: QualityTier | 'auto';
  seed: string;
  showStats: boolean;
}

/**
 * Read client configuration from URL query parameters:
 *   ?renderer=auto|webgpu|webgl2  ?quality=auto|low|medium|high|ultra  ?seed=<text>  ?stats=0|1
 * Unknown values fall back to defaults (never throw on user-controlled input).
 */
export function readClientConfig(search: string): ClientConfig {
  const params = new URLSearchParams(search);
  const renderer = params.get('renderer');
  const quality = params.get('quality');
  const seed = params.get('seed');
  return {
    backend: isBackendPreference(renderer) ? renderer : 'auto',
    quality: quality === 'auto' || isQualityTier(quality) ? quality : 'auto',
    seed: seed && seed.length <= 64 ? seed : 'reality-test-world',
    showStats: params.get('stats') !== '0',
  };
}
