import type { QualityProfileOverrides } from '@reality/web-runtime';

/**
 * Kohorte's adjustments of the engine tiers. Measured in mission 1 (dense,
 * alpha-tested jungle, Retina resolution): on medium the soft shadow filter
 * in every leaf fragment cost about half the frame, the 1.5× pixel ratio
 * roughly another third over 1×, the sun shafts about 30 %. Medium therefore
 * renders at 1× with a single-tap shadow filter and no shafts; high keeps
 * the shafts with fewer samples.
 */
export const KOHORTE_QUALITY: QualityProfileOverrides = {
  medium: { maxPixelRatio: 1, shadows: { pcfQuality: 'low', distance: 50 }, sunShafts: { enabled: false } },
  high: { maxPixelRatio: 1.5, shadows: { pcfQuality: 'low' }, sunShafts: { samples: 50, ratio: 0.3 } },
};
