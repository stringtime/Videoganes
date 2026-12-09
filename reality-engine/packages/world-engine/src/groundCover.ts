import { hashString, type Seed } from '@reality/engine-core';
import { createNoise2D, fbm, smoothstep, type HeightField } from '@reality/terrain-engine';
import { BiomeMap } from './biomes.js';

export type GroundCoverKind = 'grass' | 'flowers';

export interface GroundCoverInstance {
  kind: GroundCoverKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /**
   * Uniform random rank in [0, 1). A renderer thins a patch to a fraction f
   * by keeping the instances with rank < f – a uniform thinning, never holes.
   */
  rank: number;
  /** 0 = lush green … 1 = dry (slopes, altitude, sparse meadow). */
  dry: number;
}

/** Axis-aligned rectangle on the XZ plane, min inclusive, max exclusive. */
export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface GroundCoverOptions {
  seed: Seed;
  /** Edge length of a grid cell (m); at most one clump per cell. Default 0.55. */
  cellSize: number;
  /** No ground cover where the surface normal's Y is below this. Default 0.8 (≈ 37°). */
  minNormalY: number;
  /** Ground cover thins out from `fadeStartHeight` and ends at `maxHeight` (m). */
  fadeStartHeight: number;
  maxHeight: number;
  /** 0 … 1 multiplier on the density at (x, z): 0 on roads, under houses, … */
  mask?: (x: number, z: number) => number;
  /** Biome map to follow; default: one from the seed. */
  biomes?: BiomeMap;
}

export const DEFAULT_GROUND_COVER: Omit<GroundCoverOptions, 'seed'> = Object.freeze({
  cellSize: 0.55,
  minNormalY: 0.8,
  fadeStartHeight: 16,
  maxHeight: 24,
});

/** 32-bit integer mix (lowbias32): exact on every JS engine. */
function mix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

const UNIT = 1 / 4294967296;

/**
 * Seeded jittered grid aligned to the world origin: a cell's clump depends
 * only on the seed and the cell's global index, never on the rectangle that
 * is asked for. Any tiling of the world therefore yields exactly the same
 * clumps – the base for streaming ground cover around the player.
 */
export function planGroundCover(
  terrain: HeightField,
  rect: Rect,
  options: Partial<Omit<GroundCoverOptions, 'seed'>> & { seed: Seed },
): GroundCoverInstance[] {
  const o: GroundCoverOptions = { ...DEFAULT_GROUND_COVER, ...options };
  if (!(o.cellSize > 0)) throw new RangeError(`cellSize must be > 0, got ${o.cellSize}`);
  const seedHash = hashString(`${String(o.seed)}:ground-cover`);
  const biomes = o.biomes ?? new BiomeMap(terrain, { seed: o.seed });
  const meadow = createNoise2D(`${String(o.seed)}:ground-cover:meadow`);
  const flowers = createNoise2D(`${String(o.seed)}:ground-cover:flowers`);
  const half = terrain.size / 2;

  const out: GroundCoverInstance[] = [];
  const c0 = Math.floor(rect.minX / o.cellSize);
  const c1 = Math.ceil(rect.maxX / o.cellSize);
  const r0 = Math.floor(rect.minZ / o.cellSize);
  const r1 = Math.ceil(rect.maxZ / o.cellSize);
  for (let row = r0; row < r1; row++) {
    for (let column = c0; column < c1; column++) {
      let h = mix(seedHash ^ mix(Math.imul(column, 0x27d4eb2f) ^ mix(row + 0x165667b1)));
      const next = (): number => {
        h = mix(h + 0x9e3779b9);
        return h * UNIT;
      };
      const x = (column + 0.5 + (next() - 0.5) * 0.9) * o.cellSize;
      const z = (row + 0.5 + (next() - 0.5) * 0.9) * o.cellSize;
      const keep = next();
      const rank = next();
      const yawU = next();
      const sizeU = next();
      const kindU = next();
      // Cell centres outside the rectangle belong to the neighbour.
      if (x < rect.minX || x >= rect.maxX || z < rect.minZ || z >= rect.maxZ) continue;
      if (Math.abs(x) >= half - 1 || Math.abs(z) >= half - 1) continue;

      const y = terrain.heightAt(x, z);
      if (y >= o.maxHeight) continue;
      const normalY = terrain.normalAt(x, z)[1];
      if (normalY < o.minNormalY) continue;
      const mask = o.mask ? o.mask(x, z) : 1;
      if (mask <= 0) continue;

      const lush = smoothstep(-0.35, 0.3, fbm(meadow, x * 0.045, z * 0.045, { octaves: 2 }));
      // Full meadow, a thin forest floor, patchy dry highland grass.
      const biome = biomes.at(x, z);
      const altitude = smoothstep(o.fadeStartHeight, o.maxHeight, y);
      const steep = smoothstep(0.95, o.minNormalY, normalY);
      const cover = biome.meadow + 0.4 * biome.forest + 0.55 * biome.highland;
      const density = (0.35 + 0.65 * lush) * cover * (1 - altitude) * (1 - 0.6 * steep) * mask;
      if (keep >= density) continue;

      const flowerPatch = smoothstep(0.05, 0.35, fbm(flowers, x * 0.06, z * 0.06, { octaves: 2 }));
      const flowerChance = (0.015 + 0.35 * flowerPatch) * lush * biome.meadow * (1 - steep);
      const kind: GroundCoverKind = kindU < flowerChance ? 'flowers' : 'grass';
      out.push({
        kind,
        x,
        y,
        z,
        yaw: yawU * Math.PI * 2,
        scale: (0.7 + 0.6 * sizeU) * (0.75 + 0.25 * lush),
        rank,
        dry: Math.min(1, 0.6 * (1 - lush) + 0.7 * steep + 0.8 * altitude + 0.9 * biome.highland),
      });
    }
  }
  return out;
}
