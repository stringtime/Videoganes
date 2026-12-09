import { describe, expect, it } from 'vitest';
import type { GroundCoverInstance } from '@reality/world-engine';
import { flowerClumpGeometry, grassClumpGeometry, groundCoverBuffers, visibleCount } from '../src/scene/groundCoverGeometry.js';

describe('ground cover geometry', () => {
  for (const [name, build] of [
    ['grass', grassClumpGeometry],
    ['flowers', flowerClumpGeometry],
  ] as const) {
    it(`${name} clump has consistent buffers and stays small`, () => {
      const g = build();
      const vertices = g.positions.length / 3;
      expect(g.normals.length).toBe(g.positions.length);
      expect(g.colors.length).toBe(vertices * 4);
      expect(g.indices.length % 3).toBe(0);
      expect(Math.max(...g.indices)).toBe(vertices - 1);
      expect(g.indices.length / 3).toBeLessThanOrEqual(30); // cheap enough for thousands of clumps
      for (let i = 0; i < vertices; i++) {
        const [x, y, z] = [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!];
        expect(Math.hypot(x, z)).toBeLessThan(0.45);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThan(0.65);
        // Lighting normals point mostly up, like the ground.
        expect(g.normals[i * 3 + 1]!).toBeGreaterThan(0.9);
      }
      expect(build()).toEqual(g); // deterministic
    });
  }
});

describe('groundCoverBuffers', () => {
  it('sorts by rank, places and tints instances', () => {
    const base = { kind: 'grass' as const, y: 1, yaw: 0, scale: 1, dry: 0 };
    const list: GroundCoverInstance[] = [
      { ...base, x: 1, z: 1, rank: 0.9 },
      { ...base, x: 2, z: 2, rank: 0.1, dry: 1 },
      { ...base, x: 3, z: 3, rank: 0.5, yaw: Math.PI / 2, scale: 2 },
    ];
    const { matrices, colors } = groundCoverBuffers(list);
    expect(matrices).toHaveLength(48);
    expect([...matrices.slice(12, 15)]).toEqual([2, 1, 2]); // lowest rank first
    expect([...matrices.slice(28, 31)]).toEqual([3, 1, 3]);
    expect([...matrices.slice(44, 47)]).toEqual([1, 1, 1]);
    expect(matrices[16 + 5]).toBe(2); // scale on Y
    // Dry clump: more red than blue.
    expect(colors[0]!).toBeGreaterThan(colors[2]! * 2);
    expect(colors[3]).toBe(1);
  });
});

describe('visibleCount', () => {
  it('scales with density and fades out toward the edge of the range', () => {
    expect(visibleCount(100, 1, 0, 30)).toBe(100);
    expect(visibleCount(100, 0.5, 0, 30)).toBe(50);
    expect(visibleCount(100, 1, 18, 30)).toBe(100); // fade starts at 60 %
    const mid = visibleCount(100, 1, 24, 30);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(100);
    expect(visibleCount(100, 1, 29, 30)).toBeLessThan(mid);
    expect(visibleCount(100, 1, 30, 30)).toBe(0);
    expect(visibleCount(0, 1, 0, 30)).toBe(0);
    expect(visibleCount(100, 1, 0, 0)).toBe(0);
  });
});
