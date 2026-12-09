import { describe, expect, it } from 'vitest';
import { angleDelta } from '@reality/engine-core';
import { arcAlphaToYaw, arcOffset, clampBetaAboveGround, groundRayDistance, nextCameraRadius, yawToArcAlpha } from '../src/cameraMath.js';

describe('camera math', () => {
  it('camera at -Z (alpha = -PI/2) looks toward +Z (yaw 0)', () => {
    expect(arcAlphaToYaw(-Math.PI / 2)).toBeCloseTo(0);
  });

  it('camera at -X (alpha = PI) looks toward +X (yaw PI/2)', () => {
    expect(arcAlphaToYaw(Math.PI)).toBeCloseTo(Math.PI / 2);
  });

  it('round-trips', () => {
    for (let yaw = -3; yaw <= 3; yaw += 0.37) {
      expect(angleDelta(arcAlphaToYaw(yawToArcAlpha(yaw)), yaw)).toBeCloseTo(0);
    }
  });
});

describe('clampBetaAboveGround', () => {
  const target = { x: 0, y: 1.4, z: 0 };
  const alpha = -Math.PI / 2; // camera behind the player at -Z

  it('keeps the user pitch on flat ground', () => {
    expect(clampBetaAboveGround(target, alpha, 1.4, 9, () => 0, 0.6, 0.25)).toBe(1.4);
  });

  it('raises the camera over a hill behind the player', () => {
    const hill = (_x: number, z: number) => (z < -3 ? 4 : 0);
    const beta = clampBetaAboveGround(target, alpha, 1.4, 9, hill, 0.6, 0.25);
    expect(beta).toBeLessThan(1.4);
    const o = arcOffset(alpha, beta, 9);
    expect(target.y + o.y).toBeGreaterThanOrEqual(hill(o.x, o.z) + 0.6 - 1e-6);
  });

  it('never goes below the minimum pitch', () => {
    expect(clampBetaAboveGround(target, alpha, 1.4, 9, () => 50, 0.6, 0.25)).toBe(0.25);
  });
});

describe('nextCameraRadius', () => {
  it('snaps in front of an obstacle at once', () => {
    expect(nextCameraRadius(9, 9, 4, 1 / 60)).toBeCloseTo(3.7, 12);
    expect(nextCameraRadius(9, 9, 0.2, 1 / 60)).toBe(0.6); // never closer than minRadius
  });

  it('eases back out without overshooting once the view is clear', () => {
    let r = 3.7;
    let previous = r;
    for (let frame = 0; frame < 240; frame++) {
      r = nextCameraRadius(r, 9, null, 1 / 60);
      expect(r).toBeGreaterThanOrEqual(previous);
      expect(r).toBeLessThanOrEqual(9);
      previous = r;
    }
    expect(r).toBeCloseTo(9, 2);
  });

  it('keeps the preferred radius when an obstacle lies beyond it', () => {
    expect(nextCameraRadius(9, 9, 20, 1 / 60)).toBe(9);
    expect(nextCameraRadius(9, 9, null, 1 / 60)).toBe(9);
  });
});

describe('groundRayDistance', () => {
  const target = { x: 0, y: 1.4, z: 0 };

  it('finds where a ray pointing down and back reaches the clearance above flat ground', () => {
    const dir = { x: 0.8, y: -0.6, z: 0 };
    // 1.4 − 0.6 t = 0.3  →  t = 1.8333…
    expect(groundRayDistance(target, dir, 9, () => 0, 0.3)).toBeCloseTo(1.1 / 0.6, 9);
  });

  it('returns null when the ray stays clear and 0 when it starts below the clearance', () => {
    expect(groundRayDistance(target, { x: 1, y: 0, z: 0 }, 9, () => 0, 0.3)).toBeNull();
    expect(groundRayDistance(target, { x: 1, y: 0, z: 0 }, 9, () => 1.3, 0.3)).toBe(0);
  });

  it('catches a hill behind the player', () => {
    const hill = (x: number): number => (x > 4 ? 3 : 0);
    const d = groundRayDistance(target, { x: 1, y: 0, z: 0 }, 9, hill, 0.3);
    expect(d).not.toBeNull();
    expect(d!).toBeGreaterThan(3.7);
    expect(d!).toBeLessThanOrEqual(4.25);
  });
});
