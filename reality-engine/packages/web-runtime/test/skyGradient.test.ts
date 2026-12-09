import { describe, expect, it } from 'vitest';
import {
  buildSkyCubeFaces,
  domeRowElevation,
  parseHexColor,
  skyColorAt,
  skyGradientStops,
} from '../src/skyGradient.js';

const colors = { zenith: '#3f78c4', horizon: '#c9dcec', ground: '#6b6a5a' };
const stops = skyGradientStops(colors);

function texel(face: Uint8Array, size: number, row: number, column: number): number[] {
  const o = (row * size + column) * 4;
  return [face[o]!, face[o + 1]!, face[o + 2]!, face[o + 3]!];
}

describe('sky gradient', () => {
  it('parses hex colors', () => {
    expect(parseHexColor('#3f78c4')).toEqual([0x3f, 0x78, 0xc4]);
    expect(() => parseHexColor('blue')).toThrow();
  });

  it('returns ground below, horizon at, and zenith above the horizon', () => {
    expect(skyColorAt(stops, -Math.PI / 2)).toEqual(parseHexColor(colors.ground));
    expect(skyColorAt(stops, 0)).toEqual(parseHexColor(colors.horizon));
    expect(skyColorAt(stops, Math.PI / 2)).toEqual(parseHexColor(colors.zenith));
    // Halfway between the horizon band and the zenith: halfway in sRGB.
    const mid = skyColorAt(stops, (14 * Math.PI) / 180 + ((90 - 14) * Math.PI) / 360);
    expect(mid[0]).toBeCloseTo((0xc9 + 0x3f) / 2, 6);
  });

  it('builds six deterministic, fully opaque RGBA8 cube faces', () => {
    const size = 16;
    const faces = buildSkyCubeFaces(stops, size);
    expect(faces).toHaveLength(6);
    for (const face of faces) {
      expect(face.length).toBe(size * size * 4);
      for (let i = 3; i < face.length; i += 4) expect(face[i]).toBe(255);
    }
    expect(buildSkyCubeFaces(stops, size)).toEqual(faces);
  });

  it('orients the cube: +Y is sky, -Y is ground, side faces go from sky (top) to ground (bottom)', () => {
    const size = 32;
    const faces = buildSkyCubeFaces(stops, size);
    const zenith = [...parseHexColor(colors.zenith), 255];
    const ground = [...parseHexColor(colors.ground), 255];
    // Centre of +Y looks straight up, centre of -Y straight down.
    const up = texel(faces[2]!, size, size / 2, size / 2);
    expect(up[2]!).toBeGreaterThan(up[0]!); // blue sky
    expect(Math.abs(up[0]! - zenith[0]!)).toBeLessThan(6);
    expect(texel(faces[3]!, size, size / 2, size / 2)).toEqual(ground);
    for (const side of [0, 1, 4, 5]) {
      const top = texel(faces[side]!, size, 0, size / 2);
      const middle = texel(faces[side]!, size, size / 2 - 1, size / 2);
      const bottom = texel(faces[side]!, size, size - 1, size / 2);
      expect(top[2]!).toBeGreaterThan(top[0]!); // bluish above
      expect(middle).toEqual([...parseHexColor(colors.horizon), 255]); // horizon band just above 0°
      expect(bottom).toEqual(ground);
    }
  });

  it('maps dome texture rows from zenith (top) to nadir (bottom)', () => {
    expect(domeRowElevation(0, 256)).toBeCloseTo(Math.PI / 2, 1);
    expect(domeRowElevation(255, 256)).toBeCloseTo(-Math.PI / 2, 1);
    expect(domeRowElevation(127.5, 256)).toBeCloseTo(0, 6);
  });
});
