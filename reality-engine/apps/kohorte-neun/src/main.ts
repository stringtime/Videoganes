import { QUALITY_TIERS } from '@reality/engine-core';
import { BrowserRuntime, PerformanceOverlay, watchGpuErrors } from '@reality/web-runtime';
import { Engine } from '@reality/web-runtime/babylon';
import { WEBGL_FALLBACK_KEY, fallbackApplies, readConfig } from './config.js';
import { KohorteGame, type GameSnapshot } from './game/Game.js';

/** State exposed for automated browser tests and debugging. */
export interface KohorteDebugApi {
  ready: boolean;
  error: string | null;
  snapshot(): (GameSnapshot & { backend: string; tier: string | null; frames: number; fps: number; activeMeshes: number }) | null;
  debug: ReturnType<KohorteGame['debugApi']>;
}

declare global {
  interface Window {
    __KOHORTE__?: KohorteDebugApi;
  }
}

const api: KohorteDebugApi = { ready: false, error: null, snapshot: () => null, debug: null };
window.__KOHORTE__ = api;

function showFatal(error: unknown): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  api.error = message;
  console.error('[kohorte] fatal', error);
  document.getElementById('loading')?.setAttribute('hidden', '');
  const text = document.getElementById('fatal-message');
  if (text) text.textContent = message;
  document.getElementById('fatal')?.removeAttribute('hidden');
}

function readFallbackFlag(): boolean {
  for (const storage of storages()) {
    try {
      if (fallbackApplies(storage.getItem(WEBGL_FALLBACK_KEY), Engine.Version)) return true;
    } catch {
      // storage blocked (sandboxed frame): no fallback memory there
    }
  }
  return false;
}

/**
 * Remembers on this device (and at least for this tab) that WebGPU failed.
 * True if the flag was stored, so a reload will pick WebGL 2 (never reload in a loop).
 */
function writeFallbackFlag(): boolean {
  let stored = false;
  for (const storage of storages()) {
    try {
      storage.setItem(WEBGL_FALLBACK_KEY, Engine.Version);
      stored ||= storage.getItem(WEBGL_FALLBACK_KEY) === Engine.Version;
    } catch {
      // try the next storage
    }
  }
  return stored;
}

function storages(): Storage[] {
  const list: Storage[] = [];
  for (const get of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      list.push(get());
    } catch {
      // access itself can throw in sandboxed frames
    }
  }
  return list;
}

/** Replaces the frozen picture with a notice while the page reloads on WebGL 2. */
function showBackendSwitch(): void {
  const loading = document.getElementById('loading');
  const text = loading?.querySelector('div:not(.spinner)');
  if (text) text.textContent = 'WebGPU macht auf diesem Gerät Probleme – Kohorte Neun startet mit WebGL 2 neu…';
  loading?.removeAttribute('hidden');
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Canvas #render-canvas not found');
  const fellBack = readFallbackFlag();
  const config = readConfig(window.location.search, fellBack);

  // Trial steps up only after ~2 minutes of smooth play (not every 30 s): each tier
  // change rebuilds shadow maps and pipelines, which hitches mid-fight.
  const runtime = await BrowserRuntime.create({ canvas, backend: config.backend, quality: config.quality, adaptive: { probeWindows: 80, maxProbeBackoff: 16 } });
  if (fellBack && config.backend === 'webgl2') console.warn('[kohorte] WebGPU rejected the scene earlier on this device; using WebGL 2 (?renderer=webgpu forces WebGPU)');
  // A WebGPU validation error drops whole frames (black screen) where WebGL 2
  // would still draw. During start-up, fall back to WebGL 2 and remember that on
  // this device (until Babylon changes), unless WebGPU was requested explicitly.
  if (runtime.backend.kind === 'webgpu' && config.backend === 'auto') {
    const startedAt = performance.now();
    const stop = watchGpuErrors(runtime.engine, (error) => {
      if (performance.now() - startedAt > 20_000) return stop();
      console.error(`[kohorte] WebGPU error, reloading with WebGL 2: ${error.message.split('\n')[0]}`);
      stop();
      if (!writeFallbackFlag()) return;
      showBackendSwitch();
      window.location.reload();
    });
  }
  const game = new KohorteGame(runtime, { seed: config.seed, debug: config.debug });
  if (config.quality !== 'auto') runtime.setQuality(config.quality);

  const overlay = new PerformanceOverlay(document.body);
  overlay.visible = config.showStats;
  runtime.events.on('frame:rendered', () => {
    if (!overlay.visible) return;
    const s = game.snapshot();
    overlay.update(performance.now(), {
      Backend: runtime.backend.kind.toUpperCase(),
      Qualität: `${runtime.quality.tier}${runtime.quality.enabled ? ' (auto)' : ''}`,
      FPS: runtime.frameStats.fps().toFixed(0),
      'Frame ⌀ / p95': `${runtime.frameStats.averageMs().toFixed(1)} / ${runtime.frameStats.percentileMs(95).toFixed(1)} ms`,
      'Aktive Meshes': String(runtime.scene.getActiveMeshes().length),
      Partikel: String(s.particles),
      Geschosse: String(s.bolts),
      Gegner: String(s.enemiesAlive),
    });
  });

  window.addEventListener('keydown', (event) => {
    if (event.code === 'F3') {
      event.preventDefault();
      overlay.visible = !overlay.visible;
    } else if (event.code === 'F4' && !event.repeat) {
      event.preventDefault();
      const index = QUALITY_TIERS.indexOf(runtime.quality.tier);
      runtime.setQuality(QUALITY_TIERS[(index + 1) % QUALITY_TIERS.length]!);
    }
  });

  api.debug = game.debugApi();
  api.snapshot = () => ({
    ...game.snapshot(),
    backend: runtime.backend.kind,
    tier: runtime.quality.tier,
    frames: runtime.renderedFrames,
    fps: runtime.frameStats.fps(),
    activeMeshes: runtime.scene.getActiveMeshes().length,
  });

  console.info(`[kohorte] backend=${runtime.backend.kind} (${runtime.backend.reason}) tier=${runtime.quality.tier} seed="${config.seed}"`);

  await runtime.scene.whenReadyAsync();
  runtime.start();
  // Behind the loading screen: compile every shader / pipeline of mission 1.
  await game.prewarm();
  game.showMenu();
  runtime.events.once('frame:rendered', () => {
    document.getElementById('loading')?.setAttribute('hidden', '');
    api.ready = true;
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      overlay.dispose();
      game.dispose();
      runtime.dispose();
    });
  }
}

window.addEventListener('error', (event) => {
  if (!api.ready) showFatal(event.error ?? event.message);
});
boot().catch(showFatal);
