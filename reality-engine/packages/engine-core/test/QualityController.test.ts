import { describe, expect, it } from 'vitest';
import { QualityController, type QualityChange } from '../src/index.js';

function feed(qc: QualityController, frameMs: number, frames: number): QualityChange[] {
  const changes: QualityChange[] = [];
  for (let i = 0; i < frames; i++) {
    const c = qc.sample(frameMs);
    if (c) changes.push(c);
  }
  return changes;
}

describe('QualityController', () => {
  it('downgrades when frames are consistently slow', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'high', windowFrames: 10, cooldownWindows: 0 });
    const changes = feed(qc, 40, 10);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ from: 'high', to: 'medium', reason: 'slow' });
  });

  it('upgrades only after several fast windows', () => {
    const qc = new QualityController({
      warmupWindows: 0,
      initialTier: 'low',
      windowFrames: 10,
      upgradeWindows: 3,
      cooldownWindows: 0,
    });
    expect(feed(qc, 5, 20)).toHaveLength(0);
    const changes = feed(qc, 5, 10);
    expect(changes).toEqual([expect.objectContaining({ from: 'low', to: 'medium', reason: 'headroom' })]);
  });

  it('holds steady inside the comfort band (probing disabled)', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'medium', windowFrames: 10, probeWindows: 0 });
    expect(feed(qc, 14, 500)).toHaveLength(0);
    expect(qc.tier).toBe('medium');
  });

  it('respects min/max tier and cooldown', () => {
    const qc = new QualityController({
      warmupWindows: 0,
      initialTier: 'medium',
      minTier: 'medium',
      windowFrames: 5,
      cooldownWindows: 0,
    });
    expect(feed(qc, 100, 50)).toHaveLength(0);
    expect(qc.tier).toBe('medium');

    const cooled = new QualityController({ warmupWindows: 0, initialTier: 'ultra', windowFrames: 5, cooldownWindows: 2 });
    // First window downgrades, then two cooldown windows are skipped, then next downgrade.
    const changes = feed(cooled, 100, 20);
    expect(changes.map((c) => c.to)).toEqual(['high', 'medium']);
  });

  it('can be disabled and forced', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'high', windowFrames: 5, cooldownWindows: 0 });
    qc.enabled = false;
    expect(feed(qc, 100, 50)).toHaveLength(0);
    qc.setTier('low');
    expect(qc.tier).toBe('low');
  });

  it('probes the next tier after a long vsync-capped stable run', () => {
    // 60 Hz display: frames never go below 16.7 ms, so "headroom" never triggers.
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'low', windowFrames: 10, cooldownWindows: 0, probeWindows: 5 });
    expect(feed(qc, 16.7, 40)).toHaveLength(0);
    expect(qc.windowsUntilProbe).toBe(1);
    expect(feed(qc, 16.7, 10)).toEqual([expect.objectContaining({ from: 'low', to: 'medium', reason: 'probe' })]);
  });

  it('steps back from a failed probe and waits twice as long before trying that tier again', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'low', windowFrames: 10, cooldownWindows: 0, probeWindows: 5 });
    feed(qc, 16.7, 50); // probe: low → medium
    expect(qc.tier).toBe('medium');
    expect(feed(qc, 30, 10)).toEqual([expect.objectContaining({ from: 'medium', to: 'low', reason: 'slow' })]);
    expect(qc.windowsUntilProbe).toBe(10);
    expect(feed(qc, 16.7, 90)).toHaveLength(0);
    expect(feed(qc, 16.7, 10)).toEqual([expect.objectContaining({ to: 'medium', reason: 'probe' })]);
    // Fails again: backoff doubles once more, capped by maxProbeBackoff.
    feed(qc, 30, 10);
    expect(qc.windowsUntilProbe).toBe(20);
  });

  it('a stable probed tier stays, unstable windows reset the stable count', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'low', windowFrames: 10, cooldownWindows: 0, probeWindows: 5 });
    feed(qc, 16.7, 40);
    feed(qc, 19, 10); // between probe factor (18.4) and downgrade factor (20): not stable, not slow
    expect(qc.windowsUntilProbe).toBe(5);
    feed(qc, 16.7, 50);
    expect(qc.tier).toBe('medium');
    expect(feed(qc, 16.7, 30)).toHaveLength(0);
    expect(qc.tier).toBe('medium');
  });

  it('never probes beyond maxTier', () => {
    const qc = new QualityController({ warmupWindows: 0, initialTier: 'high', maxTier: 'high', windowFrames: 10, probeWindows: 2 });
    expect(feed(qc, 16.7, 200)).toHaveLength(0);
    expect(qc.windowsUntilProbe).toBe(Infinity);
  });

  it('ignores the warm-up windows after start (shader compilation)', () => {
    const qc = new QualityController({ initialTier: 'high', windowFrames: 10, cooldownWindows: 0 });
    expect(feed(qc, 50, 30)).toHaveLength(0);
    expect(qc.tier).toBe('high');
    expect(feed(qc, 50, 10)).toEqual([expect.objectContaining({ from: 'high', to: 'medium', reason: 'slow' })]);
  });

  describe('hold tier', () => {
    /** vsync pattern of a GPU slightly over budget: 7 frames at 16.7 ms, 3 at 33.3 ms (≈ 46 FPS, p90 33.3 ms). */
    const feedVsync = (qc: QualityController, windows: number): QualityChange[] => {
      const changes: QualityChange[] = [];
      for (let w = 0; w < windows; w++) {
        for (const ms of [16.7, 16.7, 33.3, 16.7, 16.7, 33.3, 16.7, 16.7, 33.3, 16.7]) {
          const c = qc.sample(ms);
          if (c) changes.push(c);
        }
      }
      return changes;
    };
    const options = { warmupWindows: 0, windowFrames: 10, cooldownWindows: 0, holdTier: 'medium' } as const;

    it('keeps the hold tier at ~46 FPS although p90 is over budget', () => {
      const qc = new QualityController({ ...options, initialTier: 'medium' });
      expect(feedVsync(qc, 20)).toHaveLength(0);
      expect(qc.tier).toBe('medium');
    });

    it('still steps down from the hold tier below holdFps', () => {
      const qc = new QualityController({ ...options, initialTier: 'medium' });
      expect(feed(qc, 30, 10)).toEqual([expect.objectContaining({ from: 'medium', to: 'low', reason: 'slow', meanMs: 30 })]);
    });

    it('tiers above the hold tier keep the strict target', () => {
      const qc = new QualityController({ ...options, initialTier: 'high' });
      expect(feedVsync(qc, 1)).toEqual([expect.objectContaining({ from: 'high', to: 'medium', reason: 'slow' })]);
      expect(feedVsync(qc, 20)).toHaveLength(0);
      expect(qc.tier).toBe('medium');
    });

    it('does not probe upward while the hold tier runs below 60 FPS', () => {
      const qc = new QualityController({ ...options, initialTier: 'medium', probeWindows: 3 });
      expect(feedVsync(qc, 30)).toHaveLength(0);
      expect(qc.tier).toBe('medium');
    });
  });
});
