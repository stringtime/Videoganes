import { describe, expect, it } from 'vitest';
import { createNoise2D, fbm, smoothstep } from '../src/noise.js';

describe('noise', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = createNoise2D('alpha');
    const b = createNoise2D('alpha');
    const c = createNoise2D('beta');
    const points = [
      [0.3, 0.7],
      [12.25, -4.5],
      [-100.1, 33.9],
    ] as const;
    for (const [x, y] of points) expect(a.sample(x, y)).toBe(b.sample(x, y));
    expect(points.some(([x, y]) => a.sample(x, y) !== c.sample(x, y))).toBe(true);
  });

  it('is zero on lattice points, bounded and continuous', () => {
    const n = createNoise2D(42);
    expect(n.sample(3, -7)).toBe(0);
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 4000; i++) {
      const x = (i * 0.137) % 50;
      const y = (i * 0.291) % 50;
      const v = n.sample(x, y);
      min = Math.min(min, v);
      max = Math.max(max, v);
      expect(Math.abs(n.sample(x + 1e-4, y) - v)).toBeLessThan(1e-3);
    }
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
    expect(max - min).toBeGreaterThan(0.8); // not degenerate
  });

  it('fbm stays normalized', () => {
    const n = createNoise2D('fbm');
    for (let i = 0; i < 500; i++) {
      const v = fbm(n, i * 0.31, i * -0.17, { octaves: 5 });
      expect(Math.abs(v)).toBeLessThanOrEqual(1);
    }
  });

  it('smoothstep clamps and eases', () => {
    expect(smoothstep(0, 10, -1)).toBe(0);
    expect(smoothstep(0, 10, 5)).toBe(0.5);
    expect(smoothstep(0, 10, 11)).toBe(1);
  });
});
