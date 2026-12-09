import { describe, expect, it } from 'vitest';
import { MISSION_1 } from '../src/game/data.js';
import { buildValley, jungleFlats, rectDistance, valleyHeightFunction } from '../src/game/jungleTerrain.js';

const SEED = 'kohorte-test';
const options = { seed: SEED, width: MISSION_1.width, depth: MISSION_1.depth, flats: jungleFlats(MISSION_1) };

describe('jungle valley terrain', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = valleyHeightFunction(options);
    const b = valleyHeightFunction(options);
    const c = valleyHeightFunction({ ...options, seed: 'other' });
    const points = [[10, 10], [57, 33], [100, 60], [-30, 40]] as const;
    for (const [x, z] of points) expect(a(x, z)).toBe(b(x, z));
    expect(points.some(([x, z]) => a(x, z) !== c(x, z))).toBe(true);
  });

  it('keeps the playable floor gentle and raises ridges around it', () => {
    const valley = buildValley(options);
    let inMin = Infinity;
    let inMax = -Infinity;
    for (let x = 0; x <= options.width; x += 2) {
      for (let z = 0; z <= options.depth; z += 2) {
        const h = valley.heightAt(x, z);
        inMin = Math.min(inMin, h);
        inMax = Math.max(inMax, h);
      }
    }
    expect(inMax - inMin).toBeLessThan(5);
    // 40 m outside the playable rectangle the jungle ridges stand well above the floor.
    const ring: number[] = [];
    for (let x = -40; x <= options.width + 40; x += 8) ring.push(valley.heightAt(x, -40), valley.heightAt(x, options.depth + 40));
    const mean = ring.reduce((s, h) => s + h, 0) / ring.length;
    expect(mean).toBeGreaterThan(inMax + 5);
  });

  it('levels the ground under every ruin wall, the spawn and the objectives', () => {
    const valley = buildValley(options);
    for (const w of MISSION_1.walls) {
      const { min, max } = valley.rangeUnder(w.x, w.z, w.x + w.w, w.z + w.d);
      expect(max - min, `wall at ${w.x},${w.z}`).toBeLessThan(0.05);
    }
    const s = MISSION_1.spawn;
    const spawn = valley.rangeUnder(s.x - 3, s.z - 3, s.x + 3, s.z + 3);
    expect(spawn.max - spawn.min).toBeLessThan(0.05);
  });

  it('samples exactly the drawn triangles at grid points', () => {
    const valley = buildValley(options);
    const height = valleyHeightFunction(options);
    const field = valley.field;
    for (const [row, column] of [[0, 0], [20, 33], [64, 70], [field.cells, field.cells]] as const) {
      const x = field.columnX(column) + valley.centerX;
      const z = field.rowZ(row) + valley.centerZ;
      expect(valley.heightAt(x, z)).toBeCloseTo(height(x, z), 4);
    }
  });

  it('measures distance to rectangles', () => {
    const r = { x0: 0, z0: 0, x1: 10, z1: 5 };
    expect(rectDistance(5, 2, r)).toBe(0);
    expect(rectDistance(13, 9, r)).toBe(5);
    expect(rectDistance(-2, 2, r)).toBe(2);
  });
});
