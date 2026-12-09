import { isQualityTier, type QualityTier } from '@reality/engine-core';
import { isBackendPreference, type BackendPreference } from '@reality/web-runtime';

export interface ClientConfig {
  backend: BackendPreference;
  quality: QualityTier | 'auto';
  seed: string;
  showStats: boolean;
  /** Time of day at start in hours [0, 24). */
  startHours: number;
  /** Player look (Character DNA seed number), 0 … 999999. */
  look: number;
}

/**
 * Read client configuration from URL query parameters:
 *   ?renderer=auto|webgpu|webgl2  ?quality=auto|low|medium|high|ultra  ?seed=<text>  ?stats=0|1  ?time=0…24  ?look=0…999999
 * Unknown values fall back to defaults (never throw on user-controlled input).
 */
export function readClientConfig(search: string): ClientConfig {
  const params = new URLSearchParams(search);
  const renderer = params.get('renderer');
  const quality = params.get('quality');
  const seed = params.get('seed');
  const time = Number.parseFloat(params.get('time') ?? '');
  const look = Number(params.get('look') ?? '');
  return {
    backend: isBackendPreference(renderer) ? renderer : 'auto',
    quality: quality === 'auto' || isQualityTier(quality) ? quality : 'auto',
    seed: seed && seed.length <= 64 ? seed : 'reality-test-world',
    showStats: params.get('stats') !== '0',
    startHours: Number.isFinite(time) && time >= 0 && time <= 24 ? time % 24 : 10,
    look: params.has('look') && Number.isInteger(look) && look >= 0 && look <= 999_999 ? look : 0,
  };
}
