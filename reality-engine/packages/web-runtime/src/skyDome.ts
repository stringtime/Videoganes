/**
 * Pure (engine-free) sky dome: geometry with an explicit direction ↔ UV
 * mapping, the sky color for any view direction (gradient by elevation plus a
 * halo around the sun, a horizon glow toward the sun and a faint glow around
 * the moon), and CPU-generated textures for the cloud layer and the soft
 * sun / moon discs. World axes: +X east, +Y up, +Z north.
 */
import type { Rgb, SkyGradientStop } from './skyGradient.js';
import type { Direction, SkyState } from './dayCycle.js';

const DEG = Math.PI / 180;
const TWO_PI = Math.PI * 2;

/**
 * Unit direction for a dome texture coordinate: u = azimuth / 2π measured
 * from +X toward +Z, v = (elevation + 90°) / 180° (0 = nadir, 1 = zenith).
 */
export function domeDirection(u: number, v: number): Direction {
  const azimuth = u * TWO_PI;
  const elevation = (v - 0.5) * Math.PI;
  const c = Math.cos(elevation);
  return [c * Math.cos(azimuth), Math.sin(elevation), c * Math.sin(azimuth)];
}

export interface DomeGeometry {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/**
 * Unit sphere whose UVs follow `domeDirection` exactly (a seam column is
 * duplicated at u = 1). Seen from inside; the material draws both sides.
 */
export function skyDomeGeometry(azimuthSegments = 48, elevationSegments = 24): DomeGeometry {
  const columns = azimuthSegments + 1;
  const rows = elevationSegments + 1;
  const positions = new Float32Array(columns * rows * 3);
  const uvs = new Float32Array(columns * rows * 2);
  for (let row = 0; row < rows; row++) {
    const v = row / elevationSegments;
    for (let column = 0; column < columns; column++) {
      const u = column / azimuthSegments;
      const [x, y, z] = domeDirection(u, v);
      const i = row * columns + column;
      positions.set([x, y, z], i * 3);
      uvs.set([u, v], i * 2);
    }
  }
  const indices = new Uint32Array(azimuthSegments * elevationSegments * 6);
  let k = 0;
  for (let row = 0; row < elevationSegments; row++) {
    for (let column = 0; column < azimuthSegments; column++) {
      const a = row * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  return { positions, uvs, indices };
}

export interface CloudCapOptions {
  /** Height of the virtual cloud plane above the eye (any unit; only the ratio to `halfSize` matters). */
  height: number;
  /** Half extent of the virtual plane; texture coordinates run 0..1 across it. */
  halfSize: number;
  /** Distance of the cap's vertices from the eye (unit dome = 1). */
  radius: number;
  rings?: number;
  azimuthSegments?: number;
}

/**
 * Cloud layer as a spherical cap: every vertex lies on a sphere around the eye
 * (so the clouds are as far away as the sky and never cover near objects),
 * but its UV is where the view ray meets a flat plane above the eye – the
 * clouds look like a flat layer that shrinks toward the horizon. Rings are
 * spaced evenly on the plane, so they crowd together near the horizon where
 * the projection changes fastest. The outermost ring meets the plane's edge.
 */
export function cloudCapGeometry(options: CloudCapOptions): DomeGeometry {
  const rings = options.rings ?? 24;
  const segments = options.azimuthSegments ?? 48;
  const { height, halfSize, radius } = options;
  const columns = segments + 1;
  const positions = new Float32Array((rings + 1) * columns * 3);
  const uvs = new Float32Array((rings + 1) * columns * 2);
  for (let ring = 0; ring <= rings; ring++) {
    const planeRadius = (halfSize * ring) / rings;
    const length = Math.hypot(planeRadius, height);
    for (let column = 0; column < columns; column++) {
      const azimuth = (column / segments) * TWO_PI;
      const px = planeRadius * Math.cos(azimuth);
      const pz = planeRadius * Math.sin(azimuth);
      const i = ring * columns + column;
      positions.set([(px / length) * radius, (height / length) * radius, (pz / length) * radius], i * 3);
      uvs.set([px / (2 * halfSize) + 0.5, pz / (2 * halfSize) + 0.5], i * 2);
    }
  }
  const indices = new Uint32Array(rings * segments * 6);
  let k = 0;
  for (let ring = 0; ring < rings; ring++) {
    for (let column = 0; column < segments; column++) {
      const a = ring * columns + column;
      const b = a + 1;
      const c = a + columns;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  return { positions, uvs, indices };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Elevation scale (degrees) over which the horizon color gives way to the zenith color. */
const HORIZON_BAND = 11;

/**
 * Sky color by elevation alone (radians): ground below, a narrow horizon band,
 * then quickly the zenith blue – the sky a player sees just above the hills
 * is already blue, not the pale horizon color.
 */
export function skyBaseColor(elevation: number, sky: SkyState): Rgb {
  if (elevation < 0) {
    const t = smoothstep(0, -8 * DEG, elevation);
    return mix(sky.horizon, sky.ground, t);
  }
  const t = 1 - Math.exp(-elevation / (HORIZON_BAND * DEG));
  return mix(sky.horizon, sky.zenith, t);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Lightens `base` toward 255 by `color · amount` ("screen" blend in sRGB). */
function screen(base: Rgb, color: Rgb, amount: number): Rgb {
  const k = Math.min(1, Math.max(0, amount)) / 255;
  return [
    255 - (255 - base[0]) * (1 - color[0] * k),
    255 - (255 - base[1]) * (1 - color[1] * k),
    255 - (255 - base[2]) * (1 - color[2] * k),
  ];
}

const MOON_GLOW: Rgb = [150, 170, 220];

/** Sky color (sRGB 0..255) seen along a unit direction. */
export function skyColorToward(direction: Direction, sky: SkyState, sun: Direction, moon: Direction): Rgb {
  const elevation = Math.asin(Math.max(-1, Math.min(1, direction[1])));
  let color = skyBaseColor(elevation, sky);

  // Halo around the sun: a tight core and a wide aureole.
  const toSun = direction[0] * sun[0] + direction[1] * sun[1] + direction[2] * sun[2];
  const halo = 0.85 * Math.exp((toSun - 1) * 90) + 0.35 * Math.exp((toSun - 1) * 7);
  // Horizon glow on the sun's side (sunrise / sunset), fading upward.
  const horizontal = Math.hypot(direction[0], direction[2]) * Math.hypot(sun[0], sun[2]);
  const sameSide = horizontal > 1e-6 ? (direction[0] * sun[0] + direction[2] * sun[2]) / horizontal : 0;
  const band = Math.exp(-Math.max(0, elevation) / (9 * DEG)) * smoothstep(-6 * DEG, 0, elevation);
  const horizonGlow = band * ((sameSide + 1) / 2) ** 3;
  color = screen(color, sky.glow, sky.glowStrength * halo + sky.horizonGlow * horizonGlow);

  // Faint glow around the moon, only where the sky is dark.
  const toMoon = direction[0] * moon[0] + direction[1] * moon[1] + direction[2] * moon[2];
  const darkness = 1 - Math.min(1, (0.2126 * sky.zenith[0] + 0.7152 * sky.zenith[1] + 0.0722 * sky.zenith[2]) / 60);
  if (darkness > 0) color = screen(color, MOON_GLOW, darkness * 0.35 * Math.exp((toMoon - 1) * 40));
  return color;
}

/**
 * Paints the dome texture (RGBA8, sRGB). Row 0 is v = 0 (nadir), as a raw
 * texture uploaded without flipping expects.
 */
export function paintSkyDome(target: Uint8Array, width: number, height: number, sky: SkyState, sun: Direction, moon: Direction): void {
  if (target.length < width * height * 4) throw new Error('Sky dome target too small');
  for (let row = 0; row < height; row++) {
    const v = (row + 0.5) / height;
    for (let column = 0; column < width; column++) {
      const u = (column + 0.5) / width;
      const [r, g, b] = skyColorToward(domeDirection(u, v), sky, sun, moon);
      const o = (row * width + column) * 4;
      target[o] = Math.round(r);
      target[o + 1] = Math.round(g);
      target[o + 2] = Math.round(b);
      target[o + 3] = 255;
    }
  }
}

/** Gradient stops sampling `skyBaseColor`, for the elevation-only environment cube. */
export function environmentStops(sky: SkyState): SkyGradientStop[] {
  return [-90, -8, -3, 0, 2, 5, 9, 14, 20, 30, 45, 65, 90].map((degrees) => ({
    elevation: degrees * DEG,
    color: skyBaseColor(degrees * DEG, sky),
  }));
}

/** Same hash family as the world generators: integer lattice → [0, 1). */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise on a lattice that repeats every `period` cells (so the texture tiles). */
function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = (n: number): number => ((n % period) + period) % period;
  const a = hash(wrap(x0), wrap(y0), seed);
  const b = hash(wrap(x0 + 1), wrap(y0), seed);
  const c = hash(wrap(x0), wrap(y0 + 1), seed);
  const d = hash(wrap(x0 + 1), wrap(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export interface CloudTextureOptions {
  seed?: number;
  /** Share of the sky that stays clear, 0..1 (higher = fewer clouds). Default 0.52. */
  clearSky?: number;
  /** Lattice cells across the texture for the largest cloud shapes. Default 4. */
  baseCells?: number;
  octaves?: number;
}

/**
 * Tileable cloud texture (RGBA8): fractal value noise, alpha from a coverage
 * threshold, thicker parts slightly darker (cloud bases seen from below).
 */
export function cloudTexture(size: number, options: CloudTextureOptions = {}): Uint8Array {
  const seed = options.seed ?? 1;
  const clear = options.clearSky ?? 0.52;
  const baseCells = options.baseCells ?? 4;
  const octaves = options.octaves ?? 5;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let value = 0;
      let amplitude = 0.5;
      let total = 0;
      let cells = baseCells;
      for (let o = 0; o < octaves; o++) {
        value += amplitude * periodicNoise((x / size) * cells, (y / size) * cells, cells, seed + o * 101);
        total += amplitude;
        amplitude *= 0.5;
        cells *= 2;
      }
      const n = value / total;
      const alpha = smoothstep(clear, clear + 0.2, n);
      const shade = 1 - 0.3 * smoothstep(clear + 0.08, clear + 0.4, n);
      const o = (y * size + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(255 * shade);
      data[o + 3] = Math.round(255 * alpha);
    }
  }
  return data;
}

/**
 * Round alpha mask (RGBA8, white): opaque inside `inner`, fading to zero at
 * `outer` (radii in texture units, 0.5 = edge). Used for the soft sun / moon
 * discs and for fading the cloud layer out toward the horizon.
 */
export function radialFadeTexture(size: number, inner: number, outer: number): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5);
      const o = (y * size + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(255 * (1 - smoothstep(inner, outer, r)));
    }
  }
  return data;
}
