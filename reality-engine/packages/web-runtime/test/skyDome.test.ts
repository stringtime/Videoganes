import { describe, expect, it } from 'vitest';
import {
  cloudCapGeometry,
  cloudTexture,
  domeDirection,
  environmentStops,
  paintSkyDome,
  radialFadeTexture,
  skyBaseColor,
  skyColorToward,
  skyDomeGeometry,
} from '../src/skyDome.js';
import { dayLightingAt, skyStateForSun, sunDirection, type Direction } from '../src/dayCycle.js';

const DEG = Math.PI / 180;
const noon = skyStateForSun(50);
const up: Direction = [0, 1, 0];
const down: Direction = [0, -1, 0];

function toward(azimuthDeg: number, elevationDeg: number): Direction {
  return domeDirection(azimuthDeg / 360, (elevationDeg + 90) / 180);
}

describe('dome mapping', () => {
  it('u runs from +X toward +Z, v from nadir to zenith', () => {
    const east = domeDirection(0, 0.5);
    expect(east[0]).toBeCloseTo(1, 12);
    const north = domeDirection(0.25, 0.5);
    expect(north[2]).toBeCloseTo(1, 12);
    expect(domeDirection(0.3, 1)[1]).toBeCloseTo(1, 12);
    expect(domeDirection(0.3, 0)[1]).toBeCloseTo(-1, 12);
  });

  it('geometry vertices lie on the unit sphere along their own UV direction', () => {
    const g = skyDomeGeometry(12, 6);
    expect(g.positions.length / 3).toBe(13 * 7);
    expect(g.indices.length).toBe(12 * 6 * 6);
    for (let i = 0; i < g.positions.length / 3; i++) {
      const d = domeDirection(g.uvs[i * 2]!, g.uvs[i * 2 + 1]!);
      expect(g.positions[i * 3]).toBeCloseTo(d[0], 6);
      expect(g.positions[i * 3 + 1]).toBeCloseTo(d[1], 6);
      expect(g.positions[i * 3 + 2]).toBeCloseTo(d[2], 6);
    }
    expect(Math.max(...g.indices)).toBe(13 * 7 - 1);
  });
});

describe('cloud cap', () => {
  it('vertices lie on the sphere; their UV is where the view ray meets the virtual plane', () => {
    const height = 0.06;
    const halfSize = 1;
    const g = cloudCapGeometry({ height, halfSize, radius: 0.99, rings: 8, azimuthSegments: 16 });
    for (let i = 0; i < g.positions.length / 3; i++) {
      const [x, y, z] = [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!];
      expect(Math.hypot(x, y, z)).toBeCloseTo(0.99, 5);
      // Extend the ray to the plane y = height.
      const t = height / y;
      expect(g.uvs[i * 2]).toBeCloseTo((x * t) / (2 * halfSize) + 0.5, 5);
      expect(g.uvs[i * 2 + 1]).toBeCloseTo((z * t) / (2 * halfSize) + 0.5, 5);
    }
    // The outer ring reaches down to atan(height / halfSize) above the horizon.
    const lowest = Math.min(...Array.from({ length: g.positions.length / 3 }, (_, i) => g.positions[i * 3 + 1]! / 0.99));
    expect(Math.asin(lowest)).toBeCloseTo(Math.atan2(height, halfSize), 5);
  });
});

describe('sky color', () => {
  it('is already clearly blue 20° above the horizon at midday', () => {
    const [r, g, b] = skyBaseColor(20 * DEG, noon);
    expect(b).toBeGreaterThan(r + 70);
    expect(b).toBeGreaterThan(g + 25);
  });

  it('horizon matches the fog color; the ground side turns to the ground color', () => {
    expect(skyBaseColor(0, noon)).toEqual(noon.horizon);
    const below = skyBaseColor(-30 * DEG, noon);
    below.forEach((c, i) => expect(c).toBeCloseTo(noon.ground[i]!, 9));
  });

  it('is brighter toward the sun than away from it', () => {
    const sun = sunDirection(9);
    const near = skyColorToward(sun, noon, sun, down);
    const away = skyColorToward([-sun[0], sun[1], -sun[2]], noon, sun, down);
    const sum = (c: readonly number[]): number => c[0]! + c[1]! + c[2]!;
    expect(sum(near)).toBeGreaterThan(sum(away) + 100);
  });

  it('at sunset the horizon glows warm on the sun side only', () => {
    const sunset = dayLightingAt(19);
    const sun = sunset.sun;
    const azimuth = Math.atan2(sun[2], sun[0]) / DEG;
    const west = skyColorToward(toward(azimuth, 3), sunset.sky, sun, sunset.moon);
    const east = skyColorToward(toward(azimuth + 180, 3), sunset.sky, sun, sunset.moon);
    expect(west[0]).toBeGreaterThan(east[0] + 30);
    expect(west[0]).toBeGreaterThan(west[2]);
  });

  it('paints a deterministic dome texture with the zenith on the last row', () => {
    const w = 16;
    const h = 8;
    const a = new Uint8Array(w * h * 4);
    const b = new Uint8Array(w * h * 4);
    paintSkyDome(a, w, h, noon, down, up);
    paintSkyDome(b, w, h, noon, down, up);
    expect(a).toEqual(b);
    // Sun and moon below: the top row is the plain zenith gradient (blue), the bottom row ground.
    const top = (h - 1) * w * 4;
    expect(a[top + 2]!).toBeGreaterThan(a[top]! + 80);
    expect(a[3]).toBe(255);
    expect(() => paintSkyDome(new Uint8Array(4), w, h, noon, down, up)).toThrow();
  });

  it('environment stops follow the dome gradient', () => {
    for (const stop of environmentStops(noon)) expect(stop.color).toEqual(skyBaseColor(stop.elevation, noon));
  });
});

describe('textures', () => {
  it('cloud texture tiles seamlessly and leaves part of the sky clear', () => {
    const size = 64;
    const data = cloudTexture(size, { seed: 3 });
    const alpha = (x: number, y: number): number => data[(y * size + x) * 4 + 3]!;
    let clear = 0;
    let covered = 0;
    for (let i = 0; i < size * size; i++) {
      const a = data[i * 4 + 3]!;
      if (a === 0) clear++;
      if (a > 200) covered++;
    }
    expect(clear / (size * size)).toBeGreaterThan(0.2);
    expect(covered / (size * size)).toBeGreaterThan(0.05);
    // Neighbors across the wrap-around edge differ no more than neighbors inside.
    let edge = 0;
    let inside = 0;
    for (let y = 0; y < size; y++) {
      edge = Math.max(edge, Math.abs(alpha(size - 1, y) - alpha(0, y)));
      inside = Math.max(inside, Math.abs(alpha(size / 2, y) - alpha(size / 2 + 1, y)));
    }
    expect(edge).toBeLessThanOrEqual(inside + 40);
    expect(cloudTexture(size, { seed: 3 })).toEqual(data);
    expect(cloudTexture(size, { seed: 4 })).not.toEqual(data);
  });

  it('radial fade is opaque in the middle and clear at the edge', () => {
    const size = 32;
    const data = radialFadeTexture(size, 0.3, 0.5);
    expect(data[((size / 2) * size + size / 2) * 4 + 3]).toBe(255);
    expect(data[3]).toBe(0);
    expect(data[(size / 2) * size * 4 + 3]).toBeLessThan(40);
  });
});
