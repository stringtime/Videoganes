import { describe, expect, it } from 'vitest';
import { angleDelta } from '@reality/engine-core';
import { arcAlphaToYaw, yawToArcAlpha } from '../src/cameraMath.js';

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
