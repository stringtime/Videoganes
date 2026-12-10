import { Random, vec3 } from '@reality/engine-core';
import { generateTerrain, type HeightField } from '@reality/terrain-engine';
import {
  BiomeMap,
  houseBounds,
  planBoulders,
  planTrees,
  planVillage,
  type BoulderInstance,
  type TreeInstance,
  type VillagePlan,
} from '@reality/world-engine';
import type { MovementEnvironment, StaticBox } from '@reality/shared-game-logic';

/** Playable area: ±WORLD_HALF_SIZE on X and Z. The terrain extends further to the horizon. */
export const WORLD_HALF_SIZE = 100;
/** Village north of the spawn, at the end of the road through the gate. */
export const VILLAGE_SITE = { center: { x: 0, z: 70 }, radius: 30, blend: 14 } as const;
/** Half width of the dirt road from the gate to the village. */
export const ROAD_HALF_WIDTH = 2.5;
/** Crates are scattered within this half extent. */
export const CRATE_AREA = 56;
/** Gravity of the movement rules (m/s²). */
export const GRAVITY = 20;
/** Collision radius of a player character (m). */
export const PLAYER_RADIUS = 0.4;
/** Height of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HEIGHT = 3;
/** Half extent of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HALF = 0.25;
/** A boulder's collider is its rotated bounding box shrunk by this (the rock is rounder than its box). */
export const BOULDER_COLLIDER_SHRINK = 0.85;

export interface Pillar {
  x: number;
  z: number;
  /** Ground level under the pillar (bottom face). */
  base: number;
  height: number;
  size: number;
}

export interface Crate {
  x: number;
  z: number;
  base: number;
  size: number;
}

export interface PbrSphere {
  x: number;
  z: number;
  /** Center height. */
  y: number;
  diameter: number;
  roughness: number;
  metallic: 0 | 1;
}

export interface Gate {
  /** Ground level under the posts. */
  base: number;
  z: number;
  postXs: readonly [number, number];
  postSize: { x: number; y: number; z: number };
  lintel: { width: number; height: number; depth: number; centerY: number };
}

/**
 * Everything about the test world that is data: what the client draws and
 * what the server simulates. Built from the seed alone, so both sides get the
 * same terrain, the same obstacles and the same colliders in the same order.
 */
export interface TestWorldLayout {
  seed: string;
  terrain: HeightField;
  village: VillagePlan;
  biomes: BiomeMap;
  trees: TreeInstance[];
  boulders: BoulderInstance[];
  pillars: Pillar[];
  gate: Gate;
  crates: Crate[];
  spheres: PbrSphere[];
  /** Static colliders: pillars, gate posts, crates, boulders, trunks, houses, well, spheres. */
  colliders: StaticBox[];
  /** The movement rules of this world, colliders included. */
  movement: MovementEnvironment;
  /** Base height for an object with a square footprint: slightly sunk into slopes. */
  baseHeight(x: number, z: number, halfExtent: number): number;
  /** 0 … 1: how much of a dirt path lies at (x, z). */
  pathWeight(x: number, z: number): number;
}

/** 0 … 1: how much of a dirt path lies at (x, z) — road, village streets, plaza (1 m soft edge). */
export function pathWeight(
  x: number,
  z: number,
  village: Pick<VillagePlan, 'center' | 'radius' | 'streetWidth' | 'plazaSize'>,
): number {
  const edge = (distanceInside: number): number => Math.min(1, Math.max(0, distanceInside + 0.5));
  const { center, radius, streetWidth, plazaSize } = village;
  const dx = x - center.x;
  const dz = z - center.z;
  const inVillage = edge(radius - 2 - Math.hypot(dx, dz));
  const streets = Math.max(edge(streetWidth / 2 - Math.abs(dx)), edge(streetWidth / 2 - Math.abs(dz)));
  const plaza = Math.min(edge(plazaSize / 2 - Math.abs(dx)), edge(plazaSize / 2 - Math.abs(dz)));
  const road = Math.min(edge(ROAD_HALF_WIDTH - Math.abs(x)), edge(z - 22), edge(center.z - z));
  return Math.max(road, inVillage * Math.max(streets, plaza));
}

