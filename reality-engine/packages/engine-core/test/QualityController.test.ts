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
    const qc = new QualityController({ initialTier: 'high', windowFrames: 10, cooldownWindows: 0 });
    const changes = feed(qc, 40, 10);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ from: 'high', to: 'medium', reason: 'slow' });
  });

  it('upgrades only after several fast windows', () => {
    const qc = new QualityController({
      initialTier: 'low',
      windowFrames: 10,
      upgradeWindows: 3,
      cooldownWindows: 0,
    });
    expect(feed(qc, 5, 20)).toHaveLength(0);
    const changes = feed(qc, 5, 10);
    expect(changes).toEqual([expect.objectContaining({ from: 'low', to: 'medium', reason: 'headroom' })]);
  });

  it('holds steady inside the comfort band', () => {
    const qc = new QualityController({ initialTier: 'medium', windowFrames: 10 });
    expect(feed(qc, 14, 500)).toHaveLength(0);
    expect(qc.tier).toBe('medium');
  });

  it('respects min/max tier and cooldown', () => {
    const qc = new QualityController({
      initialTier: 'medium',
      minTier: 'medium',
      windowFrames: 5,
      cooldownWindows: 0,
    });
    expect(feed(qc, 100, 50)).toHaveLength(0);
    expect(qc.tier).toBe('medium');

    const cooled = new QualityController({ initialTier: 'ultra', windowFrames: 5, cooldownWindows: 2 });
    // First window downgrades, then two cooldown windows are skipped, then next downgrade.
    const changes = feed(cooled, 100, 20);
    expect(changes.map((c) => c.to)).toEqual(['high', 'medium']);
  });

  it('can be disabled and forced', () => {
    const qc = new QualityController({ initialTier: 'high', windowFrames: 5, cooldownWindows: 0 });
    qc.enabled = false;
    expect(feed(qc, 100, 50)).toHaveLength(0);
    qc.setTier('low');
    expect(qc.tier).toBe('low');
  });
});
