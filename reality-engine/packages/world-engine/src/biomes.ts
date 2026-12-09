import type { Seed } from '@reality/engine-core';
import { createNoise2D, fbm, smoothstep, type HeightField, type Noise2D } from '@reality/terrain-engine';

export type Biome = 'meadow' | 'forest' | 'highland';

/** Share of each biome at a point; the three always add up to 1. */
export interface BiomeWeights {
  meadow: number;
  forest: number;
  highland: number;
}

export interface BiomeOptions {
  seed: Seed;
  /** Pure meadow within this distance of the origin (settlement clearing). */
  clearingRadius: number;
  /** Forest ramps up over this distance beyond the clearing. */
  clearingFade: number;
  /** Highland begins / is complete at these (noise-shifted) heights in meters. */
  highlandStart: number;
  highlandFull: number;
  /** Rocky patches below the highland: noise threshold where they begin / are complete. */
  rockyStart: number;
  rockyFull: number;
  /** Further meadow clearings (settlements), faded over `clearingFade` / 2. */
  clearings?: readonly { x: number; z: number; radius: number }[];
}

export const DEFAULT_BIOMES: Omit<BiomeOptions, 'seed'> = Object.freeze({
  clearingRadius: 28,
  clearingFade: 25,
  highlandStart: 9,
  highlandFull: 18,
  rockyStart: 0.02,
  rockyFull: 0.2,
});

/**
 * Where the world is meadow, forest or rocky highland – one map that trees,
 * ground cover, boulders and the ground color all read, so they agree.
 * Highland follows altitude (with a noisy border) and also forms rocky patches
 * on lower hills; forest grows in patches from low-frequency noise; meadow is
 * the rest. Clearings (spawn, settlements) are always meadow. Deterministic
 * for a seed and the terrain.
 */
export class BiomeMap {
  readonly options: BiomeOptions;
  private readonly forestNoise: Noise2D;
  private readonly highlandNoise: Noise2D;
  private readonly rockyNoise: Noise2D;

  constructor(
    private readonly terrain: HeightField,
    options: Partial<Omit<BiomeOptions, 'seed'>> & { seed: Seed },
  ) {
    this.options = { ...DEFAULT_BIOMES, ...options };
    // Same noise key the forest used before biomes existed: forests stay where they were.
    this.forestNoise = createNoise2D(`${String(this.options.seed)}:vegetation:forest`);
    this.highlandNoise = createNoise2D(`${String(this.options.seed)}:biomes:highland`);
    this.rockyNoise = createNoise2D(`${String(this.options.seed)}:biomes:rocky`);
  }

  at(x: number, z: number): BiomeWeights {
    const o = this.options;
    const distance = Math.sqrt(x * x + z * z);
    let outside = smoothstep(o.clearingRadius, o.clearingRadius + o.clearingFade, distance);
    for (const c of o.clearings ?? []) {
      outside *= smoothstep(c.radius, c.radius + o.clearingFade / 2, Math.hypot(x - c.x, z - c.z));
    }
    const height = this.terrain.heightAt(x, z);
    const altitude = smoothstep(o.highlandStart, o.highlandFull, height + 4 * fbm(this.highlandNoise, x * 0.02, z * 0.02, { octaves: 2 }));
    // Rocky patches prefer higher ground: none in deep hollows, full from 2 m up.
    const rocky = smoothstep(o.rockyStart, o.rockyFull, fbm(this.rockyNoise, x * 0.011, z * 0.011, { octaves: 2 })) * smoothstep(-4, 2, height);
    const highland = Math.max(altitude, rocky) * outside;
    const patches = smoothstep(-0.15, 0.25, fbm(this.forestNoise, x * 0.012, z * 0.012, { octaves: 3 }));
    const forest = patches * outside * (1 - highland);
    return { meadow: 1 - highland - forest, forest, highland };
  }

  /** The biome with the largest share at (x, z). */
  dominant(x: number, z: number): Biome {
    const w = this.at(x, z);
    if (w.forest >= w.meadow && w.forest >= w.highland) return 'forest';
    return w.highland > w.meadow ? 'highland' : 'meadow';
  }
}
