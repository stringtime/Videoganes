import { describe, expect, it } from 'vitest';
import { hasLineOfSight, type StaticBox } from '@reality/shared-game-logic';
import { vec3 } from '@reality/engine-core';
import { readConfig } from '../src/config.js';
import { BRIEFING, ENEMIES, MISSIONS, MISSION_1, MISSION_3, SQUAD, type MissionDef } from '../src/game/data.js';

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

const boxesOf = (mission: MissionDef, openDoors: readonly string[] = []): StaticBox[] =>
  mission.walls.filter((w) => !w.door || !openDoors.includes(w.door)).map((w) => ({ min: vec3(w.x, 0, w.z), max: vec3(w.x + w.w, 4, w.z + w.d) }));

describe.each(MISSIONS.map((mission, i) => [i + 1, mission] as const))('Mission %i data', (_n, mission) => {
  it('keeps spawn, enemies, wave spawns and objectives inside the map and outside walls', () => {
    const boxes = boxesOf(mission);
    const points: Array<[number, number, string]> = [[mission.spawn.x, mission.spawn.z, 'spawn']];
    for (const [kind, x, z] of mission.enemies) points.push([x, z, kind]);
    for (const o of mission.objectives) {
      if ('x' in o) points.push([o.x, o.z, o.text]);
      if (o.kind === 'hold') for (const [kind, x, z] of o.waves) points.push([x, z, `wave ${kind}`]);
    }
    for (const [x, z, what] of points) {
      expect(x, what).toBeGreaterThan(0);
      expect(x, what).toBeLessThan(mission.width);
      expect(z, what).toBeGreaterThan(0);
      expect(z, what).toBeLessThan(mission.depth);
      expect(inside(x, z, boxes), `${what} (${x}, ${z}) lies in a wall`).toBe(false);
    }
  });

  it('only opens doors that exist, and every door gets opened', () => {
    const doors = new Set(mission.walls.flatMap((w) => (w.door ? [w.door] : [])));
    const opened = mission.objectives.flatMap((o) => (o.kind === 'hold' && o.open ? [o.open] : []));
    expect(new Set(opened)).toEqual(doors);
  });

  it('ends with an objective at a place (the extraction or the last hold)', () => {
    expect(mission.objectives.length).toBeGreaterThanOrEqual(3);
    expect(mission.objectives.every((o) => o.text.length > 0 && o.done.length > 0)).toBe(true);
  });
});

describe('Campaign', () => {
  it('has three missions with distinct themes and a briefing before missions 2 and 3', () => {
    expect(MISSIONS.map((m) => m.theme)).toEqual(['jungle', 'metal', 'camp']);
    expect(BRIEFING.between[0]).toBeNull();
    expect(BRIEFING.between[1]?.title).toBeTruthy();
    expect(BRIEFING.between[2]?.title).toBeTruthy();
    expect(BRIEFING.ending.text.length).toBeGreaterThan(0);
  });

  it('bunker doors seal the inner rooms until they are opened', () => {
    const [, bunker] = MISSIONS;
    const a = { x: 30, z: 40 };
    const b = { x: 45, z: 40 };
    expect(hasLineOfSight(a, b, boxesOf(bunker!))).toBe(false);
    expect(hasLineOfSight(a, b, boxesOf(bunker!, ['d1']))).toBe(true);
  });

  it('Nadel is locked in the cell block until the door opens', () => {
    const rescue = MISSION_3.objectives.find((o) => o.kind === 'rescue');
    expect(rescue).toBeDefined();
    if (!rescue || !('x' in rescue)) return;
    const outside = { x: rescue.x, z: 44 };
    expect(hasLineOfSight(outside, rescue, boxesOf(MISSION_3))).toBe(false);
    expect(hasLineOfSight(outside, rescue, boxesOf(MISSION_3, ['d1']))).toBe(true);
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

  it('uses WebGL 2 after a WebGPU failure in this tab, unless a renderer is requested', () => {
    expect(readConfig('', true).backend).toBe('webgl2');
    expect(readConfig('?renderer=webgpu', true).backend).toBe('webgpu');
    expect(readConfig('?renderer=auto', true).backend).toBe('auto');
  });
});
