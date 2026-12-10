import { PBRMaterial, Texture, type Scene } from '@reality/web-runtime/babylon';

/**
 * Photo-scanned CC0 materials of the engine (Poly Haven, see
 * apps/game-client/public/textures/LICENSE.md). Kohorte serves that folder as
 * its public directory (vite.config.ts), so both apps share one copy.
 *
 * Every map is used with an identity texture matrix: a uScale / vScale would
 * cost one vertex→fragment varying per map, and with cascaded shadows, fog and
 * vertex colors that exceeds WebGPU's limit of 16 (the pipeline is rejected
 * and nothing is drawn). The repeat is baked into the mesh UVs instead
 * (`scaleUvs`).
 */
export type PhotoSlot = 'ground' | 'rock' | 'stone' | 'wood' | 'plaster' | 'bark-broadleaf' | 'bark-conifer' | 'roof';

/**
 * Tintable slots (ground, rock, plaster, roof) are normalized to a mean linear
 * luminance of 0.5; a vertex color or albedoColor on them is multiplied by
 * this gain, so it still means "the average color of the surface here".
 */
export const TINT_GAIN = 2;

export interface PhotoOptions {
  /** Draw normal and ARM maps (off on the lowest quality tier). */
  detail: boolean;
  roughness?: number;
  bumpLevel?: number;
  environmentIntensity?: number;
}

export function photoTextureUrl(slot: PhotoSlot, map: 'albedo' | 'normal' | 'arm'): string {
  return `${import.meta.env.BASE_URL}textures/${slot}/${map}.jpg`;
}

export function photoMaterial(scene: Scene, name: string, slot: PhotoSlot, options: PhotoOptions): PBRMaterial {
  const load = (map: 'albedo' | 'normal' | 'arm'): Texture => {
    const texture = new Texture(photoTextureUrl(slot, map), scene);
    texture.anisotropicFilteringLevel = options.detail ? 8 : 2;
    return texture;
  };
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = load('albedo');
  if (options.detail) {
    const normal = load('normal');
    normal.level = options.bumpLevel ?? 1;
    m.bumpTexture = normal;
    // OpenGL-convention normal maps in Babylon's left-handed frame (as in the engine's test world).
    m.invertNormalMapX = true;
    m.invertNormalMapY = true;
    m.metallicTexture = load('arm');
    m.useAmbientOcclusionFromMetallicTextureRed = true;
    m.useRoughnessFromMetallicTextureGreen = true;
    m.useMetallnessFromMetallicTextureBlue = true;
  }
  m.roughness = options.roughness ?? 1;
  m.metallic = 0;
  m.environmentIntensity = options.environmentIntensity ?? 1;
  // Irradiance per pixel instead of per vertex: one varying less (headroom below WebGPU's 16).
  m.forceIrradianceInFragment = true;
  return m;
}

/** `uvs` multiplied per axis (a new array; the input is left unchanged). */
export function scaleUvs(uvs: ArrayLike<number>, su: number, sv = su): Float32Array {
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    out[i] = uvs[i]! * su;
    out[i + 1] = uvs[i + 1]! * sv;
  }
  return out;
}
