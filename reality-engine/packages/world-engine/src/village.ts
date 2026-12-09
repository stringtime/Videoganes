import { Random, type Seed } from '@reality/engine-core';
import type { HeightField } from '@reality/terrain-engine';

/** Direction the front door faces (toward the street). north = +z, east = +x. */
export type Facing = 'north' | 'east' | 'south' | 'west';

export interface HouseSpec {
  /** Footprint center. */
  x: number;
  z: number;
  /** Base height: lowest terrain point under the footprint (walls reach into the ground elsewhere). */
  y: number;
  /** Width along the street (the ridge runs this way). */
  frontage: number;
  /** Extent away from the street. */
  depth: number;
  wallHeight: number;
  /** Height of the gable roof above the walls. */
  roofHeight: number;
  facing: Facing;
  /** Palette indices, interpreted by the renderer. */
  wallColor: number;
  roofColor: number;
  chimney: boolean;
}

export interface VillageOptions {
  seed: Seed;
  center: { x: number; z: number };
  /** Houses stay inside this radius (the leveled area). */
  radius: number;
  /** Width of the two crossing streets. Default 6. */
  streetWidth?: number;
  /** Edge of the square plaza where the streets cross. Default 14. */
  plazaSize?: number;
}

export interface VillagePlan {
  center: { x: number; z: number };
  radius: number;
  streetWidth: number;
  plazaSize: number;
  houses: HouseSpec[];
  /** Well in the middle of the plaza. */
  well: { x: number; z: number; y: number; radius: number };
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const WALL_COLORS = 4;
export const ROOF_COLORS = 3;
/** Free space kept between two houses (m). */
export const HOUSE_GAP = 1.5;

/** Axis-aligned footprint of a house. */
export function houseBounds(house: Pick<HouseSpec, 'x' | 'z' | 'frontage' | 'depth' | 'facing'>): Bounds {
  const alongX = house.facing === 'north' || house.facing === 'south';
  const hx = (alongX ? house.frontage : house.depth) / 2;
  const hz = (alongX ? house.depth : house.frontage) / 2;
  return { minX: house.x - hx, maxX: house.x + hx, minZ: house.z - hz, maxZ: house.z + hz };
}

function overlaps(a: Bounds, b: Bounds, margin: number): boolean {
  return a.minX < b.maxX + margin && b.minX < a.maxX + margin && a.minZ < b.maxZ + margin && b.minZ < a.maxZ + margin;
}

/**
 * Plans a small village: two streets crossing at a square plaza with a well,
 * houses on lots along both sides of each street arm, doors facing the
 * street. Houses are axis-aligned (multiples of 90°), so their colliders are
 * exact boxes. Deterministic for a seed; data only, no rendering.
 */
export function planVillage(terrain: HeightField, options: VillageOptions): VillagePlan {
  const { center, radius } = options;
  const streetWidth = options.streetWidth ?? 6;
  const plazaSize = options.plazaSize ?? 14;
  const rng = new Random(`${String(options.seed)}:village`);
  const houses: HouseSpec[] = [];
  const placed: Bounds[] = [];

  const insideRadius = (b: Bounds): boolean =>
    [
      [b.minX, b.minZ],
      [b.minX, b.maxZ],
      [b.maxX, b.minZ],
      [b.maxX, b.maxZ],
    ].every(([x, z]) => Math.hypot(x! - center.x, z! - center.z) <= radius - 1);

  // Arm direction (unit vector along the street) and the facing of houses on its two sides.
  const arms = [
    { name: 'north', dx: 0, dz: 1 },
    { name: 'east', dx: 1, dz: 0 },
    { name: 'south', dx: 0, dz: -1 },
    { name: 'west', dx: -1, dz: 0 },
  ] as const;

  for (const arm of arms) {
    for (const side of [-1, 1] as const) {
      const lot = rng.fork(`${arm.name}:${side}`);
      // Perpendicular to the arm, pointing to this side of the street.
      const px = arm.dz * side;
      const pz = -arm.dx * side;
      const facing: Facing = px > 0 ? 'west' : px < 0 ? 'east' : pz > 0 ? 'south' : 'north';
      let t = plazaSize / 2 + 1;
      while (t < radius) {
        const frontage = lot.range(6, 9);
        const depth = lot.range(5.5, 8);
        const setback = lot.range(1, 2.5);
        const twoStories = lot.chance(0.3);
        const spec = {
          wallHeight: twoStories ? lot.range(5.2, 6) : lot.range(2.8, 3.5),
          roofHeight: (depth / 2) * lot.range(0.55, 0.85),
          wallColor: lot.int(0, WALL_COLORS),
          roofColor: lot.int(0, ROOF_COLORS),
          chimney: lot.chance(0.5),
        };
        const garden = lot.chance(0.15);
        const along = t + frontage / 2;
        const across = streetWidth / 2 + setback + depth / 2;
        const x = center.x + arm.dx * along + px * across;
        const z = center.z + arm.dz * along + pz * across;
        const bounds = houseBounds({ x, z, frontage, depth, facing });
        if (garden || !insideRadius(bounds) || placed.some((b) => overlaps(b, bounds, HOUSE_GAP))) {
          t += garden ? frontage + HOUSE_GAP : 2;
          continue;
        }
        const halfExtent = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
        houses.push({ x, z, y: terrain.minHeightUnder(x, z, halfExtent), frontage, depth, facing, ...spec });
        placed.push(bounds);
        t += frontage + HOUSE_GAP + lot.range(0, 2);
      }
    }
  }

  return {
    center: { ...center },
    radius,
    streetWidth,
    plazaSize,
    houses,
    well: { x: center.x, z: center.z, y: terrain.heightAt(center.x, center.z), radius: 1.3 },
  };
}
