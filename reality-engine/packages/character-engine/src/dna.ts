import { Random, type Seed } from '@reality/engine-core';

export type HairStyle = 'short' | 'long' | 'bald';
export type Sleeves = 'short' | 'long';

/**
 * Everything that makes one character look different from another. Plain
 * data (JSON-safe), so it can be saved on the server, sent over the network
 * and later be proposed by tools – the body is always rebuilt from it.
 */
export interface CharacterDna {
  version: 1;
  /** Body height in meters (soles to top of the head). */
  height: number;
  /** Width factor of torso, hips and limbs (slim < 1 < stocky). */
  build: number;
  /** Head size factor. */
  headScale: number;
  /** Leg length factor relative to the torso. */
  legRatio: number;
  hairStyle: HairStyle;
  sleeves: Sleeves;
  /** Colors as `#rrggbb`. */
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  shoes: string;
}

export const DNA_LIMITS = {
  height: [1.55, 1.98],
  build: [0.85, 1.2],
  headScale: [0.9, 1.1],
  legRatio: [0.94, 1.06],
} as const;

const SKIN = ['#f1c9a5', '#e0ac85', '#c68863', '#a26a47', '#7a4b31', '#5a3824'];
const HAIR = ['#1c1410', '#3b2414', '#6b4423', '#a0703c', '#d9b26f', '#8c8c8c', '#b1361e'];
const SHIRT = ['#2f6fd6', '#c0392b', '#2e8b57', '#d4a017', '#6c3fa0', '#e67e22', '#ecf0f1', '#34495e'];
const PANTS = ['#2c3e50', '#3d2b1f', '#4b5320', '#1f1f24', '#5d6d7e', '#6e4b2a'];
const SHOES = ['#2b1d14', '#111111', '#5c3a21', '#7f8c8d'];

/** Deterministic DNA for a seed: the same seed always gives the same character. */
export function dnaFromSeed(seed: Seed): CharacterDna {
  const random = new Random(seed).fork('character-dna');
  const between = (range: readonly [number, number]): number => {
    // Average of two draws: middle values are more common than extremes.
    const t = (random.next() + random.next()) / 2;
    return range[0] + (range[1] - range[0]) * t;
  };
  return {
    version: 1,
    height: round(between(DNA_LIMITS.height), 3),
    build: round(between(DNA_LIMITS.build), 3),
    headScale: round(between(DNA_LIMITS.headScale), 3),
    legRatio: round(between(DNA_LIMITS.legRatio), 3),
    hairStyle: random.pick<HairStyle>(['short', 'short', 'long', 'long', 'bald']),
    sleeves: random.pick<Sleeves>(['short', 'long']),
    skin: random.pick(SKIN),
    hair: random.pick(HAIR),
    shirt: random.pick(SHIRT),
    pants: random.pick(PANTS),
    shoes: random.pick(SHOES),
  };
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Checks and normalizes untrusted DNA (from storage, network or a tool):
 * unknown fields are dropped, numbers are clamped to the limits, invalid
 * colors or styles are rejected.
 */
export function parseDna(input: unknown): CharacterDna {
  if (typeof input !== 'object' || input === null) throw new Error('DNA must be an object');
  const o = input as Record<string, unknown>;
  if (o.version !== 1) throw new Error(`Unsupported DNA version: ${String(o.version)}`);
  const num = (key: keyof typeof DNA_LIMITS): number => {
    const v = o[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`DNA.${key} must be a finite number`);
    const [min, max] = DNA_LIMITS[key];
    return Math.min(max, Math.max(min, v));
  };
  const color = (key: string): string => {
    const v = o[key];
    if (typeof v !== 'string' || !HEX.test(v)) throw new Error(`DNA.${key} must be a #rrggbb color`);
    return v.toLowerCase();
  };
  const oneOf = <T extends string>(key: string, values: readonly T[]): T => {
    const v = o[key];
    if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new Error(`DNA.${key} must be one of ${values.join(', ')}`);
    return v as T;
  };
  return {
    version: 1,
    height: num('height'),
    build: num('build'),
    headScale: num('headScale'),
    legRatio: num('legRatio'),
    hairStyle: oneOf<HairStyle>('hairStyle', ['short', 'long', 'bald']),
    sleeves: oneOf<Sleeves>('sleeves', ['short', 'long']),
    skin: color('skin'),
    hair: color('hair'),
    shirt: color('shirt'),
    pants: color('pants'),
    shoes: color('shoes'),
  };
}
