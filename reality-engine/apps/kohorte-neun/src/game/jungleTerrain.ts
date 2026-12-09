import { HeightField, createNoise2D, fbm, smoothstep } from '@reality/terrain-engine';
import type { MissionDef } from './data.js';

/** An axis-aligned rectangle (mission coordinates) that is leveled, with a soft rim. */
export interface FlatRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Width of the transition back to the natural ground (m). */
  blend: number;
}

export interface ValleyOptions {
  seed: string;
  /** Playable rectangle [0, width] × [0, depth]. */
  width: number;
  depth: number;
  /** Amplitude of the rolling floor inside the playable area (m). Default 1.6. */
  floorHeight?: number;
  /** Height of the jungle ridges that rise around the valley (m). Default 16. */
  ridgeHeight?: number;
  /** Ruins, objectives, spawn: leveled areas. */
  flats?: readonly FlatRect[];
  /** Terrain margin beyond the playable area on each side (m). Default 60. */
  margin?: number;
  /** Sample spacing (m). Default 2. */
  spacing?: number;
}

/** Distance from (x, z) to a rectangle (0 inside). */
export function rectDistance(x: number, z: number, r: Pick<FlatRect, 'x0' | 'z0' | 'x1' | 'z1'>): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Height of the Veyra jungle valley at mission coordinates (x, z): a gently
 * rolling floor inside the playable rectangle, ridges rising around it (the
 * natural map edge), and leveled rectangles under ruins and objectives.
 * Pure and deterministic for a seed.
 */
export function valleyHeightFunction(options: ValleyOptions): (x: number, z: number) => number {
  const floor = createNoise2D(`${options.seed}:valley:floor`);
  const detail = createNoise2D(`${options.seed}:valley:detail`);
  const ridge = createNoise2D(`${options.seed}:valley:ridge`);
  const floorHeight = options.floorHeight ?? 1.6;
  const ridgeHeight = options.ridgeHeight ?? 16;
  const area = { x0: 0, z0: 0, x1: options.width, z1: options.depth };
  const natural = (x: number, z: number): number => {
    const rolling = fbm(floor, x * 0.03, z * 0.03, { octaves: 3 }) * floorHeight + fbm(detail, x * 0.15, z * 0.15, { octaves: 2 }) * 0.18;
    const outside = rectDistance(x, z, area);
    const rise = smoothstep(2, 38, outside) * ridgeHeight * (0.6 + 0.4 * fbm(ridge, x * 0.02, z * 0.02, { octaves: 3 }));
    return rolling + rise;
  };
  // Flats whose rims touch form one terrace with a common level, so two
  // neighbours never pull the ground to different heights.
  const flats = options.flats ?? [];
  const group = flats.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  for (let i = 0; i < flats.length; i++) {
    for (let j = i + 1; j < flats.length; j++) {
      const a = flats[i]!;
      const b = flats[j]!;
      const gap = Math.hypot(Math.max(a.x0 - b.x1, 0, b.x0 - a.x1), Math.max(a.z0 - b.z1, 0, b.z0 - a.z1));
      if (gap < a.blend + b.blend) group[root(i)] = root(j);
    }
  }
  const terraces = new Map<number, { level: number; members: FlatRect[] }>();
  for (const [i, f] of flats.entries()) {
    const key = root(i);
    const terrace = terraces.get(key) ?? { level: 0, members: [] };
    terrace.members.push(f);
    terraces.set(key, terrace);
  }
  for (const terrace of terraces.values()) {
    terrace.level = terrace.members.reduce((sum, f) => sum + natural((f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2), 0) / terrace.members.length;
  }
  return (x, z) => {
    let height = natural(x, z);
    for (const terrace of terraces.values()) {
      let weight = 0;
      for (const f of terrace.members) weight = Math.max(weight, 1 - smoothstep(0, f.blend, rectDistance(x, z, f)));
      if (weight > 0) height += (terrace.level - height) * weight;
    }
    return height;
  };
}

/** The valley as a height field centered on the playable area, plus a lookup in mission coordinates. */
export interface Valley {
  field: HeightField;
  /** Offset of the field's origin in mission coordinates (its center). */
  centerX: number;
  centerZ: number;
  /** Surface height (exactly the drawn triangles) at mission coordinates. */
  heightAt(x: number, z: number): number;
  /** Lowest / highest surface height under a rectangle (corners, edge midpoints and center). */
  rangeUnder(x0: number, z0: number, x1: number, z1: number): { min: number; max: number };
}

export function buildValley(options: ValleyOptions): Valley {
  const spacing = options.spacing ?? 2;
  const margin = options.margin ?? 60;
  const half = Math.ceil((Math.max(options.width, options.depth) / 2 + margin) / spacing) * spacing;
  const centerX = options.width / 2;
  const centerZ = options.depth / 2;
  const height = valleyHeightFunction(options);
  const field = HeightField.fromFunction(half * 2, Math.round((half * 2) / spacing), (lx, lz) => height(lx + centerX, lz + centerZ));
  const heightAt = (x: number, z: number): number => field.heightAt(x - centerX, z - centerZ);
  return {
    field,
    centerX,
    centerZ,
    heightAt,
    rangeUnder(x0, z0, x1, z1) {
      let min = Infinity;
      let max = -Infinity;
      const steps = Math.max(2, Math.ceil(Math.max(x1 - x0, z1 - z0) / spacing));
      for (let i = 0; i <= steps; i++) {
        for (const [x, z] of [
          [x0 + ((x1 - x0) * i) / steps, z0],
          [x0 + ((x1 - x0) * i) / steps, z1],
          [x0, z0 + ((z1 - z0) * i) / steps],
          [x1, z0 + ((z1 - z0) * i) / steps],
          [(x0 + x1) / 2, (z0 + z1) / 2],
        ] as const) {
          const h = heightAt(x, z);
          if (h < min) min = h;
          if (h > max) max = h;
        }
      }
      return { min, max };
    },
  };
}

/** Leveled areas of the valley: ruins, objectives, spawn and the landing zone beyond the north edge. */
export function jungleFlats(mission: MissionDef): FlatRect[] {
  const flats: FlatRect[] = mission.walls.map((w) => ({ x0: w.x - 1.5, z0: w.z - 1.5, x1: w.x + w.w + 1.5, z1: w.z + w.d + 1.5, blend: 5 }));
  const s = mission.spawn;
  flats.push({ x0: s.x - 5, z0: s.z - 5, x1: s.x + 5, z1: s.z + 5, blend: 6 });
  for (const o of mission.objectives) {
    if ('x' in o) flats.push({ x0: o.x - o.r, z0: o.z - o.r, x1: o.x + o.r, z1: o.z + o.r, blend: 6 });
  }
  const exit = mission.objectives[mission.objectives.length - 1];
  if (exit && 'x' in exit) flats.push({ x0: exit.x - 9, z0: exit.z - 4, x1: exit.x + 7, z1: mission.depth + 9, blend: 6 });
  return flats;
}
