/**
 * Pure (engine-free) description of the static daylight sky.
 *
 * The same gradient feeds both the visible sky dome and the environment cube
 * used for image-based lighting, so reflections always match the sky.
 */

export type Rgb = readonly [number, number, number];

export interface SkyGradientStop {
  /** Elevation above the horizon in radians, -PI/2 (nadir) .. PI/2 (zenith). */
  elevation: number;
  /** sRGB color, 0..255 per channel. */
  color: Rgb;
}

export interface SkyColors {
  zenith: string;
  horizon: string;
  ground: string;
}

const DEG = Math.PI / 180;

/** Parses `#rrggbb` into an sRGB triple (0..255). */
export function parseHexColor(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) throw new Error(`Invalid hex color: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** Sorted gradient stops: ground below the horizon band, zenith blue above it. */
export function skyGradientStops(colors: SkyColors): SkyGradientStop[] {
  const zenith = parseHexColor(colors.zenith);
  const horizon = parseHexColor(colors.horizon);
  const ground = parseHexColor(colors.ground);
  return [
    { elevation: -90 * DEG, color: ground },
    { elevation: -10 * DEG, color: ground },
    { elevation: 0, color: horizon },
    { elevation: 14 * DEG, color: horizon },
    { elevation: 90 * DEG, color: zenith },
  ];
}

/** sRGB color of the sky at an elevation (linear interpolation in sRGB, like a canvas gradient). */
export function skyColorAt(stops: readonly SkyGradientStop[], elevation: number): Rgb {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) throw new Error('Sky gradient needs at least one stop');
  if (elevation <= first.elevation) return first.color;
  if (elevation >= last.elevation) return last.color;
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i]!;
    if (elevation <= b.elevation) {
      const a = stops[i - 1]!;
      const span = b.elevation - a.elevation;
      const t = span > 0 ? (elevation - a.elevation) / span : 1;
      return [
        a.color[0] + (b.color[0] - a.color[0]) * t,
        a.color[1] + (b.color[1] - a.color[1]) * t,
        a.color[2] + (b.color[2] - a.color[2]) * t,
      ];
    }
  }
  return last.color;
}

/**
 * Cube face order used by Babylon.js raw cube textures: +X, -X, +Y, -Y, +Z, -Z.
 * For the side faces texel row 0 is the top (+Y); only the vertical component
 * of the direction matters for a sky that varies with elevation alone.
 */
export const CUBE_FACE_COUNT = 6;

function directionY(face: number, u: number, v: number): number {
  const length = Math.hypot(1, u, v);
  if (face === 2) return 1 / length; // +Y
  if (face === 3) return -1 / length; // -Y
  return -v / length; // side faces: v grows downwards
}

/**
 * Builds the six RGBA8 (sRGB) faces of an environment cube map for the sky.
 * Deterministic, no GPU involved.
 */
export function buildSkyCubeFaces(stops: readonly SkyGradientStop[], size: number): Uint8Array[] {
  if (!Number.isInteger(size) || size < 1) throw new Error(`Invalid cube size: ${size}`);
  const faces: Uint8Array[] = [];
  for (let face = 0; face < CUBE_FACE_COUNT; face++) {
    const data = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++) {
      const v = ((row + 0.5) / size) * 2 - 1;
      for (let column = 0; column < size; column++) {
        const u = ((column + 0.5) / size) * 2 - 1;
        const elevation = Math.asin(Math.max(-1, Math.min(1, directionY(face, u, v))));
        const color = skyColorAt(stops, elevation);
        const offset = (row * size + column) * 4;
        data[offset] = Math.round(color[0]);
        data[offset + 1] = Math.round(color[1]);
        data[offset + 2] = Math.round(color[2]);
        data[offset + 3] = 255;
      }
    }
    faces.push(data);
  }
  return faces;
}

/** Elevation of a sky-dome texture row, for a sphere whose UV v runs linearly from nadir (0) to zenith (1). */
export function domeRowElevation(row: number, rows: number): number {
  const v = 1 - (row + 0.5) / rows; // canvas row 0 is the top of the texture = zenith
  return (v - 0.5) * Math.PI;
}
