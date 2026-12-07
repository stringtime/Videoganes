import { describe, expect, it } from 'vitest';
import { LASERS } from '../src/game/audio.js';

describe('laser sounds', () => {
  it('every weapon sweeps downward and stays audible', () => {
    for (const [kind, p] of Object.entries(LASERS)) {
      expect(p.to, kind).toBeLessThan(p.from);
      expect(p.to, kind).toBeGreaterThan(20);
      expect(p.duration, kind).toBeGreaterThan(0.03);
      expect(p.layers, kind).toBeGreaterThanOrEqual(1);
    }
  });

  it('enemy fire sounds darker than friendly fire, the sniper longest', () => {
    expect(LASERS.trooper.cutoff).toBeLessThan(LASERS.player.cutoff);
    expect(LASERS.brute.from).toBeLessThan(LASERS.player.from);
    const longest = Object.values(LASERS).reduce((a, b) => (b.duration > a.duration ? b : a));
    expect(longest).toBe(LASERS.nadel);
  });
});
