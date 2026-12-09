import type { QualityTier } from '@reality/engine-core';
import type { RenderBackendKind } from './RenderBackend.js';

/** Concrete render settings for one quality tier. Pure data. */
export interface QualityProfile {
  tier: QualityTier;
  /** Cap for window.devicePixelRatio. */
  maxPixelRatio: number;
  /** Additional resolution scale (1 = native, 0.75 = 75%). */
  renderScale: number;
  shadows: { enabled: boolean; mapSize: number; cascades: number; distance: number; pcf: boolean };
  msaaSamples: number;
  fxaa: boolean;
  bloom: boolean;
  /** Camera far plane / view distance in meters. */
  viewDistance: number;
  /** Grass and flowers: drawn up to `distance` (m) around the player, `density` 0 … 1 of the planned clumps. */
  groundCover: { distance: number; density: number };
}

export const QUALITY_PROFILES: Readonly<Record<QualityTier, QualityProfile>> = Object.freeze({
  low: {
    tier: 'low',
    maxPixelRatio: 1,
    renderScale: 0.75,
    shadows: { enabled: false, mapSize: 1024, cascades: 1, distance: 40, pcf: false },
    msaaSamples: 1,
    fxaa: true,
    bloom: false,
    viewDistance: 150,
    groundCover: { distance: 20, density: 0.45 },
  },
  medium: {
    tier: 'medium',
    maxPixelRatio: 1.5,
    renderScale: 1,
    shadows: { enabled: true, mapSize: 1024, cascades: 2, distance: 60, pcf: true },
    msaaSamples: 1,
    fxaa: true,
    bloom: false,
    viewDistance: 220,
    groundCover: { distance: 30, density: 0.7 },
  },
  high: {
    tier: 'high',
    maxPixelRatio: 2,
    renderScale: 1,
    shadows: { enabled: true, mapSize: 2048, cascades: 3, distance: 90, pcf: true },
    msaaSamples: 4,
    fxaa: false,
    bloom: true,
    viewDistance: 300,
    groundCover: { distance: 45, density: 1 },
  },
  ultra: {
    tier: 'ultra',
    maxPixelRatio: 2,
    renderScale: 1,
    shadows: { enabled: true, mapSize: 4096, cascades: 4, distance: 120, pcf: true },
    msaaSamples: 4,
    fxaa: false,
    bloom: true,
    viewDistance: 400,
    groundCover: { distance: 60, density: 1 },
  },
});

/** Hardware scaling level for Babylon: >1 renders fewer pixels than the canvas. */
export function hardwareScalingLevel(profile: QualityProfile, devicePixelRatio: number): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return 1 / (Math.min(dpr, profile.maxPixelRatio) * profile.renderScale);
}

export interface DeviceHints {
  backend: RenderBackendKind;
  isMobile: boolean;
  hardwareConcurrency?: number | undefined;
}

/** Conservative starting tier; the adaptive controller corrects it at runtime. */
export function pickInitialTier(hints: DeviceHints): QualityTier {
  const cores = hints.hardwareConcurrency ?? 4;
  if (hints.isMobile) return cores >= 8 ? 'medium' : 'low';
  if (hints.backend === 'webgpu') return cores >= 8 ? 'high' : 'medium';
  return cores >= 8 ? 'medium' : 'low';
}
