/**
 * Pure (engine-free) model of the day: where sun and moon stand at a time of
 * day, and what the sky, fog and lights look like for a sun elevation.
 * World axes: +X east, +Y up, +Z north.
 */
import { parseHexColor, type Rgb } from './skyGradient.js';

const DEG = Math.PI / 180;

export type Direction = readonly [number, number, number];

export interface SolarOptions {
  /** Geographic latitude in degrees (north positive). Default 48 (central Europe). */
  latitude?: number;
  /** Solar declination in degrees: +23.4 midsummer, 0 equinox, −23.4 midwinter. Default 12 (May / August). */
  declination?: number;
}

/**
 * Unit vector toward a body on the celestial sphere at an hour angle
 * (0 = due south at its highest, negative = east / before culmination).
 */
function towardBody(hourAngle: number, declination: number, latitude: number): Direction {
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north = Math.cos(latitude) * Math.sin(declination) - Math.sin(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const up = Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return [east, up, north];
}

/** Unit vector from the ground toward the sun at a local solar time (hours). */
export function sunDirection(hours: number, options: SolarOptions = {}): Direction {
  const latitude = (options.latitude ?? 48) * DEG;
  const declination = (options.declination ?? 12) * DEG;
  return towardBody((hours - 12) * 15 * DEG, declination, latitude);
}

/** Unit vector toward a full moon: opposite the sun in hour angle and declination. */
export function moonDirection(hours: number, options: SolarOptions = {}): Direction {
  const latitude = (options.latitude ?? 48) * DEG;
  const declination = -(options.declination ?? 12) * DEG;
  return towardBody((hours - 24) * 15 * DEG, declination, latitude);
}

/** Elevation above the horizon in degrees of a unit direction. */
export function elevationDegrees(direction: Direction): number {
  return Math.asin(Math.max(-1, Math.min(1, direction[1]))) / DEG;
}

/** What the sky and the ambient light look like for one sun elevation. */
export interface SkyState {
  /** sRGB 0..255. */
  zenith: Rgb;
  horizon: Rgb;
  ground: Rgb;
  /** Hemispheric fill light. */
  ambientColor: Rgb;
  ambientIntensity: number;
  fogDensity: number;
}

interface SkyKey {
  elevation: number;
  zenith: string;
  horizon: string;
  ground: string;
  ambient: string;
  ambientIntensity: number;
  fogDensity: number;
}

/** Keyframes by sun elevation (degrees). Night keeps a moonlit blue so the world stays playable. */
const SKY_KEYS: readonly SkyKey[] = [
  { elevation: -18, zenith: '#070b1a', horizon: '#18213a', ground: '#0c0e14', ambient: '#4a5d8f', ambientIntensity: 0.32, fogDensity: 0.006 },
  { elevation: -8, zenith: '#142048', horizon: '#3e4672', ground: '#1c1d26', ambient: '#56679a', ambientIntensity: 0.34, fogDensity: 0.0055 },
  { elevation: -2, zenith: '#2c4682', horizon: '#c07a6a', ground: '#3a3432', ambient: '#8a86a8', ambientIntensity: 0.4, fogDensity: 0.005 },
  { elevation: 3, zenith: '#3d63a8', horizon: '#eda46e', ground: '#544a40', ambient: '#c8a88e', ambientIntensity: 0.46, fogDensity: 0.0048 },
  { elevation: 12, zenith: '#4274bf', horizon: '#e9d2b4', ground: '#635f52', ambient: '#a9bfd8', ambientIntensity: 0.52, fogDensity: 0.0046 },
  { elevation: 25, zenith: '#3f78c4', horizon: '#c9dcec', ground: '#6b6a5a', ambient: '#84aad8', ambientIntensity: 0.55, fogDensity: 0.0045 },
];

const PARSED = SKY_KEYS.map((k) => ({
  ...k,
  zenithRgb: parseHexColor(k.zenith),
  horizonRgb: parseHexColor(k.horizon),
  groundRgb: parseHexColor(k.ground),
  ambientRgb: parseHexColor(k.ambient),
}));

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Sky colors, fog and fill light for a sun elevation in degrees (interpolated between keyframes). */
export function skyStateForSun(elevation: number): SkyState {
  const first = PARSED[0]!;
  const last = PARSED[PARSED.length - 1]!;
  let a = first;
  let b = first;
  let t = 0;
  if (elevation >= last.elevation) {
    a = b = last;
  } else if (elevation > first.elevation) {
    const i = PARSED.findIndex((k) => k.elevation >= elevation);
    a = PARSED[i - 1]!;
    b = PARSED[i]!;
    t = (elevation - a.elevation) / (b.elevation - a.elevation);
  }
  return {
    zenith: mixRgb(a.zenithRgb, b.zenithRgb, t),
    horizon: mixRgb(a.horizonRgb, b.horizonRgb, t),
    ground: mixRgb(a.groundRgb, b.groundRgb, t),
    ambientColor: mixRgb(a.ambientRgb, b.ambientRgb, t),
    ambientIntensity: a.ambientIntensity + (b.ambientIntensity - a.ambientIntensity) * t,
    fogDensity: a.fogDensity + (b.fogDensity - a.fogDensity) * t,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** The one directional light (shadow source): the sun by day, the moon by night. */
export interface CelestialLight {
  body: 'sun' | 'moon';
  /** Direction the light travels (from the body toward the ground). */
  direction: Direction;
  /** sRGB 0..255. */
  color: Rgb;
  intensity: number;
}

export const SUN_NOON_INTENSITY = 2.6;
export const MOON_INTENSITY = 0.35;

/**
 * Sun light fades out between 10° and −2° elevation and turns orange near the
 * horizon; the moon light fades in as the sun sinks from −2° to −10°. Both are
 * zero at −2°, so switching the light's direction there never pops.
 */
export function celestialLight(sun: Direction, moon: Direction): CelestialLight {
  const sunElevation = elevationDegrees(sun);
  const sunIntensity = SUN_NOON_INTENSITY * smoothstep(-2, 10, sunElevation);
  const moonIntensity = MOON_INTENSITY * smoothstep(-2, -10, sunElevation) * smoothstep(-2, 8, elevationDegrees(moon));
  if (sunIntensity >= moonIntensity) {
    const warm = 1 - smoothstep(0, 20, sunElevation);
    return {
      body: 'sun',
      direction: [-sun[0], -sun[1], -sun[2]],
      color: mixRgb(parseHexColor('#fff3e0'), parseHexColor('#ff9a52'), warm),
      intensity: sunIntensity,
    };
  }
  return { body: 'moon', direction: [-moon[0], -moon[1], -moon[2]], color: parseHexColor('#a9bcff'), intensity: moonIntensity };
}

/** Everything the renderer needs for a time of day. */
export interface DayLighting {
  hours: number;
  sun: Direction;
  moon: Direction;
  sunElevation: number;
  sky: SkyState;
  light: CelestialLight;
}

export function dayLightingAt(hours: number, options: SolarOptions = {}): DayLighting {
  const sun = sunDirection(hours, options);
  const moon = moonDirection(hours, options);
  const sunElevation = elevationDegrees(sun);
  return { hours, sun, moon, sunElevation, sky: skyStateForSun(sunElevation), light: celestialLight(sun, moon) };
}

/** Largest sRGB channel difference between two skies (0..255): drives the throttled sky rebuilds. */
export function skyDifference(a: SkyState, b: SkyState): number {
  let max = 0;
  for (const key of ['zenith', 'horizon', 'ground'] as const) {
    for (let k = 0; k < 3; k++) max = Math.max(max, Math.abs(a[key][k]! - b[key][k]!));
  }
  return max;
}
