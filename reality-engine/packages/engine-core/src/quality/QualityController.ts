/**
 * Adaptive quality controller.
 *
 * Pure decision logic (no renderer access): it observes frame times and
 * decides when to step the quality tier down or up. The renderer applies the
 * tier. Hysteresis and a cooldown prevent oscillation.
 *
 * Frame times in the browser are capped by vsync: on a 60 Hz display they never
 * drop below ~16.7 ms, so "clearly faster than the budget" (headroom) is never
 * observed there. Therefore the controller also *probes*: after a long stable
 * run at the refresh cap it tries the next tier; if that tier turns out slow it
 * steps back, and the wait before probing that tier again doubles (backoff).
 */

export const QUALITY_TIERS = ['low', 'medium', 'high', 'ultra'] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];

export function isQualityTier(value: unknown): value is QualityTier {
  return typeof value === 'string' && (QUALITY_TIERS as readonly string[]).includes(value);
}

export interface QualityControllerOptions {
  initialTier: QualityTier;
  /** Target frame rate. Default 60. */
  targetFps?: number;
  /** Frames evaluated per decision window. Default 90. */
  windowFrames?: number;
  /** Downgrade if p90 frame time exceeds budget * this factor. Default 1.2. */
  downgradeFactor?: number;
  /** Upgrade if p90 frame time is below budget * this factor... Default 0.6. */
  upgradeFactor?: number;
  /** ...for this many consecutive windows. Default 3. */
  upgradeWindows?: number;
  /** Windows to wait after any change before deciding again. Default 2. */
  cooldownWindows?: number;
  /**
   * Windows ignored right after start: shader compilation and asset uploads
   * make the first seconds slow on any tier. Default 3 (≈ 4.5 s at 60 FPS).
   */
  warmupWindows?: number;
  /**
   * Probe the next tier after this many consecutive stable windows
   * (p90 ≤ budget · probeFactor). Default 20 (≈ 30 s at 60 FPS). 0 disables probing.
   */
  probeWindows?: number;
  /** A window counts as stable if p90 ≤ budget · this factor. Default 1.1. */
  probeFactor?: number;
  /** Upper bound of the per-tier backoff multiplier. Default 8. */
  maxProbeBackoff?: number;
  minTier?: QualityTier;
  maxTier?: QualityTier;
  /**
   * Tier that is kept under mild overload: there the controller only steps
   * down when the *average* frame rate drops below `holdFps`. With vsync a
   * GPU slightly over budget alternates 16.7 / 33.3 ms frames (p90 ≈ 33 ms)
   * although ~45–50 FPS still play well. Tiers above keep the strict target.
   * Default: none (strict everywhere).
   */
  holdTier?: QualityTier;
  /** Minimum average FPS at `holdTier`. Default 40. */
  holdFps?: number;
}

export interface QualityChange {
  from: QualityTier;
  to: QualityTier;
  /** slow: over budget · headroom: clearly under budget · probe: trial step up after a stable run. */
  reason: 'slow' | 'headroom' | 'probe';
  p90Ms: number;
  /** Average frame time of the deciding window. */
  meanMs: number;
}

export class QualityController {
  private tierIndex: number;
  private readonly budgetMs: number;
  private readonly windowFrames: number;
  private readonly downgradeFactor: number;
  private readonly upgradeFactor: number;
  private readonly upgradeWindows: number;
  private readonly cooldownWindows: number;
  private readonly probeWindows: number;
  private readonly probeFactor: number;
  private readonly maxProbeBackoff: number;
  /** Backoff multiplier per tier index for probing *into* that tier. */
  private readonly probeBackoff: number[] = QUALITY_TIERS.map(() => 1);
  private stableWindows = 0;
  private readonly minIndex: number;
  private readonly maxIndex: number;
  private readonly holdIndex: number;
  private readonly holdMs: number;
  private window: number[] = [];
  private fastWindows = 0;
  private cooldown = 0;
  enabled = true;

