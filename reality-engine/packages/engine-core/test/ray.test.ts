import { describe, expect, it } from 'vitest';
import { rayAabbDistance, vec3 } from '../src/index.js';

const min = vec3(2, 0, -1);
const max = vec3(4, 2, 1);

describe('rayAabbDistance', () => {
  it('returns the entry distance of a hit', () => {
    expect(rayAabbDistance(vec3(0, 1, 0), vec3(1, 0, 0), min, max, 10)).toBeCloseTo(2, 12);
    const d = Math.SQRT1_2;
    expect(rayAabbDistance(vec3(0, -1, 0), vec3(d, d, 0), min, max, 10)).toBeCloseTo(2 * Math.SQRT2, 12);
  });

  it('misses beside, behind and beyond maxDistance', () => {
    expect(rayAabbDistance(vec3(0, 3, 0), vec3(1, 0, 0), min, max, 10)).toBeNull();
    expect(rayAabbDistance(vec3(0, 1, 0), vec3(-1, 0, 0), min, max, 10)).toBeNull();
    expect(rayAabbDistance(vec3(0, 1, 0), vec3(1, 0, 0), min, max, 1.5)).toBeNull();
  });

  it('is 0 from inside the box and handles axis-parallel rays on the boundary', () => {
    expect(rayAabbDistance(vec3(3, 1, 0), vec3(0, 0, 1), min, max, 10)).toBe(0);
    expect(rayAabbDistance(vec3(0, 2, 0), vec3(1, 0, 0), min, max, 10)).toBeCloseTo(2, 12);
  });
});
