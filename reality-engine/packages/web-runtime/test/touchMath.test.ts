import { describe, expect, it } from 'vitest';
import { stickVector } from '../src/touchMath.js';

describe('stickVector', () => {
  it('pushing up means forward (+y), right means +x', () => {
    const up = stickVector(0, -56, 56);
    expect(up.y).toBeCloseTo(1);
    expect(up.x).toBeCloseTo(0);
    expect(stickVector(56, 0, 56).x).toBeCloseTo(1);
  });

  it('ignores the dead zone and rescales outside it', () => {
    expect(stickVector(3, 3, 56)).toEqual({ x: 0, y: 0, magnitude: 0 });
    const half = stickVector(0, -0.56 * 56, 56, 0.12);
    expect(half.magnitude).toBeCloseTo(0.5);
  });

  it('clamps to unit length beyond the radius', () => {
    const v = stickVector(200, -200, 56);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    expect(v.x).toBeCloseTo(Math.SQRT1_2);
  });

  it('handles invalid radius', () => {
    expect(stickVector(10, 10, 0).magnitude).toBe(0);
  });
});
