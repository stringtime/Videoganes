import { describe, expect, it } from 'vitest';
import { vec3 } from '@reality/engine-core';
import {
  applyDamage,
  createHealth,
  hasLineOfSight,
  progressRevive,
  rayBox,
  raySphere,
  regenerate,
  segmentHitsBoxXZ,
  type StaticBox,
} from '../src/index.js';

const box = (x0: number, z0: number, x1: number, z1: number, h = 3): StaticBox => ({
  min: vec3(x0, 0, z0),
  max: vec3(x1, h, z1),
});

describe('health & damage', () => {
  it('drains the shield before hit points', () => {
    const h = createHealth(100, 50);
    const r = applyDamage(h, 70);
    expect(r).toEqual({ absorbed: 50, taken: 20, downed: false });
    expect(h.shield).toBe(0);
    expect(h.hp).toBe(80);
  });

  it('goes down at zero hit points and ignores further damage', () => {
    const h = createHealth(30);
    expect(applyDamage(h, 45).downed).toBe(true);
    expect(h.hp).toBe(0);
    expect(h.down).toBe(true);
    expect(applyDamage(h, 10).taken).toBe(0);
  });

  it('recharges the shield only after the delay, and heals up to the cap', () => {
    const h = createHealth(100, 50);
    applyDamage(h, 120);
    expect(h.hp).toBe(30);
    regenerate(h, 2);
    expect(h.shield).toBe(0);
    regenerate(h, 2);
    expect(h.shield).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) regenerate(h, 0.5);
    expect(h.shield).toBe(50);
    expect(h.hp).toBe(50);
  });

  it('revives after the required time', () => {
    const h = createHealth(100, 50);
    applyDamage(h, 200);
    expect(progressRevive(h, 1, 2.4, 45)).toBe(false);
    expect(progressRevive(h, 1.5, 2.4, 45)).toBe(true);
    expect(h.down).toBe(false);
    expect(h.hp).toBe(45);
  });
});

describe('geometry', () => {
  it('detects segment-box intersections on XZ', () => {
    const b = box(-1, -1, 1, 1);
    expect(segmentHitsBoxXZ(-5, 0, 5, 0, b)).toBe(true);
    expect(segmentHitsBoxXZ(-5, 2, 5, 2, b)).toBe(false);
    expect(segmentHitsBoxXZ(-5, -5, -2, -2, b)).toBe(false);
  });

  it('blocks line of sight with tall boxes only', () => {
    const wall = box(-1, -1, 1, 1, 3);
    const crate = box(-1, -1, 1, 1, 1);
    expect(hasLineOfSight({ x: -5, z: 0 }, { x: 5, z: 0 }, [wall])).toBe(false);
    expect(hasLineOfSight({ x: -5, z: 0 }, { x: 5, z: 0 }, [crate])).toBe(true);
    expect(hasLineOfSight({ x: -5, z: 3 }, { x: 5, z: 3 }, [wall])).toBe(true);
  });

  it('casts rays against boxes and spheres', () => {
    const b = box(4, -1, 6, 1);
    expect(rayBox(vec3(0, 1, 0), vec3(1, 0, 0), b)).toBeCloseTo(4);
    expect(rayBox(vec3(0, 5, 0), vec3(1, 0, 0), b)).toBeNull();
    expect(raySphere(vec3(0, 0, 0), vec3(0, 0, 1), vec3(0, 0, 10), 1)).toBeCloseTo(9);
    expect(raySphere(vec3(0, 0, 0), vec3(0, 0, 1), vec3(3, 0, 10), 1)).toBeNull();
    expect(raySphere(vec3(0, 0, 0), vec3(0, 0, 1), vec3(0, 0, -10), 1)).toBeNull();
  });
});
