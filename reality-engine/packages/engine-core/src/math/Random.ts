/**
 * Seeded, reproducible pseudo random numbers (mulberry32).
 *
 * Every procedural system must draw from a `Random` derived from the world
 * seed, never from Math.random(), so that worlds are reproducible.
 * `fork(label)` creates independent, stable sub-streams per subsystem, so adding
 * a draw in one generator never shifts the results of another.
 */

/** 32-bit FNV-1a hash of a string. */
export function hashString(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export type Seed = number | string;

export class Random {
  private state: number;
  readonly seed: number;

  constructor(seed: Seed) {
    this.seed = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
    this.state = this.seed;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Uniform integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number {
    if (maxExclusive <= min) throw new RangeError(`int(): empty range [${min}, ${maxExclusive})`);
    return min + Math.floor(this.next() * (maxExclusive - min));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick(): empty array');
    return items[this.int(0, items.length)]!;
  }

  /** Independent deterministic stream derived from this seed and a label. */
  fork(label: string): Random {
    return new Random(hashString(`${this.seed}:${label}`));
  }
}
