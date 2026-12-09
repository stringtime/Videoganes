import { describe, expect, it } from 'vitest';
import { generateTerrain } from '@reality/terrain-engine';
import { HOUSE_GAP, houseBounds, planVillage, type VillagePlan } from '../src/index.js';

const center = { x: 0, z: 70 };
const radius = 30;
const terrain = generateTerrain({ seed: 'village-test', flatZones: [{ ...center, radius, blend: 14 }] });
const plan = (seed = 'village-test'): VillagePlan => planVillage(terrain, { seed, center, radius });

describe('planVillage', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    expect(plan()).toEqual(plan());
    expect(plan('other').houses).not.toEqual(plan().houses);
  });

  it('places a village-sized number of houses for several seeds', () => {
    for (const seed of ['a', 'b', 'c', 'village-test', 'reality-test-world']) {
      const n = plan(seed).houses.length;
      expect(n).toBeGreaterThanOrEqual(8);
      expect(n).toBeLessThanOrEqual(24);
    }
  });

  it('keeps houses apart, off the streets and the plaza, and inside the radius', () => {
    for (const seed of ['a', 'b', 'c', 'village-test']) {
      const p = plan(seed);
      const boxes = p.houses.map(houseBounds);
      const half = p.streetWidth / 2;
      for (const [i, b] of boxes.entries()) {
        for (const [j, o] of boxes.entries()) {
          if (j <= i) continue;
          const apart =
            b.maxX + HOUSE_GAP <= o.minX + 1e-9 ||
            o.maxX + HOUSE_GAP <= b.minX + 1e-9 ||
            b.maxZ + HOUSE_GAP <= o.minZ + 1e-9 ||
            o.maxZ + HOUSE_GAP <= b.minZ + 1e-9;
          expect(apart).toBe(true);
        }
        // Streets: the strips |x − cx| < half and |z − cz| < half.
        expect(b.minX >= center.x + half || b.maxX <= center.x - half).toBe(true);
        expect(b.minZ >= center.z + half || b.maxZ <= center.z - half).toBe(true);
        for (const [x, z] of [
          [b.minX, b.minZ],
          [b.maxX, b.maxZ],
          [b.minX, b.maxZ],
          [b.maxX, b.minZ],
        ] as const) {
          expect(Math.hypot(x - center.x, z - center.z)).toBeLessThanOrEqual(radius - 1 + 1e-9);
        }
      }
    }
  });

  it('turns every front door toward the street', () => {
    for (const h of plan().houses) {
      const dx = h.x - center.x;
      const dz = h.z - center.z;
      // The street a house stands on is the axis it is closer to.
      if (Math.abs(dx) < Math.abs(dz)) expect(h.facing).toBe(dx > 0 ? 'west' : 'east');
      else expect(h.facing).toBe(dz > 0 ? 'south' : 'north');
    }
  });

  it('sets houses on the lowest ground under the footprint and the well on the plaza', () => {
    const p = plan();
    for (const h of p.houses) {
      const b = houseBounds(h);
      for (const [x, z] of [
        [b.minX, b.minZ],
        [b.maxX, b.maxZ],
        [h.x, h.z],
      ] as const) {
        expect(terrain.heightAt(x, z)).toBeGreaterThanOrEqual(h.y - 1e-9);
      }
    }
    expect(p.well).toMatchObject({ x: center.x, z: center.z });
  });
});
