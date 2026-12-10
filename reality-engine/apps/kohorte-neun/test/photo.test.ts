import { describe, expect, it } from 'vitest';
import { scaleUvs } from '../src/game/photo.js';

describe('scaleUvs', () => {
  it('scales u and v separately into a new array', () => {
    const uvs = new Float32Array([0, 0, 1, 1, 0.5, 0.25]);
    expect(Array.from(scaleUvs(uvs, 2, 6))).toEqual([0, 0, 2, 6, 1, 1.5]);
    expect(uvs[2]).toBe(1);
  });

  it('uses one factor for both axes by default', () => {
    expect(Array.from(scaleUvs([1, 2], 3))).toEqual([3, 6]);
  });
});
