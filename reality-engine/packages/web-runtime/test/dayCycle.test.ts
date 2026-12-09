import { describe, expect, it } from 'vitest';
import {
  MOON_INTENSITY,
  SUN_NOON_INTENSITY,
  celestialLight,
  dayLightingAt,
  elevationDegrees,
  moonDirection,
  skyDifference,
  skyStateForSun,
  sunDirection,
} from '../src/dayCycle.js';

const luminance = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

describe('sun and moon position', () => {
  it('noon: sun due south at 90° − latitude + declination; midnight below the horizon', () => {
    const noon = sunDirection(12, { latitude: 48, declination: 12 });
    expect(elevationDegrees(noon)).toBeCloseTo(54, 6);
    expect(noon[0]).toBeCloseTo(0, 9); // no east-west component
    expect(noon[2]).toBeLessThan(0); // south (−Z)
    expect(elevationDegrees(sunDirection(0))).toBeLessThan(-20);
    expect(Math.hypot(...noon)).toBeCloseTo(1, 12);
  });

  it('rises in the east, sets in the west; at the equinox sunrise is at 6:00', () => {
    expect(sunDirection(8)[0]).toBeGreaterThan(0);
    expect(sunDirection(16)[0]).toBeLessThan(0);
    expect(elevationDegrees(sunDirection(6, { declination: 0 }))).toBeCloseTo(0, 6);
    expect(elevationDegrees(sunDirection(18, { declination: 0 }))).toBeCloseTo(0, 6);
    // Late spring: days longer than 12 hours.
    expect(elevationDegrees(sunDirection(5.5))).toBeGreaterThan(0);
  });

  it('the full moon stands opposite the sun: high at midnight, low at noon', () => {
    expect(elevationDegrees(moonDirection(0))).toBeGreaterThan(20);
    expect(elevationDegrees(moonDirection(12))).toBeLessThan(-20);
  });
});

describe('sky state', () => {
  it('gets brighter as the sun rises to 12° and stays constant above the last keyframe', () => {
    let previous = -1;
    for (let e = -30; e <= 12; e += 1) {
      const sky = skyStateForSun(e);
      const brightness = luminance(sky.zenith) + luminance(sky.horizon);
      expect(brightness).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = brightness;
    }
    // Higher sun: deeper blue overhead, still far brighter than any night.
    expect(luminance(skyStateForSun(40).horizon)).toBeGreaterThan(150);
    expect(skyStateForSun(60)).toEqual(skyStateForSun(25));
    expect(skyStateForSun(-40)).toEqual(skyStateForSun(-18));
  });

  it('sunset horizon is warm (red > blue); night keeps some fill light to stay playable', () => {
    const sunset = skyStateForSun(1);
    expect(sunset.horizon[0]).toBeGreaterThan(sunset.horizon[2] + 40);
    const night = skyStateForSun(-30);
    expect(night.ambientIntensity).toBeGreaterThan(0.2);
    expect(luminance(night.zenith)).toBeLessThan(20);
  });

  it('measures sky differences per channel', () => {
    expect(skyDifference(skyStateForSun(30), skyStateForSun(30))).toBe(0);
    expect(skyDifference(skyStateForSun(-18), skyStateForSun(25))).toBeGreaterThan(100);
  });
});

describe('celestial light', () => {
  it('sun by day at full strength, moon by night, nothing at the hand-over', () => {
    const day = dayLightingAt(12);
    expect(day.light.body).toBe('sun');
    expect(day.light.intensity).toBeCloseTo(SUN_NOON_INTENSITY, 6);
    expect(day.light.direction[1]).toBeLessThan(0); // light travels downward

    const night = dayLightingAt(0);
    expect(night.light.body).toBe('moon');
    expect(night.light.intensity).toBeCloseTo(MOON_INTENSITY, 6);
    expect(night.light.direction[1]).toBeLessThan(0);
  });

  it('fades continuously through dusk (no jump when the body switches)', () => {
    let previous = dayLightingAt(17).light.intensity;
    let switched = false;
    for (let h = 17; h <= 23; h += 0.01) {
      const light = dayLightingAt(h).light;
      expect(Math.abs(light.intensity - previous)).toBeLessThan(0.05);
      if (light.body === 'moon') switched = true;
      previous = light.intensity;
    }
    expect(switched).toBe(true);
    // At −2° both are zero.
    const sun = [0, Math.sin((-2 * Math.PI) / 180), -Math.cos((-2 * Math.PI) / 180)] as const;
    expect(celestialLight(sun, [0, 0.5, Math.sqrt(0.75)]).intensity).toBeCloseTo(0, 9);
  });

  it('low sun light is orange, high sun light is near white', () => {
    const low = dayLightingAt(6.2).light;
    const high = dayLightingAt(12).light;
    expect(low.color[2]).toBeLessThan(high.color[2] - 40);
  });
});
