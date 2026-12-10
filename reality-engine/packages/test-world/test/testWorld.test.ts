import { describe, expect, it } from 'vitest';
import { WorldClock } from '@reality/engine-core';
import { buildVillageNav, defaultVillagers } from '@reality/npc-intelligence';
import { NPC_RADIUS, VillagerSim, WORLD_HALF_SIZE, nearestNpc, planTestWorld, separateAll } from '../src/index.js';

const SEED = 'reality-test-world';

describe('planTestWorld', () => {
  const layout = planTestWorld(SEED);

  it('is deterministic: the same seed gives the same colliders in the same order', () => {
    const again = planTestWorld(SEED);
    expect(again.colliders).toEqual(layout.colliders);
    expect(again.crates).toEqual(layout.crates);
    expect(planTestWorld('other').colliders).not.toEqual(layout.colliders);
  });

  it('has the colliders the client had before the layout was shared (401 for the default seed)', () => {
    // Pillars, gate posts, crates, boulders, trunks, houses, well, PBR spheres.
    const inPlay = (x: number, z: number, margin: number) => Math.abs(x) <= WORLD_HALF_SIZE + margin && Math.abs(z) <= WORLD_HALF_SIZE + margin;
    const boulders = layout.boulders.filter((b) => inPlay(b.x, b.z, 4)).length;
    const trunks = layout.trees.filter((t) => inPlay(t.x, t.z, 2)).length;
    expect(layout.pillars).toHaveLength(10);
    expect(layout.crates).toHaveLength(40);
    expect(layout.spheres).toHaveLength(12);
    expect(layout.colliders).toHaveLength(10 + 2 + 40 + boulders + trunks + layout.village.houses.length + 1 + 12);
    expect(layout.colliders).toHaveLength(401);
  });

  it('gives every collider a finite, non-empty box', () => {
    for (const c of layout.colliders) {
      for (const k of ['x', 'y', 'z'] as const) {
        expect(Number.isFinite(c.min[k]) && Number.isFinite(c.max[k])).toBe(true);
        expect(c.max[k]).toBeGreaterThan(c.min[k]);
      }
    }
  });

  it('keeps spawn, road and village free of crates', () => {
    for (const c of layout.crates) {
      expect(Math.hypot(c.x, c.z)).toBeGreaterThanOrEqual(18);
      expect(Math.abs(c.x) < 4.5 && c.z > 0).toBe(false);
    }
  });

  it('uses the same movement rules as the client: gravity, terrain height, bounds, colliders', () => {
    expect(layout.movement.gravity).toBe(20);
    expect(layout.movement.obstacles).toBe(layout.colliders);
    expect(layout.movement.groundHeight(30, -40)).toBe(layout.terrain.heightAt(30, -40));
    expect(layout.movement.bounds.maxX).toBe(WORLD_HALF_SIZE);
  });
});

describe('VillagerSim', () => {
  const layout = planTestWorld(SEED);
  const nav = buildVillageNav(layout.village);
  const run = (hours: number, steps: number): VillagerSim => {
    const clock = new WorldClock({ startHours: hours });
    clock.timeScale = 60; // one game hour per real minute × 60
    const sim = new VillagerSim(nav, defaultVillagers(nav, SEED), clock.hours, layout.movement.groundHeight);
    for (let i = 0; i < steps; i++) {
      clock.advance(1 / 60);
      sim.step(clock.hours, layout.movement, 1 / 60);
      separateAll(sim.bodies());
    }
    return sim;
  };

  it('runs the five villagers deterministically through the morning', () => {
    const a = run(6, 3600);
    const b = run(6, 3600);
    expect(a.npcs).toHaveLength(5);
    expect(a.info()).toEqual(b.info());
    const out = a.info().filter((n) => n.visible);
    expect(out.length).toBeGreaterThan(0);
    // On the ground of the village, not floating or sunk.
    for (const n of out) expect(Math.abs(n.y - layout.terrain.heightAt(n.x, n.z))).toBeLessThan(0.05);
  });

  it('keeps visible villagers apart and finds the nearest one', () => {
    const sim = run(11, 600);
    const vis = sim.info().filter((n) => n.visible);
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) {
        expect(Math.hypot(vis[i]!.x - vis[j]!.x, vis[i]!.z - vis[j]!.z)).toBeGreaterThan(2 * NPC_RADIUS - 0.05);
      }
    }
    const first = vis[0]!;
    expect(nearestNpc(sim.info(), first.x + 0.5, first.z, 4)?.id).toBe(first.id);
    expect(nearestNpc(sim.info(), first.x + 500, first.z, 4)).toBeNull();
  });
});