/** Axis-aligned collider box of a rotated boulder (shrunk: the rock is rounder than its box). */
export function boulderCollider(b: BoulderInstance): { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } {
  const c = Math.abs(Math.cos(b.yaw));
  const s = Math.abs(Math.sin(b.yaw));
  const hx = ((c * b.sizeX + s * b.sizeZ) / 2) * BOULDER_COLLIDER_SHRINK;
  const hz = ((s * b.sizeX + c * b.sizeZ) / 2) * BOULDER_COLLIDER_SHRINK;
  return { minX: b.x - hx, minY: b.y, minZ: b.z - hz, maxX: b.x + hx, maxY: b.y + b.sizeY * 0.95, maxZ: b.z + hz };
}

const box = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): StaticBox => ({
  min: vec3(minX, minY, minZ),
  max: vec3(maxX, maxY, maxZ),
});

/** Build the test world for `seed`. Pure: the same seed gives the same layout. */
export function planTestWorld(seed: string): TestWorldLayout {
  const rng = new Random(seed);
  const terrain = generateTerrain({
    seed,
    flatZones: [{ ...VILLAGE_SITE.center, radius: VILLAGE_SITE.radius, blend: VILLAGE_SITE.blend }],
  });
  const village = planVillage(terrain, { seed, center: VILLAGE_SITE.center, radius: VILLAGE_SITE.radius });
  const biomes = new BiomeMap(terrain, { seed, clearings: [{ ...VILLAGE_SITE.center, radius: VILLAGE_SITE.radius + 4 }] });
  const baseHeight = (x: number, z: number, halfExtent: number): number =>
    terrain.minHeightUnder(x, z, halfExtent) - (terrain.heightAt(x, z) === 0 ? 0 : 0.1);
  const colliders: StaticBox[] = [];

  // Stone circle: a ring of pillars around the spawn.
  const pillars: Pillar[] = [];
  const pillarCount = 10;
  for (let i = 0; i < pillarCount; i++) {
    const angle = (i / pillarCount) * Math.PI * 2;
    const height = 3 + rng.range(0, 2.5);
    const x = Math.sin(angle) * 14;
    const z = Math.cos(angle) * 14;
    const pillar = { x, z, base: baseHeight(x, z, 0.6), height, size: 1.2 };
    pillars.push(pillar);
    colliders.push(box(x - 0.6, pillar.base, z - 0.6, x + 0.6, pillar.base + height, z + 0.6));
  }

  // Gate (two posts + lintel) north of the spawn; the lintel is out of reach and has no collider.
  const gateBase = Math.min(baseHeight(-2.5, 24, 0.4), baseHeight(2.5, 24, 0.4));
  const gate: Gate = {
    base: gateBase,
    z: 24,
    postXs: [-2.5, 2.5],
    postSize: { x: 0.8, y: 4.5, z: 0.8 },
    lintel: { width: 6.6, height: 0.7, depth: 1, centerY: gateBase + 4.85 },
  };
  for (const x of gate.postXs) colliders.push(box(x - 0.4, gateBase, 23.6, x + 0.4, gateBase + 4.5, 24.4));

  // Crates: scattered, away from spawn, gate, road and village.
  const crateRng = rng.fork('crates');
  const crates: Crate[] = [];
  for (let attempt = 0; attempt < 400 && crates.length < 40; attempt++) {
    const x = crateRng.range(-CRATE_AREA, CRATE_AREA);
    const z = crateRng.range(-CRATE_AREA, CRATE_AREA);
    if (Math.hypot(x, z) < 18 || (Math.abs(x) < 5 && z > 18 && z < 30)) continue; // keep spawn and gate clear
    if (Math.abs(x) < ROAD_HALF_WIDTH + 2 && z > 0) continue; // road to the village
    if (Math.hypot(x - VILLAGE_SITE.center.x, z - VILLAGE_SITE.center.z) < VILLAGE_SITE.radius + 3) continue;
    const base = baseHeight(x, z, 0.6);
    crates.push({ x, z, base, size: 1.2 });
    colliders.push(box(x - 0.6, base, z - 0.6, x + 0.6, base + 1.2, z + 0.6));
  }

  // Forest; a corridor north of the gate stays free (road to the village).
  const northRoad = (x: number, z: number): boolean => Math.abs(x) < 8 && z > 0;
  const nearCrate = (x: number, z: number): boolean => crates.some((c) => Math.abs(c.x - x) < 2.5 && Math.abs(c.z - z) < 2.5);
  const inVillage = (x: number, z: number): boolean =>
    Math.hypot(x - VILLAGE_SITE.center.x, z - VILLAGE_SITE.center.z) < VILLAGE_SITE.radius + 4;
  const trees = planTrees(terrain, {
    seed,
    biomes,
    exclude: (x, z) => northRoad(x, z) || nearCrate(x, z) || inVillage(x, z),
  });

  // Boulders: mostly in the highland; not on paths, in the village, at crates or trunks.
  const treeCells = new Map<string, { x: number; z: number }[]>();
  for (const t of trees) {
    const key = `${Math.floor(t.x / 4)}:${Math.floor(t.z / 4)}`;
    treeCells.set(key, [...(treeCells.get(key) ?? []), t]);
  }
  const nearTree = (x: number, z: number): boolean => {
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        if (treeCells.get(`${cx + i}:${cz + j}`)?.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) return true;
      }
    }
    return false;
  };
  const boulders = planBoulders(terrain, {
    seed,
    biomes,
    exclude: (x, z) => northRoad(x, z) || nearCrate(x, z) || inVillage(x, z) || nearTree(x, z),
  });
  for (const b of boulders) {
    if (Math.abs(b.x) > WORLD_HALF_SIZE + 4 || Math.abs(b.z) > WORLD_HALF_SIZE + 4) continue;
    const c = boulderCollider(b);
    colliders.push(box(c.minX, c.minY, c.minZ, c.maxX, c.maxY, c.maxZ));
  }

  // Trunk colliders only where the player can go.
  for (const t of trees) {
    if (Math.abs(t.x) > WORLD_HALF_SIZE + 2 || Math.abs(t.z) > WORLD_HALF_SIZE + 2) continue;
    const h = TRUNK_COLLIDER_HALF * t.scale;
    colliders.push(box(t.x - h, t.y - 0.2, t.z - h, t.x + h, t.y + TRUNK_COLLIDER_HEIGHT * t.scale, t.z + h));
  }

  // Houses and the well.
  for (const house of village.houses) {
    const b = houseBounds(house);
    colliders.push(box(b.minX, house.y - 0.4, b.minZ, b.maxX, house.y + house.wallHeight + house.roofHeight, b.maxZ));
  }
  {
    const { x, z, y, radius } = village.well;
    colliders.push(box(x - radius, y - 0.4, z - radius, x + radius, y + 0.9, z + radius));
  }

  // PBR showcase: roughness (left→right) × metallic (front/back row).
  const spheres: PbrSphere[] = [];
  for (let i = 0; i < 6; i++) {
    for (const metallic of [0, 1] as const) {
      const x = -9 + i * 1.6;
      const z = -8 - metallic * 1.6;
      const sphere: PbrSphere = { x, z, y: terrain.heightAt(x, z) + 0.55, diameter: 1.1, roughness: 0.05 + i * 0.18, metallic };
      spheres.push(sphere);
      colliders.push(box(x - 0.55, sphere.y - 0.55, z - 0.55, x + 0.55, sphere.y + 0.55, z + 0.55));
    }
  }

  return {
    seed,
    terrain,
    village,
    biomes,
    trees,
    boulders,
    pillars,
    gate,
    crates,
    spheres,
    colliders,
    movement: {
      gravity: GRAVITY,
      groundHeight: (x, z) => terrain.heightAt(x, z),
      bounds: { minX: -WORLD_HALF_SIZE, maxX: WORLD_HALF_SIZE, minZ: -WORLD_HALF_SIZE, maxZ: WORLD_HALF_SIZE },
      obstacles: colliders,
    },
    baseHeight,
    pathWeight: (x, z) => pathWeight(x, z, village),
  };
}
