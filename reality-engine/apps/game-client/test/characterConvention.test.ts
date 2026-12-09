import { describe, expect, it } from 'vitest';
import { Matrix, Quaternion } from '@reality/web-runtime/babylon';
import { eulerMatrix } from '@reality/character-engine';

describe('rig rotation convention', () => {
  it('matches Babylon: Quaternion.RotationYawPitchRoll(y, x, z) gives the same matrix as eulerMatrix(x, y, z)', () => {
    for (const [x, y, z] of [
      [0.4, 0, 0],
      [0, 0.7, 0],
      [0, 0, -0.9],
      [0.3, -1.2, 0.8],
      [-1.4, 2.1, -0.5],
    ] as const) {
      const ours = eulerMatrix(x, y, z);
      const babylon = new Matrix();
      Matrix.FromQuaternionToRef(Quaternion.RotationYawPitchRoll(y, x, z), babylon);
      const m = babylon.m;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) expect(ours[r * 3 + c]).toBeCloseTo(m[r * 4 + c]!, 6);
      }
    }
  });
});
