import { describe, expect, it } from 'vitest';
import { heightToNormal } from '../src/normalMap.js';

function image(w: number, h: number, value: (x: number, y: number) => number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = value(x, y);
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  }
  return data;
}

describe('heightToNormal', () => {
  it('maps a flat image to straight-up normals', () => {
    const n = heightToNormal(image(4, 4, () => 128), 4, 4);
    for (let i = 0; i < 16; i++) {
      expect(n[i * 4]).toBeCloseTo(127.5, -1);
      expect(n[i * 4 + 1]).toBeCloseTo(127.5, -1);
      expect(n[i * 4 + 2]).toBe(255);
    }
  });

  it('tilts away from rising height along x', () => {
    // Height rises to the right (away from the wrap seam at x = 0..1).
    const n = heightToNormal(image(8, 8, (x) => x * 30), 8, 8);
    const o = (4 * 8 + 4) * 4;
    expect(n[o]!).toBeLessThan(120);
    expect(n[o + 2]!).toBeLessThan(255);
  });

  it('is seamless: wraps at the edges', () => {
    const stripes = heightToNormal(image(8, 8, (x) => (x % 2 ? 255 : 0)), 8, 8);
    // x = 0 sees x = 7 as its left neighbour, so it matches x = 2 exactly.
    expect(stripes[0]).toBe(stripes[2 * 4]);
  });

  it('stronger relief bends normals further', () => {
    const soft = heightToNormal(image(8, 8, (x) => x * 20), 8, 8, 1);
    const hard = heightToNormal(image(8, 8, (x) => x * 20), 8, 8, 4);
    const o = (4 * 8 + 4) * 4;
    expect(hard[o]!).toBeLessThan(soft[o]!);
  });
});
