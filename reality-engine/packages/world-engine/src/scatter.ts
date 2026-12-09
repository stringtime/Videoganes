import { Random, type Seed } from '@reality/engine-core';

export interface ScatterOptions {
  seed: Seed;
  /** Points are generated in [-halfSize, halfSize]² on the XZ plane. */
  halfSize: number;
  /** Edge length of a grid cell; at most one point per cell. */
  cellSize: number;
  /** 0 = cell centres, 1 = anywhere in the cell. Default 0.8. */
  jitter?: number;
}

export interface ScatterPoint {
  x: number;
  z: number;
  /** Uniform random value in [0, 1) for this point (variant, size, …). */
  u: number;
  /** Second independent random value in [0, 1). */
  v: number;
}

/**
 * Jittered-grid scattering: one candidate per cell, kept with probability
 * `density(x, z)` (0..1). Every cell draws from its own seeded stream, so a
 * cell's result does not depend on any other cell – a later chunked/streamed
 * world gets exactly the same points as this whole-world pass.
 */
export function scatterPoints(options: ScatterOptions, density: (x: number, z: number) => number): ScatterPoint[] {
  const { halfSize, cellSize } = options;
  if (!(cellSize > 0)) throw new RangeError(`cellSize must be > 0, got ${cellSize}`);
  const jitter = options.jitter ?? 0.8;
  const cells = Math.floor((2 * halfSize) / cellSize);
  const points: ScatterPoint[] = [];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const rng = new Random(`${String(options.seed)}:${column}:${row}`);
      const x = -halfSize + (column + 0.5 + (rng.next() - 0.5) * jitter) * cellSize;
      const z = -halfSize + (row + 0.5 + (rng.next() - 0.5) * jitter) * cellSize;
      const keep = rng.next();
      const u = rng.next();
      const v = rng.next();
      if (keep < density(x, z)) points.push({ x, z, u, v });
    }
  }
  return points;
}
