import { describe, expect, it } from 'vitest';
import { HeightField, generateTerrain } from '@reality/terrain-engine';
import { planGroundCover } from '../src/groundCover.js';

const flat = HeightField.fromFunction(200, 100, () => 0);
const key = (g: { x: number; z: number }): string => `${g.x.toFixed(6)}:${g.z.toFixed(6)}`;

describe('planGroundCover', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const rect = { minX: -10, minZ: -10, maxX: 10, maxZ: 10 };
    const a = planGroundCover(flat, rect, { seed: 'g' });
    expect(a.length).toBeGreaterThan(200);
    expect(planGroundCover(flat, rect, { seed: 'g' })).toEqual(a);
    expect(planGroundCover(flat, rect, { seed: 'other' }).map(key)).not.toEqual(a.map(key));
  });

  it('any tiling yields exactly the same clumps (streaming-safe)', () => {
    const whole = planGroundCover(flat, { minX: -16, minZ: -8, maxX: 16, maxZ: 8 }, { seed: 'tiles' });
    const parts = [
      { minX: -16, minZ: -8, maxX: 0, maxZ: 8 },
      { minX: 0, minZ: -8, maxX: 7.3, maxZ: 0 },
      { minX: 0, minZ: 0, maxX: 7.3, maxZ: 8 },
      { minX: 7.3, minZ: -8, maxX: 16, maxZ: 8 },
    ].flatMap((rect) => planGroundCover(flat, rect, { seed: 'tiles' }));
    const sort = (list: typeof whole): typeof whole => [...list].sort((p, q) => p.x - q.x || p.z - q.z);
    expect(sort(parts)).toEqual(sort(whole));
    for (const p of whole) {
      expect(p.x).toBeGreaterThanOrEqual(-16);
      expect(p.x).toBeLessThan(16);
      expect(p.z).toBeGreaterThanOrEqual(-8);
      expect(p.z).toBeLessThan(8);
    }
  });

  it('keeps at most one clump per cell and sets sane attributes', () => {
    const cellSize = 0.55;
    const list = planGroundCover(flat, { minX: -20, minZ: -20, maxX: 20, maxZ: 20 }, { seed: 'cells', cellSize });
    const cells = new Set(list.map((p) => `${Math.floor(p.x / cellSize)}:${Math.floor(p.z / cellSize)}`));
    expect(cells.size).toBe(list.length);
    for (const p of list) {
      expect(p.y).toBe(0);
      expect(p.rank).toBeGreaterThanOrEqual(0);
      expect(p.rank).toBeLessThan(1);
      expect(p.scale).toBeGreaterThan(0.4);
      expect(p.scale).toBeLessThan(1.4);
      expect(p.dry).toBeGreaterThanOrEqual(0);
      expect(p.dry).toBeLessThanOrEqual(1);
    }
    // Ranks are uniform: about half the clumps fall below 0.5.
    const below = list.filter((p) => p.rank < 0.5).length / list.length;
    expect(below).toBeGreaterThan(0.45);
    expect(below).toBeLessThan(0.55);
    expect(list.some((p) => p.kind === 'flowers')).toBe(true);
    expect(list.filter((p) => p.kind === 'flowers').length).toBeLessThan(list.length * 0.25);
  });

  it('respects the mask, steep slopes and the height limit', () => {
    const rect = { minX: -20, minZ: -20, maxX: 20, maxZ: 20 };
    const masked = planGroundCover(flat, rect, { seed: 'm', mask: (x) => (x < 0 ? 0 : 1) });
    expect(masked.length).toBeGreaterThan(100);
    expect(masked.every((p) => p.x >= 0)).toBe(true);

    const steep = HeightField.fromFunction(200, 100, (x) => x * 1.2); // ≈ 50°
    expect(planGroundCover(steep, rect, { seed: 'm' })).toHaveLength(0);

    const high = HeightField.fromFunction(200, 100, () => 25);
    expect(planGroundCover(high, rect, { seed: 'm' })).toHaveLength(0);
  });

  it('covers the meadow of the generated test terrain', () => {
    const terrain = generateTerrain({ seed: 'reality-test-world' });
    const list = planGroundCover(terrain, { minX: -24, minZ: -24, maxX: 24, maxZ: 24 }, { seed: 'reality-test-world' });
    const perSquareMeter = list.length / (48 * 48);
    expect(perSquareMeter).toBeGreaterThan(0.8);
    expect(perSquareMeter).toBeLessThan(3.4);
    for (const p of list.slice(0, 200)) expect(p.y).toBeCloseTo(terrain.heightAt(p.x, p.z), 9);
  });
});
