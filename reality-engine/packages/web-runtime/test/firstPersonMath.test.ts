import { describe, expect, it } from 'vitest';
import { MAX_PITCH, applyLookDelta, clampPitch, lookDirection, wrapAngle } from '../src/firstPersonMath.js';

describe('firstPersonMath', () => {
  it('looks along +Z at yaw 0 and along +X at yaw PI/2', () => {
    const f = lookDirection(0, 0);
    expect(f.z).toBeCloseTo(1);
    expect(f.x).toBeCloseTo(0);
    const r = lookDirection(Math.PI / 2, 0);
    expect(r.x).toBeCloseTo(1);
    expect(r.z).toBeCloseTo(0);
  });

  it('returns a unit vector with positive y when looking up', () => {
    const d = lookDirection(0.7, 0.4);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1);
    expect(d.y).toBeGreaterThan(0);
  });

  it('turns right on positive dx and looks up on negative dy', () => {
    const next = applyLookDelta(0, 0, 100, -100, 0.002);
    expect(next.yaw).toBeCloseTo(0.2);
    expect(next.pitch).toBeCloseTo(0.2);
  });

  it('clamps pitch and wraps yaw', () => {
    expect(clampPitch(5)).toBe(MAX_PITCH);
    expect(clampPitch(-5)).toBe(-MAX_PITCH);
    expect(applyLookDelta(0, 0, 0, -1e6, 1).pitch).toBe(MAX_PITCH);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(Math.abs(applyLookDelta(3, 0, 1000, 0, 0.01).yaw)).toBeLessThanOrEqual(Math.PI);
  });
});