  constructor(options: QualityControllerOptions) {
    const targetFps = options.targetFps ?? 60;
    if (!(targetFps > 0)) throw new RangeError('targetFps must be > 0');
    this.budgetMs = 1000 / targetFps;
    this.windowFrames = options.windowFrames ?? 90;
    this.downgradeFactor = options.downgradeFactor ?? 1.2;
    this.upgradeFactor = options.upgradeFactor ?? 0.6;
    this.upgradeWindows = options.upgradeWindows ?? 3;
    this.cooldownWindows = options.cooldownWindows ?? 2;
    this.cooldown = options.warmupWindows ?? 3;
    this.probeWindows = options.probeWindows ?? 20;
    this.probeFactor = options.probeFactor ?? 1.1;
    this.maxProbeBackoff = options.maxProbeBackoff ?? 8;
    this.minIndex = QUALITY_TIERS.indexOf(options.minTier ?? 'low');
    this.maxIndex = QUALITY_TIERS.indexOf(options.maxTier ?? 'ultra');
    if (this.minIndex > this.maxIndex) throw new RangeError('minTier must not exceed maxTier');
    this.holdIndex = options.holdTier ? QUALITY_TIERS.indexOf(options.holdTier) : -1;
    const holdFps = options.holdFps ?? 40;
    if (!(holdFps > 0)) throw new RangeError('holdFps must be > 0');
    this.holdMs = 1000 / holdFps;
    const initial = QUALITY_TIERS.indexOf(options.initialTier);
    this.tierIndex = Math.min(Math.max(initial, this.minIndex), this.maxIndex);
  }

  get tier(): QualityTier {
    return QUALITY_TIERS[this.tierIndex]!;
  }

  /** Force a tier (e.g. user setting). Resets the evaluation state. */
  setTier(tier: QualityTier): void {
    this.tierIndex = Math.min(Math.max(QUALITY_TIERS.indexOf(tier), this.minIndex), this.maxIndex);
    this.window = [];
    this.fastWindows = 0;
    this.stableWindows = 0;
    this.cooldown = this.cooldownWindows;
  }

  /** Stable windows currently required before probing the next tier (Infinity at the top). */
  get windowsUntilProbe(): number {
    if (this.probeWindows <= 0 || this.tierIndex >= this.maxIndex) return Infinity;
    return Math.max(0, this.probeWindows * this.probeBackoff[this.tierIndex + 1]! - this.stableWindows);
  }

  /** Feed one frame time. Returns a change if the tier should switch now. */
  sample(frameMs: number): QualityChange | null {
    if (!this.enabled || !Number.isFinite(frameMs) || frameMs < 0) return null;
    this.window.push(frameMs);
    if (this.window.length < this.windowFrames) return null;

    const sorted = this.window.sort((a, b) => a - b);
    const p90Ms = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1)]!;
    const meanMs = sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length;
    this.window = [];

    if (this.cooldown > 0) {
      this.cooldown--;
      return null;
    }

    const from = this.tier;
    const slow =
      this.tierIndex === this.holdIndex ? meanMs > this.holdMs : p90Ms > this.budgetMs * this.downgradeFactor;
    if (slow && this.tierIndex > this.minIndex) {
      // Probing this tier again later has to wait longer.
      this.probeBackoff[this.tierIndex] = Math.min(this.maxProbeBackoff, this.probeBackoff[this.tierIndex]! * 2);
      this.tierIndex--;
      this.fastWindows = 0;
      this.stableWindows = 0;
      this.cooldown = this.cooldownWindows;
      return { from, to: this.tier, reason: 'slow', p90Ms, meanMs };
    }

    this.stableWindows = p90Ms <= this.budgetMs * this.probeFactor ? this.stableWindows + 1 : 0;

    if (p90Ms < this.budgetMs * this.upgradeFactor) {
      this.fastWindows++;
      if (this.fastWindows >= this.upgradeWindows && this.tierIndex < this.maxIndex) {
        this.tierIndex++;
        this.fastWindows = 0;
        this.stableWindows = 0;
        this.cooldown = this.cooldownWindows;
        return { from, to: this.tier, reason: 'headroom', p90Ms, meanMs };
      }
    } else {
      this.fastWindows = 0;
    }

    if (this.windowsUntilProbe === 0) {
      this.tierIndex++;
      this.fastWindows = 0;
      this.stableWindows = 0;
      this.cooldown = this.cooldownWindows;
      return { from, to: this.tier, reason: 'probe', p90Ms, meanMs };
    }
    return null;
  }
}
