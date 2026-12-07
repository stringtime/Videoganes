import { QUALITY_TIERS } from '@reality/engine-core';
import { BrowserRuntime, PerformanceOverlay } from '@reality/web-runtime';
import { readConfig } from './config.js';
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

async function boot(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Canvas #render-canvas not found');
  const config = readConfig(window.location.search);

  const runtime = await BrowserRuntime.create({ canvas, backend: config.backend, quality: config.quality });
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
