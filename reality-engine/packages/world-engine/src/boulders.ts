import type { Seed } from '@reality/engine-core';
import type { HeightField } from '@reality/terrain-engine';
import { BiomeMap } from './biomes.js';
import { scatterPoints } from './scatter.js';

export interface BoulderInstance {
  x: number;
  /** Base height: sunk a little into the ground, so no edge floats on slopes. */
  y: number;
  z: number;
  yaw: number;
  /** Size along X, Y, Z in meters (unit rock × these). */
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export interface BoulderOptions {
  seed: Seed;
  /** One boulder candidate per cell of this size (m). */
  cellSize: number;
  /** No boulders closer to the origin than this. */
  clearingRadius: number;
  /** Extra exclusion (roads, buildings, props). */
  exclude?: (x: number, z: number) => boolean;
  biomes?: BiomeMap;
}

export const DEFAULT_BOULDERS: Omit<BoulderOptions, 'seed'> = Object.freeze({
  cellSize: 6,
  clearingRadius: 32,
});

/**
 * Boulders: common in the rocky highland, rare elsewhere. Size and shape vary
 * per boulder (independent X/Y/Z extents), the base is set into the lowest
 * ground under the footprint. Deterministic for a seed.
 */
export function planBoulders(
  terrain: HeightField,
  options: Partial<Omit<BoulderOptions, 'seed'>> & { seed: Seed },
): BoulderInstance[] {
  const o: BoulderOptions = { ...DEFAULT_BOULDERS, ...options };
  const biomes = o.biomes ?? new BiomeMap(terrain, { seed: o.seed });
  const half = terrain.size / 2 - o.cellSize;
  const points = scatterPoints({ seed: `${String(o.seed)}:boulders`, halfSize: half, cellSize: o.cellSize }, (x, z) => {
    if (Math.sqrt(x * x + z * z) < o.clearingRadius) return 0;
    if (o.exclude?.(x, z)) return 0;
    const w = biomes.at(x, z);
    return 0.02 * w.meadow + 0.04 * w.forest + 0.6 * w.highland;
  });
  return points.map((p) => {
    // Bigger in the highland; flatter or taller from the second random value.
    const highland = biomes.at(p.x, p.z).highland;
    // Many small stones, some big rocks: size skewed toward small.
    const size = (0.4 + 1.6 * p.u * p.u) * (1 + 0.6 * highland);
    const sizeX = size * (0.8 + 0.4 * ((p.v * 13.7) % 1));
    const sizeZ = size * (0.8 + 0.4 * ((p.v * 29.3) % 1));
    const sizeY = size * (0.45 + 0.35 * ((p.u * 17.1) % 1));
    const radius = Math.max(sizeX, sizeZ) / 2;
    return {
      x: p.x,
      y: terrain.minHeightUnder(p.x, p.z, radius * 0.8) - 0.15 * sizeY,
      z: p.z,
      yaw: p.v * Math.PI * 2,
      sizeX,
      sizeY,
      sizeZ,
    };
  });
}
