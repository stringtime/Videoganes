import { describe, expect, it } from 'vitest';
import { FrameStats } from '../src/index.js';

describe('FrameStats', () => {
  it('computes average, percentile and fps over a rolling window', () => {
    const stats = new FrameStats(4);
    for (const ms of [10, 10, 10, 10, 20, 20]) stats.push(ms);
    // window now holds [20, 20, 10, 10]
    expect(stats.sampleCount).toBe(4);
    expect(stats.averageMs()).toBe(15);
    expect(stats.percentileMs(50)).toBe(10);
    expect(stats.percentileMs(100)).toBe(20);
    expect(stats.fps()).toBeCloseTo(1000 / 15);
  });

  it('ignores invalid samples and handles empty state', () => {
    const stats = new FrameStats();
    stats.push(Number.NaN);
    stats.push(-5);
    expect(stats.sampleCount).toBe(0);
    expect(stats.averageMs()).toBe(0);
    expect(stats.fps()).toBe(0);
  });
});
