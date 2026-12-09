import { Random, type Seed } from '@reality/engine-core';

/**
 * Seeded 2D gradient noise (Perlin-style) and fractal sums of it.
 *
 * Only +, -, *, floor and table lookups are used – no Math.sin/hypot, whose
 * results may differ between JavaScript engines – so client and a future
 * Node.js server compute bit-identical heights from the same seed.
 */
export interface Noise2D {
  /** Gradient noise in roughly [-1, 1]; 0 at integer lattice points. */
  sample(x: number, y: number): number;
}

// 8 gradient directions (unnormalized diagonals keep the range near [-1, 1]).
const GRAD_X = [1, -1, 1, -1, 1, -1, 0, 0];
const GRAD_Y = [1, 1, -1, -1, 0, 0, 1, -1];

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

export function createNoise2D(seed: Seed): Noise2D {
  const rng = new Random(seed);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = rng.int(0, i + 1);
    const tmp = base[i]!;
    base[i] = base[j]!;
    base[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255]!;

  const grad = (hash: number, dx: number, dy: number): number => {
    const g = hash & 7;
    return GRAD_X[g]! * dx + GRAD_Y[g]! * dy;
  };

  return {
    sample(x: number, y: number): number {
      const fx = Math.floor(x);
      const fy = Math.floor(y);
      const xi = fx & 255;
      const yi = fy & 255;
      const dx = x - fx;
      const dy = y - fy;
      const aa = perm[perm[xi]! + yi]!;
      const ab = perm[perm[xi]! + yi + 1]!;
      const ba = perm[perm[xi + 1]! + yi]!;
      const bb = perm[perm[xi + 1]! + yi + 1]!;
      const u = fade(dx);
      const v = fade(dy);
      const x1 = grad(aa, dx, dy) + (grad(ba, dx - 1, dy) - grad(aa, dx, dy)) * u;
      const x2 = grad(ab, dx, dy - 1) + (grad(bb, dx - 1, dy - 1) - grad(ab, dx, dy - 1)) * u;
      return (x1 + (x2 - x1) * v) * 0.7;
    },
  };
}

export interface FractalOptions {
  octaves: number;
  /** Frequency multiplier per octave (default 2). */
  lacunarity?: number;
  /** Amplitude multiplier per octave (default 0.5). */
  gain?: number;
}

/** Fractal Brownian motion: sum of octaves, normalized to roughly [-1, 1]. */
export function fbm(noise: Noise2D, x: number, y: number, options: FractalOptions): number {
  const lacunarity = options.lacunarity ?? 2;
  const gain = options.gain ?? 0.5;
  let sum = 0;
  let amplitude = 1;
  let norm = 0;
  let frequency = 1;
  for (let i = 0; i < options.octaves; i++) {
    // Offset each octave so lattice zeros do not line up.
    sum += noise.sample(x * frequency + i * 17.31, y * frequency - i * 9.73) * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Hermite smoothstep, 0 below edge0, 1 above edge1. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
