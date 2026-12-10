import { describe, expect, it } from 'vitest';
import { boulderCollider } from '@reality/test-world';
import { boulderMatrices, rockGeometry } from '../src/scene/boulders.js';

describe('rockGeometry', () => {
  const g = rockGeometry();
  const vertices = g.positions.length / 3;

  it('is a closed unit rock: base at 0, top at 1, x/z within ±0.5; deterministic', () => {
    expect(g.indices.length).toBe(80 * 3);
    expect(g.colors.length).toBe(vertices * 4);
    const ys = [];
    for (let i = 0; i < vertices; i++) {
      expect(Math.abs(g.positions[i * 3]!)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(g.positions[i * 3 + 2]!)).toBeLessThanOrEqual(0.5 + 1e-9);
      ys.push(g.positions[i * 3 + 1]!);
    }
    expect(Math.min(...ys)).toBeCloseTo(0, 9);
    expect(Math.max(...ys)).toBeCloseTo(1, 9);
    expect(rockGeometry()).toEqual(g);
  });

  it('faces point outward and wind like the terrain (cross product against the normal)', () => {
    for (let t = 0; t < g.indices.length / 3; t++) {
      const p = [0, 1, 2].map((k) => {
        const i = g.indices[t * 3 + k]!;
        return [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!];
      }) as [number[], number[], number[]];
      const i0 = g.indices[t * 3]!;
      const n = [g.normals[i0 * 3]!, g.normals[i0 * 3 + 1]!, g.normals[i0 * 3 + 2]!];
      const centre = [0, 1, 2].map((k) => (p[0][k]! + p[1][k]! + p[2][k]!) / 3 - (k === 1 ? 0.5 : 0));
      expect(n[0]! * centre[0]! + n[1]! * centre[1]! + n[2]! * centre[2]!).toBeGreaterThan(0);
      const u = [0, 1, 2].map((k) => p[1][k]! - p[0][k]!);
      const v = [0, 1, 2].map((k) => p[2][k]! - p[0][k]!);
      const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      expect(cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]!).toBeLessThan(0);
    }
  });
});

describe('boulder transforms', () => {
  const b = { x: 10, y: 2, z: -5, yaw: Math.PI / 2, sizeX: 2, sizeY: 1, sizeZ: 1 };

  it('matrix scales per axis, rotates about Y and translates', () => {
    const m = boulderMatrices([b]);
    expect([...m.slice(12, 15)]).toEqual([10, 2, -5]);
    expect(m[5]).toBe(1);
    // Local X (length 2) maps to world ±Z after a quarter turn.
    expect(Math.hypot(m[0]!, m[1]!, m[2]!)).toBeCloseTo(2, 6);
    expect(Math.abs(m[2]!)).toBeCloseTo(2, 6);
  });

  it('collider follows the rotation and stays inside the rock box', () => {
    const c = boulderCollider(b);
    expect(c.maxZ - c.minZ).toBeCloseTo(2 * 0.85, 6); // long side now along Z
    expect(c.maxX - c.minX).toBeCloseTo(1 * 0.85, 6);
    expect(c.minY).toBe(2);
    expect(c.maxY).toBeCloseTo(2.95, 6);
  });
});
