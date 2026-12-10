import { describe, expect, it } from 'vitest';
import { photoUvScale, planarUv, scaleUvs } from '../src/scene/photoMaterials.js';

describe('planarUv', () => {
  it('maps a wall seen from the front with u to the right and v up (Babylon: +X right when looking along +Z)', () => {
    // Wall facing −Z, seen from a camera looking along +Z: +X is to the right.
    expect(planarUv([2, 3, 5], [0, 0, -1])).toEqual([2, 3]);
    // Wall facing +X, seen looking along −X: +Z is to the right.
    const [u, v] = planarUv([1, 2, 4], [1, 0, 0]);
    expect(u).toBeCloseTo(4, 12);
    expect(v).toBeCloseTo(2, 12);
  });

  it('measures meters along a roof slope', () => {
    const n = [0, Math.SQRT1_2, -Math.SQRT1_2] as const; // 45° slope facing −Z
    const a = planarUv([0, 0, 0], n);
    const b = planarUv([0, 1, 1], n); // one step up the slope: √2 m
    expect(b[0] - a[0]).toBeCloseTo(0, 12);
    expect(b[1] - a[1]).toBeCloseTo(Math.SQRT2, 12);
  });

  it('uses x / z on horizontal faces', () => {
    expect(planarUv([3, 7, -2], [0, 1, 0])).toEqual([3, -2]);
  });
});

describe('photo UV scale', () => {
  it('bakes the texture repeat into a copy of the UVs', () => {
    const uvs = new Float32Array([0, 0, 1, 2, 3, 0.5]);
    const scaled = scaleUvs(uvs, 0.5);
    expect(Array.from(scaled)).toEqual([0, 0, 0.5, 1, 1.5, 0.25]);
    expect(uvs[3]).toBe(2); // input unchanged
  });

  it('is 1 for anything that is not a photo material', () => {
    expect(photoUvScale(null)).toBe(1);
    expect(photoUvScale({})).toBe(1);
  });
});
