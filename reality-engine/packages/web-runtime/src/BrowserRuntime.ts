import { Scene, type AbstractEngine } from './babylon.js';
import {
  CoreEngine,
  EventBus,
  FrameStats,
  QualityController,
  type CoreEngineOptions,
  type QualityChange,
  type QualityControllerOptions,
  type QualityTier,
} from '@reality/engine-core';
import { pickInitialTier } from './QualityProfiles.js';
import { createRenderEngine, type BackendPreference, type RenderBackendInfo } from './RenderBackend.js';

export interface BrowserRuntimeOptions {
  canvas: HTMLCanvasElement;
  backend?: BackendPreference;
  /** Fixed quality tier, or 'auto' for adaptive quality. Default 'auto'. */
  quality?: QualityTier | 'auto';
  /**
   * Tuning of the adaptive quality controller (e.g. `probeWindows`: how long a
   * stable run lasts before a trial step up – each tier change recompiles
   * pipelines and can hitch, so games may probe less often).
   */
  adaptive?: Partial<Pick<QualityControllerOptions, 'probeWindows' | 'maxProbeBackoff' | 'cooldownWindows'>>;
  core?: CoreEngineOptions;
}

export interface RuntimeEvents extends Record<string, unknown> {
  'quality:changed': { tier: QualityTier; change: QualityChange | null };
  'frame:rendered': { frameMs: number; steps: number };
  'context:lost': undefined;
  'context:restored': undefined;
}

/** Frames longer than this (tab switch, debugger pause) are excluded from statistics. */
const STALL_THRESHOLD_MS = 250;

/**
 * Hosts the renderer-independent CoreEngine inside the browser:
 * creates the GPU backend, the Babylon scene and drives the frame loop
 * (fixed simulation steps → frame systems → render → diagnostics).
 */
export class BrowserRuntime {
  readonly events = new EventBus<RuntimeEvents>();
  readonly frameStats = new FrameStats(120);
  readonly quality: QualityController;
  private running = false;
  private frameCount = 0;
  private applyQuality: ((tier: QualityTier) => void) | null = null;
  /** Automatic change waiting to be applied at the start of the next frame. */
  private pendingChange: QualityChange | null = null;
  private readonly resizeObserver: ResizeObserver;

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly engine: AbstractEngine,
    readonly backend: RenderBackendInfo,
    readonly scene: Scene,
    readonly core: CoreEngine,
    qualityOption: QualityTier | 'auto',
    adaptive: BrowserRuntimeOptions['adaptive'] = {},
  ) {
    const isMobile =
      globalThis.matchMedia?.('(pointer: coarse)').matches === true ||
      /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    const initialTier =
      qualityOption === 'auto'
        ? pickInitialTier({ backend: backend.kind, isMobile, hardwareConcurrency: navigator.hardwareConcurrency })
        : qualityOption;
    // Medium is held down to 40 FPS average: ~45–50 FPS there plays better than
    // dropping to low (field test, Intel Gen-11 in the forest).
    this.quality = new QualityController({ initialTier, targetFps: 60, holdTier: 'medium', holdFps: 40, ...adaptive });
    this.quality.enabled = qualityOption === 'auto';

    this.resizeObserver = new ResizeObserver(() => engine.resize());
    this.resizeObserver.observe(canvas);

    engine.onContextLostObservable.add(() => this.events.emit('context:lost', undefined));
    engine.onContextRestoredObservable.add(() => this.events.emit('context:restored', undefined));
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  static async create(options: BrowserRuntimeOptions): Promise<BrowserRuntime> {
    const { engine, backend } = await createRenderEngine(options.canvas, options.backend ?? 'auto');
    const scene = new Scene(engine);
    const core = new CoreEngine(options.core);
    return new BrowserRuntime(options.canvas, engine, backend, scene, core, options.quality ?? 'auto', options.adaptive);
  }

  get isRunning(): boolean {
    return this.running;
  }

  get renderedFrames(): number {
    return this.frameCount;
  }

  /**
   * Register how quality tiers are applied to the scene (usually RenderQuality.apply).
   * Applies the current tier immediately.
   */
  setQualityApplier(apply: (tier: QualityTier) => void): void {
    this.applyQuality = apply;
    apply(this.quality.tier);
    this.events.emit('quality:changed', { tier: this.quality.tier, change: null });
  }

  /** Force a tier and disable adaptation, or pass 'auto' to re-enable it. */
  setQuality(tier: QualityTier | 'auto'): void {
    if (tier === 'auto') {
      this.quality.enabled = true;
      return;
    }
    this.quality.enabled = false;
    this.pendingChange = null;
    this.quality.setTier(tier);
    this.applyQuality?.(tier);
    this.events.emit('quality:changed', { tier, change: null });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.engine.runRenderLoop(this.frame);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.engine.stopRenderLoop(this.frame);
  }

  dispose(): void {
    this.stop();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.resizeObserver.disconnect();
    this.events.clear();
    this.scene.dispose();
    this.engine.dispose();
  }

  private readonly frame = (): void => {
    // An automatic tier change decided last frame is applied before rendering:
    // it may resize the canvas, which clears it. Applied after render, the
    // browser would present the cleared (black) canvas for one frame.
    if (this.pendingChange) {
      const change = this.pendingChange;
      this.pendingChange = null;
      this.applyQuality?.(change.to);
      this.events.emit('quality:changed', { tier: change.to, change });
    }
    const frameMs = this.engine.getDeltaTime();
    const steps = this.core.advance(frameMs / 1000);
    this.scene.render();
    this.frameCount++;

    if (frameMs > 0 && frameMs < STALL_THRESHOLD_MS) {
      this.frameStats.push(frameMs);
      const change = this.quality.sample(frameMs);
      if (change) {
        console.info(`[reality] quality ${change.from} → ${change.to} (${change.reason}, p90 ${change.p90Ms.toFixed(1)} ms)`);
        this.pendingChange = change;
      }
    }
    this.events.emit('frame:rendered', { frameMs, steps });
  };

  private readonly onVisibilityChange = (): void => {
    // Returning from a hidden tab must not replay the time spent away.
    if (!document.hidden) this.core.clock.reset();
  };
}
