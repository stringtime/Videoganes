import type { Seed } from '@reality/engine-core';
import { HeightField } from './HeightField.js';
import { createNoise2D, fbm, smoothstep } from './noise.js';

/** A circular area leveled to one height (e.g. a village), blended into the surrounding terrain. */
export interface FlatZone {
  x: number;
  z: number;
  /** Exactly level within this radius (the mesh up to radius − spacing·√2). */
  radius: number;
  /** Width of the smooth transition beyond `radius`. */
  blend: number;
  /** Level height; default: mean natural height inside the radius, so the zone sits naturally. */
  height?: number;
}

export interface TerrainOptions {
  seed: Seed;
  /** Edge length of the square terrain in meters. */
  size: number;
  /** Sample spacing in meters (size must be a multiple of it). */
  spacing: number;
  /** Height 0 within this radius around the origin (the mesh is exactly flat up to flatRadius − spacing·√2). */
  flatRadius: number;
  /** Terrain reaches full height at this radius. */
  blendRadius: number;
  /** Amplitude of the rolling hills in meters. */
  hillHeight: number;
  /** Additional height of the distant mountain ring in meters. */
  mountainHeight: number;
  /** Radius where the mountain ring starts rising. */
  mountainStart: number;
  /** Additional leveled areas. Default none. */
  flatZones?: readonly FlatZone[];
}

export const DEFAULT_TERRAIN: Omit<TerrainOptions, 'seed'> = Object.freeze({
  size: 480,
  spacing: 2,
  flatRadius: 26,
  blendRadius: 46,
  hillHeight: 22,
  mountainHeight: 38,
  mountainStart: 120,
});

/**
 * Height function of the procedural landscape: a flat settlement plateau
 * around the origin, rolling hills, and a mountain ring at the horizon.
 * Pure and deterministic for a given seed.
 */
export function createTerrainHeightFunction(options: TerrainOptions): (x: number, z: number) => number {
  const hills = createNoise2D(`${String(options.seed)}:terrain:hills`);
  const detail = createNoise2D(`${String(options.seed)}:terrain:detail`);
  const mountains = createNoise2D(`${String(options.seed)}:terrain:mountains`);
  const natural = (x: number, z: number): number => {
    const distance = Math.sqrt(x * x + z * z);
    const rolling =
      fbm(hills, x * 0.009, z * 0.009, { octaves: 4 }) * options.hillHeight +
      fbm(detail, x * 0.06, z * 0.06, { octaves: 2 }) * options.hillHeight * 0.08;
    const ring = smoothstep(options.mountainStart, options.size / 2, distance);
    const peaks = 0.55 + 0.45 * fbm(mountains, x * 0.02, z * 0.02, { octaves: 3 });
    const height = rolling + ring * peaks * options.mountainHeight;
    return height * smoothstep(options.flatRadius, options.blendRadius, distance);
  };
  const zones = (options.flatZones ?? []).map((zone) => ({
    ...zone,
    level: zone.height ?? meanHeight(natural, zone.x, zone.z, zone.radius),
  }));
  if (zones.length === 0) return natural;
  return (x, z) => {
    let height = natural(x, z);
    for (const zone of zones) {
      const dx = x - zone.x;
      const dz = z - zone.z;
      const weight = 1 - smoothstep(zone.radius, zone.radius + zone.blend, Math.sqrt(dx * dx + dz * dz));
      height += (zone.level - height) * weight;
    }
    return height;
  };
}

/** Mean of `height` on a 2 m grid inside a circle. */
function meanHeight(height: (x: number, z: number) => number, cx: number, cz: number, radius: number): number {
  let sum = 0;
  let count = 0;
  for (let dz = -radius; dz <= radius; dz += 2) {
    for (let dx = -radius; dx <= radius; dx += 2) {
      if (dx * dx + dz * dz > radius * radius) continue;
      sum += height(cx + dx, cz + dz);
      count++;
    }
  }
  return count > 0 ? sum / count : height(cx, cz);
}

export function generateTerrain(options: Partial<Omit<TerrainOptions, 'seed'>> & { seed: Seed }): HeightField {
  const resolved: TerrainOptions = { ...DEFAULT_TERRAIN, ...options };
  const cells = Math.round(resolved.size / resolved.spacing);
  if (Math.abs(cells * resolved.spacing - resolved.size) > 1e-9) {
    throw new RangeError(`size ${resolved.size} must be a multiple of spacing ${resolved.spacing}`);
  }
  return HeightField.fromFunction(resolved.size, cells, createTerrainHeightFunction(resolved));
}
