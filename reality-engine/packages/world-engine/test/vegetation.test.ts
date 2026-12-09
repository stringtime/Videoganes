import { describe, expect, it } from 'vitest';
import { HeightField, generateTerrain } from '@reality/terrain-engine';
import { scatterPoints } from '../src/scatter.js';
import { DEFAULT_VEGETATION, planTrees } from '../src/vegetation.js';

describe('scatterPoints', () => {
  it('is deterministic and keeps at most one point per cell', () => {
    const opts = { seed: 's', halfSize: 50, cellSize: 10 };
    const a = scatterPoints(opts, () => 1);
    expect(a).toEqual(scatterPoints(opts, () => 1));
    expect(a).toHaveLength(100);
    const cells = new Set(a.map((p) => `${Math.floor((p.x + 50) / 10)}:${Math.floor((p.z + 50) / 10)}`));
    expect(cells.size).toBe(100);
  });

  it('respects density 0 and is stable per cell when the density changes elsewhere', () => {
    const opts = { seed: 'cells', halfSize: 50, cellSize: 10 };
    expect(scatterPoints(opts, () => 0)).toHaveLength(0);
    const all = scatterPoints(opts, () => 1);
    const westOnly = scatterPoints(opts, (x) => (x < 0 ? 1 : 0));
    expect(westOnly).toEqual(all.filter((p) => p.x < 0));
  });
});

describe('planTrees', () => {
  const terrain = generateTerrain({ seed: 'reality-test-world' });
  const trees = planTrees(terrain, { seed: 'reality-test-world' });

  it('plants a forest deterministically', () => {
    expect(trees.length).toBeGreaterThan(300);
    expect(planTrees(terrain, { seed: 'reality-test-world' })).toEqual(trees);
    expect(trees.some((t) => t.kind === 'conifer')).toBe(true);
    expect(trees.some((t) => t.kind === 'broadleaf')).toBe(true);
  });

  it('keeps the clearing free, stays below the tree line and off steep slopes, sits on the ground', () => {
    for (const t of trees) {
      expect(Math.hypot(t.x, t.z)).toBeGreaterThanOrEqual(DEFAULT_VEGETATION.clearingRadius);
      expect(t.y).toBeLessThanOrEqual(DEFAULT_VEGETATION.treeLine);
      expect(terrain.normalAt(t.x, t.z)[1]).toBeGreaterThanOrEqual(DEFAULT_VEGETATION.minNormalY);
      expect(t.y).toBe(terrain.heightAt(t.x, t.z));
      expect(t.scale).toBeGreaterThanOrEqual(0.75);
      expect(t.scale).toBeLessThanOrEqual(1.3);
    }
  });

  it('honours custom exclusion zones', () => {
    const road = (x: number, z: number) => Math.abs(x) < 8 && z > 0;
    const withRoad = planTrees(terrain, { seed: 'reality-test-world', exclude: road });
    expect(withRoad.some((t) => road(t.x, t.z))).toBe(false);
    expect(withRoad.length).toBeLessThan(trees.length);
  });

  it('plants nothing on a terrain above the tree line', () => {
    const plateau = HeightField.fromFunction(200, 50, () => 100);
    expect(planTrees(plateau, { seed: 1 })).toHaveLength(0);
  });
});
