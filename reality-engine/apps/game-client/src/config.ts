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
  /** Game server (http(s) URL) for multiplayer, or null for single player. */
  server: string | null;
  /** Name of a separate world on the server (players with the same name meet), or null for the common world. */
  room: string | null;
}

/**
 * The game server's http(s) endpoint from ?server=: "auto" means the page's
 * own origin (the server serves the client), ws(s):// and http(s):// URLs
 * are taken as they are. Anything else: single player.
 */
export function serverEndpoint(value: string | null, pageOrigin: string): string | null {
  if (!value) return null;
  if (value === 'auto') return pageOrigin;
  try {
    const url = new URL(value);
    const protocol = { 'ws:': 'http:', 'wss:': 'https:', 'http:': 'http:', 'https:': 'https:' }[url.protocol];
    if (!protocol || url.username || url.password) return null;
    return `${protocol}//${url.host}${url.pathname.replace(/\/$/, '')}`;
  } catch {
    return null;
  }
}

/**
 * Read client configuration from URL query parameters:
 *   ?renderer=auto|webgpu|webgl2  ?quality=auto|low|medium|high|ultra  ?seed=<text>  ?stats=0|1  ?time=0…24  ?look=0…999999
 *   ?server=auto|<ws(s) or http(s) URL>  (multiplayer; seed and time then come from the server)
 *   ?room=<a-z 0-9 - _, up to 32>  (a separate world on that server)
 * Unknown values fall back to defaults (never throw on user-controlled input).
 */
export function readClientConfig(search: string, pageOrigin = 'http://localhost'): ClientConfig {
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
    server: serverEndpoint(params.get('server'), pageOrigin),
    room: /^[a-z0-9_-]{1,32}$/.test(params.get('room') ?? '') ? params.get('room') : null,
  };
}
