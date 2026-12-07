import { describe, expect, it } from 'vitest';
import { hasLineOfSight, type StaticBox } from '@reality/shared-game-logic';
import { vec3 } from '@reality/engine-core';
import { readConfig } from '../src/config.js';
import { ENEMIES, MISSION_1, SQUAD } from '../src/game/data.js';

const wallBoxes = (): StaticBox[] =>
  MISSION_1.walls.map((w) => ({ min: vec3(w.x, 0, w.z), max: vec3(w.x + w.w, 3.6, w.z + w.d) }));

const inside = (x: number, z: number, boxes: readonly StaticBox[]): boolean =>
  boxes.some((b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z);

describe('Mission 1 data', () => {
  it('converts the 20 px grid to metres', () => {
    expect(MISSION_1.width).toBe(120);
    expect(MISSION_1.depth).toBe(70);
    expect(MISSION_1.spawn).toEqual({ x: 7.5, z: 35 });
  });

  it('keeps spawn, enemies and objective points inside the map and outside walls', () => {
    const boxes = wallBoxes();
    const points: Array<[number, number]> = [[MISSION_1.spawn.x, MISSION_1.spawn.z], ...MISSION_1.enemies.map(([, x, z]) => [x, z] as [number, number])];
    for (const o of MISSION_1.objectives) if ('x' in o) points.push([o.x, o.z]);
    for (const [x, z] of points) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(MISSION_1.width);
      expect(z).toBeGreaterThan(0);
      expect(z).toBeLessThan(MISSION_1.depth);
      expect(inside(x, z, boxes), `(${x}, ${z}) lies in a wall`).toBe(false);
    }
  });

  it('has a reachable objective chain: reach → clear → reach', () => {
    expect(MISSION_1.objectives.map((o) => o.kind)).toEqual(['reach', 'clear', 'reach']);
    expect(MISSION_1.enemies).toHaveLength(14);
  });

  it('walls block line of sight across the first ruin', () => {
    const boxes = wallBoxes();
    // The wall at x = 25..29 m, z = 10..29 m separates these two points.
    expect(hasLineOfSight({ x: 20, z: 20 }, { x: 35, z: 20 }, boxes)).toBe(false);
    expect(hasLineOfSight({ x: 20, z: 35 }, { x: 35, z: 35 }, boxes)).toBe(true);
  });

  it('defines sane unit stats', () => {
    for (const def of Object.values(ENEMIES)) {
      expect(def.hp).toBeGreaterThan(0);
      expect(def.melee ? def.range === 0 : def.range > 0).toBe(true);
    }
    expect(Object.keys(SQUAD)).toEqual(['kessel', 'funke', 'nadel']);
  });
});

describe('readConfig', () => {
  it('uses safe defaults', () => {
    expect(readConfig('')).toEqual({ backend: 'auto', quality: 'auto', seed: 'veyra', showStats: false, debug: false });
  });

  it('accepts valid parameters and ignores invalid ones', () => {
    expect(readConfig('?renderer=webgl2&quality=high&seed=abc&stats=1&debug=1')).toEqual({
      backend: 'webgl2',
      quality: 'high',
      seed: 'abc',
      showStats: true,
      debug: true,
    });
    const bad = readConfig(`?renderer=vulkan&quality=max&seed=${'x'.repeat(65)}`);
    expect(bad.backend).toBe('auto');
    expect(bad.quality).toBe('auto');
    expect(bad.seed).toBe('veyra');
  });
});
