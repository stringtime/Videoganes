/**
 * Adaptive quality controller.
 *
 * Pure decision logic (no renderer access): it observes frame times and
 * decides when to step the quality tier down or up. The renderer applies the
 * tier. Hysteresis and a cooldown prevent oscillation.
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
  minTier?: QualityTier;
  maxTier?: QualityTier;
}

export interface QualityChange {
  from: QualityTier;
  to: QualityTier;
  reason: 'slow' | 'headroom';
  p90Ms: number;
}

export class QualityController {
  private tierIndex: number;
  private readonly budgetMs: number;
  private readonly windowFrames: number;
  private readonly downgradeFactor: number;
  private readonly upgradeFactor: number;
  private readonly upgradeWindows: number;
  private readonly cooldownWindows: number;
  private readonly minIndex: number;
  private readonly maxIndex: number;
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
    this.minIndex = QUALITY_TIERS.indexOf(options.minTier ?? 'low');
    this.maxIndex = QUALITY_TIERS.indexOf(options.maxTier ?? 'ultra');
    if (this.minIndex > this.maxIndex) throw new RangeError('minTier must not exceed maxTier');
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
    this.cooldown = this.cooldownWindows;
  }

  /** Feed one frame time. Returns a change if the tier should switch now. */
  sample(frameMs: number): QualityChange | null {
    if (!this.enabled || !Number.isFinite(frameMs) || frameMs < 0) return null;
    this.window.push(frameMs);
    if (this.window.length < this.windowFrames) return null;

    const sorted = this.window.sort((a, b) => a - b);
    const p90Ms = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.9) - 1)]!;
    this.window = [];

    if (this.cooldown > 0) {
      this.cooldown--;
      return null;
    }

    const from = this.tier;
    if (p90Ms > this.budgetMs * this.downgradeFactor && this.tierIndex > this.minIndex) {
      this.tierIndex--;
      this.fastWindows = 0;
      this.cooldown = this.cooldownWindows;
      return { from, to: this.tier, reason: 'slow', p90Ms };
    }

    if (p90Ms < this.budgetMs * this.upgradeFactor) {
      this.fastWindows++;
      if (this.fastWindows >= this.upgradeWindows && this.tierIndex < this.maxIndex) {
        this.tierIndex++;
        this.fastWindows = 0;
        this.cooldown = this.cooldownWindows;
        return { from, to: this.tier, reason: 'headroom', p90Ms };
      }
    } else {
      this.fastWindows = 0;
    }
    return null;
  }
}
