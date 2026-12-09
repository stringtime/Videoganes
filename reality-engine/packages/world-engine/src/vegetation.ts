import type { Seed } from '@reality/engine-core';
import { smoothstep, type HeightField } from '@reality/terrain-engine';
import { BiomeMap } from './biomes.js';
import { scatterPoints } from './scatter.js';

export type TreeKind = 'conifer' | 'broadleaf';

export interface TreeInstance {
  kind: TreeKind;
  x: number;
  /** Ground height at the trunk base. */
  y: number;
  z: number;
  yaw: number;
  /** Uniform scale; 1 ≈ 7–8 m tall tree. */
  scale: number;
}

export interface VegetationOptions {
  seed: Seed;
  /** Cell size of the scatter grid in meters (one tree candidate per cell). */
  cellSize: number;
  /** No trees closer to the origin than this (settlement clearing). */
  clearingRadius: number;
  /** No trees above this height (tree line). */
  treeLine: number;
  /** No trees where the surface normal's Y is below this (≈ 37° slope at 0.8). */
  minNormalY: number;
  /** Extra exclusion (roads, buildings, props). */
  exclude?: (x: number, z: number) => boolean;
  /** Biome map to follow; default: one from the seed with the same clearing. */
  biomes?: BiomeMap;
}

export const DEFAULT_VEGETATION: Omit<VegetationOptions, 'seed'> = Object.freeze({
  cellSize: 7,
  clearingRadius: 28,
  treeLine: 26,
  minNormalY: 0.8,
});

/**
 * Plans tree placement on a terrain following the biome map: dense in forest,
 * scattered on meadows, sparse conifers in the highland; none in the clearing,
 * on steep slopes or above the tree line. Deterministic for a seed.
 */
export function planTrees(
  terrain: HeightField,
  options: Partial<Omit<VegetationOptions, 'seed'>> & { seed: Seed },
): TreeInstance[] {
  const o: VegetationOptions = { ...DEFAULT_VEGETATION, ...options };
  const biomes = o.biomes ?? new BiomeMap(terrain, { seed: o.seed, clearingRadius: o.clearingRadius });
  const half = terrain.size / 2 - o.cellSize;
  const points = scatterPoints({ seed: `${String(o.seed)}:vegetation:trees`, halfSize: half, cellSize: o.cellSize }, (x, z) => {
    if (Math.sqrt(x * x + z * z) < o.clearingRadius) return 0;
    if (o.exclude?.(x, z)) return 0;
    // Scattered trees on meadows, dense forest, sparse conifers in the highland.
    const w = biomes.at(x, z);
    return 0.06 * w.meadow + 0.9 * w.forest + 0.2 * w.highland;
  });

  const trees: TreeInstance[] = [];
  for (const p of points) {
    const y = terrain.heightAt(p.x, p.z);
    if (y > o.treeLine) continue;
    if (terrain.normalAt(p.x, p.z)[1] < o.minNormalY) continue;
    const coniferChance = Math.min(1, smoothstep(2, 18, y) * 0.7 + 0.25 + 0.5 * biomes.at(p.x, p.z).highland);
    trees.push({
      kind: p.u < coniferChance ? 'conifer' : 'broadleaf',
      x: p.x,
      y,
      z: p.z,
      yaw: p.v * Math.PI * 2,
      scale: 0.75 + ((p.u * 7.31) % 1) * 0.55,
    });
  }
  return trees;
}
