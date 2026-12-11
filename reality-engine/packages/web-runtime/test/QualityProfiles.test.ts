import { describe, expect, it } from 'vitest';
import { QUALITY_TIERS } from '@reality/engine-core';
import { QUALITY_PROFILES, hardwareScalingLevel, pickInitialTier, tunedProfile } from '../src/QualityProfiles.js';
import { isBackendPreference } from '../src/RenderBackend.js';

describe('QualityProfiles', () => {
  it('defines a profile for every tier with monotonically non-decreasing cost', () => {
    let prevView = 0;
    let prevShadow = 0;
    let prevCover = 0;
    for (const tier of QUALITY_TIERS) {
      const p = QUALITY_PROFILES[tier];
      expect(p.tier).toBe(tier);
      expect(p.viewDistance).toBeGreaterThan(prevView);
      const shadowCost = p.shadows.enabled ? p.shadows.mapSize * p.shadows.cascades : 0;
      expect(shadowCost).toBeGreaterThanOrEqual(prevShadow);
      // Ground cover cost ~ area × density.
      const coverCost = p.groundCover.distance ** 2 * p.groundCover.density;
      expect(coverCost).toBeGreaterThan(prevCover);
      expect(p.groundCover.density).toBeLessThanOrEqual(1);
      expect(p.groundCover.distance).toBeLessThan(p.viewDistance);
      prevView = p.viewDistance;
      prevShadow = shadowCost;
      prevCover = coverCost;
    }
  });

  it('applies per-game overrides field by field without touching the defaults', () => {
    const before = JSON.stringify(QUALITY_PROFILES);
    const medium = tunedProfile('medium', { medium: { maxPixelRatio: 1, shadows: { pcfQuality: 'low' }, sunShafts: { enabled: false } } });
    expect(medium.maxPixelRatio).toBe(1);
    expect(medium.shadows).toEqual({ ...QUALITY_PROFILES.medium.shadows, pcfQuality: 'low' });
    expect(medium.sunShafts).toEqual({ ...QUALITY_PROFILES.medium.sunShafts, enabled: false });
    expect(medium.bloom).toBe(QUALITY_PROFILES.medium.bloom);
    expect(tunedProfile('high', { medium: { maxPixelRatio: 1 } })).toBe(QUALITY_PROFILES.high);
    expect(JSON.stringify(QUALITY_PROFILES)).toBe(before);
  });

  it('computes hardware scaling from DPR cap and render scale', () => {
    expect(hardwareScalingLevel(QUALITY_PROFILES.high, 3)).toBeCloseTo(0.5); // capped at DPR 2
    expect(hardwareScalingLevel(QUALITY_PROFILES.low, 2)).toBeCloseTo(1 / 0.75);
    expect(hardwareScalingLevel(QUALITY_PROFILES.medium, Number.NaN)).toBe(1);
  });

  it('picks conservative initial tiers', () => {
    expect(pickInitialTier({ backend: 'webgpu', isMobile: false, hardwareConcurrency: 16 })).toBe('high');
    expect(pickInitialTier({ backend: 'webgl2', isMobile: false, hardwareConcurrency: 4 })).toBe('low');
    expect(pickInitialTier({ backend: 'webgpu', isMobile: true, hardwareConcurrency: 8 })).toBe('medium');
    expect(pickInitialTier({ backend: 'webgl2', isMobile: true })).toBe('low');
  });

  it('validates backend preferences', () => {
    expect(isBackendPreference('webgpu')).toBe(true);
    expect(isBackendPreference('webgl')).toBe(false);
  });
});
