import { describe, expect, it } from 'vitest';
import { HeightField, generateTerrain } from '@reality/terrain-engine';
import { BiomeMap } from '../src/biomes.js';
import { planBoulders } from '../src/boulders.js';
import { planGroundCover } from '../src/groundCover.js';
import { planTrees } from '../src/vegetation.js';

const terrain = generateTerrain({ seed: 'biomes' });
const map = new BiomeMap(terrain, { seed: 'biomes' });

/** Samples the playable area on a grid. */
function samples(step = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let x = -100; x <= 100; x += step) for (let z = -100; z <= 100; z += step) out.push([x, z]);
  return out;
}

describe('BiomeMap', () => {
  it('weights are in [0, 1] and add up to 1; deterministic', () => {
    for (const [x, z] of samples(13)) {
      const w = map.at(x, z);
      for (const v of [w.meadow, w.forest, w.highland]) {
        expect(v).toBeGreaterThanOrEqual(-1e-12);
        expect(v).toBeLessThanOrEqual(1 + 1e-12);
      }
      expect(w.meadow + w.forest + w.highland).toBeCloseTo(1, 12);
      expect(new BiomeMap(terrain, { seed: 'biomes' }).at(x, z)).toEqual(w);
    }
  });

  it('the clearing is pure meadow; all three biomes occur in the world', () => {
    expect(map.at(0, 0)).toEqual({ meadow: 1, forest: 0, highland: 0 });
    expect(map.dominant(10, -15)).toBe('meadow');
    const seen = new Set<string>();
    for (let x = -230; x <= 230; x += 10) for (let z = -230; z <= 230; z += 10) seen.add(map.dominant(x, z));
    expect([...seen].sort()).toEqual(['forest', 'highland', 'meadow']);
  });

  it('extra clearings are meadow', () => {
    const cleared = new BiomeMap(terrain, { seed: 'biomes', clearings: [{ x: 60, z: -40, radius: 20 }] });
    expect(cleared.at(60, -40)).toEqual({ meadow: 1, forest: 0, highland: 0 });
    expect(cleared.at(75, -40).meadow).toBe(1);
    expect(cleared.at(150, 150)).toEqual(map.at(150, 150));
  });

  it('highland follows altitude; hollows hold no rocky patches', () => {
    const low = HeightField.fromFunction(200, 50, () => -10);
    const high = HeightField.fromFunction(200, 50, () => 30);
    expect(new BiomeMap(low, { seed: 's' }).at(80, 80).highland).toBe(0);
    expect(new BiomeMap(high, { seed: 's' }).at(80, 80).highland).toBe(1);
  });
});

describe('biomes drive the population', () => {
  const trees = planTrees(terrain, { seed: 'biomes', biomes: map });
  /** Trees per m² where the biome's share exceeds 80 % (outside the spawn clearing). */
  const densityIn = (biome: 'meadow' | 'forest' | 'highland'): number => {
    const pure = (x: number, z: number): boolean => map.at(x, z)[biome] > 0.8 && Math.hypot(x, z) > 40;
    const area = samples(2).filter(([x, z]) => pure(x, z)).length * 4;
    const count = trees.filter((t) => Math.abs(t.x) <= 100 && Math.abs(t.z) <= 100 && pure(t.x, t.z)).length;
    return count / area;
  };

  it('pure forest has many more trees than pure meadow', () => {
    const forest = densityIn('forest');
    const meadow = densityIn('meadow');
    expect(forest).toBeGreaterThan(meadow * 5);
    expect(meadow).toBeGreaterThan(0); // scattered trees on meadows
  });

  it('boulders: deterministic, mostly in the highland, never in the clearing, set into the ground', () => {
    const boulders = planBoulders(terrain, { seed: 'biomes', biomes: map });
    expect(planBoulders(terrain, { seed: 'biomes', biomes: map })).toEqual(boulders);
    expect(boulders.length).toBeGreaterThan(50);
    const inHighland = boulders.filter((b) => map.dominant(b.x, b.z) === 'highland').length;
    expect(inHighland).toBeGreaterThan(boulders.length / 2);
    for (const b of boulders) {
      expect(Math.hypot(b.x, b.z)).toBeGreaterThanOrEqual(32);
      expect(b.y).toBeLessThan(terrain.heightAt(b.x, b.z));
      expect(Math.min(b.sizeX, b.sizeY, b.sizeZ)).toBeGreaterThan(0.2);
      expect(Math.max(b.sizeX, b.sizeY, b.sizeZ)).toBeLessThan(4);
    }
    const excluded = planBoulders(terrain, { seed: 'biomes', biomes: map, exclude: (x) => x > 0 });
    expect(excluded.every((b) => b.x <= 0)).toBe(true);
  });

  it('ground cover: no flowers outside meadows, dry grass in the highland', () => {
    // Highland spots low enough for grass (ground cover ends at 24 m).
    const spots: [number, number][] = [];
    for (let x = -220; x <= 220; x += 10) {
      for (let z = -220; z <= 220; z += 10) {
        if (map.at(x, z).highland > 0.9 && terrain.heightAt(x, z) < 18) spots.push([x, z]);
      }
    }
    expect(spots.length).toBeGreaterThan(0);
    let checked = 0;
    for (const [x, z] of spots.slice(0, 12)) {
      const list = planGroundCover(terrain, { minX: x - 6, minZ: z - 6, maxX: x + 6, maxZ: z + 6 }, { seed: 'biomes', biomes: map });
      for (const g of list) {
        if (map.at(g.x, g.z).highland < 0.9) continue;
        expect(g.kind).toBe('grass');
        expect(g.dry).toBeGreaterThan(0.8);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});
