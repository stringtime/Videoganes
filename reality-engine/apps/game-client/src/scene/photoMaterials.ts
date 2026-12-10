import { PBRMaterial, Texture, VertexBuffer, type Mesh, type Scene } from '@reality/web-runtime/babylon';
import type { QualityTier } from '@reality/engine-core';

/**
 * Photo-scanned CC0 materials (Poly Haven, see public/textures/LICENSE.md),
 * fetched and prepared by tools/textures/fetch_textures.py.
 * Each slot has albedo, an OpenGL-convention normal map and ARM (red = ambient
 * occlusion, green = roughness, blue = metalness).
 */
export type PhotoSlot = 'plaster' | 'roof' | 'wood' | 'stone' | 'bark-conifer' | 'bark-broadleaf' | 'rock' | 'ground';

/**
 * Tintable slots (plaster, roof, ground, rock) are normalized to this mean
 * linear luminance; vertex colors on them are multiplied by `TINT_GAIN` so a
 * vertex color still means "the average color of the surface here".
 */
export const TINT_MEAN = 0.5;
export const TINT_GAIN = 1 / TINT_MEAN;

export interface PhotoMaterialOptions {
  /** Edge length in meters that one texture repeat covers. */
  metersPerTile: number;
  /** Meters per UV unit of the mesh. Default 1 (UVs in meters, see `planarUv`). */
  metersPerUvUnit?: number;
  /** Overall roughness / metalness multipliers on top of the ARM map. Default 1 / 0. */
  roughness?: number;
  /** Normal map strength. Default 1. */
  bumpLevel?: number;
  /** Indirect light share (lower for large dull surfaces). Default 1. */
  environmentIntensity?: number;
  /**
   * Covers much of the screen (the ground): drops its ARM map already on
   * tier medium, where every texture fetch per pixel counts.
   */
  large?: boolean;
}

interface PhotoEntry {
  material: PBRMaterial;
  normal: Texture;
  arm: Texture;
  textures: Texture[];
  large: boolean;
}

/**
 * Texture detail per quality tier, for all photo materials of a scene:
 * low = albedo only (constant roughness), anisotropic ×2; medium = + normal
 * maps, ARM except on large surfaces, ×4; high / ultra = everything, ×8.
 * Measured in the container's software renderer, the ground's extra normal and
 * ARM fetches were the largest cost of the photo materials.
 */
export class PhotoMaterialDetail {
  private readonly entries: PhotoEntry[] = [];
  private tier: QualityTier = 'high';

  register(entry: PhotoEntry): void {
    this.entries.push(entry);
    this.applyTo(entry);
  }

  apply(tier: QualityTier): void {
    this.tier = tier;
    for (const entry of this.entries) this.applyTo(entry);
  }

  get materialCount(): number {
    return this.entries.length;
  }

  /** Photo materials currently drawn with their normal map / ARM map. */
  get normalMapCount(): number {
    return this.entries.filter((e) => e.material.bumpTexture !== null).length;
  }

  get armMapCount(): number {
    return this.entries.filter((e) => e.material.metallicTexture !== null).length;
  }

  private applyTo(entry: PhotoEntry): void {
    const tier = this.tier;
    const normal = tier !== 'low';
    const arm = tier === 'high' || tier === 'ultra' || (tier === 'medium' && !entry.large);
    const anisotropy = tier === 'low' ? 2 : tier === 'medium' ? 4 : 8;
    const m = entry.material;
    if ((m.bumpTexture !== null) !== normal) m.bumpTexture = normal ? entry.normal : null;
    if ((m.metallicTexture !== null) !== arm) m.metallicTexture = arm ? entry.arm : null;
    for (const t of entry.textures) t.anisotropicFilteringLevel = anisotropy;
  }
}

const details = new WeakMap<Scene, PhotoMaterialDetail>();

/** The texture-detail controller of a scene (one per scene, created on first use). */
export function photoMaterialDetail(scene: Scene): PhotoMaterialDetail {
  let detail = details.get(scene);
  if (!detail) {
    detail = new PhotoMaterialDetail();
    details.set(scene, detail);
  }
  return detail;
}

const uvScales = new WeakMap<PBRMaterial, number>();

/**
 * Texture repeats per mesh UV unit of a photo material (1 for any other
 * material): meshes drawn with it must carry UVs multiplied by this factor.
 */
export function photoUvScale(material: unknown): number {
  return material instanceof PBRMaterial ? (uvScales.get(material) ?? 1) : 1;
}

/** `uvs` multiplied by `scale` (a new array; the input is left unchanged). */
export function scaleUvs(uvs: ArrayLike<number>, scale: number): Float32Array {
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i++) out[i] = uvs[i]! * scale;
  return out;
}

function textureUrl(slot: PhotoSlot, map: 'albedo' | 'normal' | 'arm'): string {
  return `${import.meta.env.BASE_URL}textures/${slot}/${map}.jpg`;
}

/**
 * PBR material with the photo maps of one slot. Only standard PBRMaterial
 * features are used, so WebGL 2 and WebGPU render it alike (no custom shader
 * code). Textures load asynchronously; until then the surface shows its vertex
 * colors.
 */
export function photoMaterial(scene: Scene, name: string, slot: PhotoSlot, options: PhotoMaterialOptions): PBRMaterial {
  const load = (map: 'albedo' | 'normal' | 'arm'): Texture => {
    // No uScale / vScale: a texture matrix costs one extra vertex→fragment
    // varying per map, and with shadows, fog and vertex colors three of them
    // exceed WebGPU's limit of 16 (the pipeline is invalid and nothing is
    // drawn). The repeat is baked into the mesh UVs instead (`photoUvScale`).
    const texture = new Texture(textureUrl(slot, map), scene);
    texture.anisotropicFilteringLevel = 8;
    return texture;
  };
  const material = new PBRMaterial(name, scene);
  material.albedoTexture = load('albedo');
  const normalMap = load('normal');
  normalMap.level = options.bumpLevel ?? 1;
  material.bumpTexture = normalMap;
  // OpenGL-convention normal maps in Babylon's left-handed frame with the default
  // invertY texture upload: both tangent axes flip (checked against a synthetic
  // bump lit from +X and +Y in the browser).
  material.invertNormalMapX = true;
  material.invertNormalMapY = true;
  const arm = load('arm');
  material.metallicTexture = arm;
  material.useAmbientOcclusionFromMetallicTextureRed = true;
  material.useRoughnessFromMetallicTextureGreen = true;
  material.useMetallnessFromMetallicTextureBlue = true;
  material.roughness = options.roughness ?? 1;
  material.metallic = 0;
  material.environmentIntensity = options.environmentIntensity ?? 1;
  // Irradiance per pixel instead of per vertex: one varying less (headroom
  // below WebGPU's 16 with cascaded shadows, fog and vertex colors).
  material.forceIrradianceInFragment = true;
  const normal = normalMap;
  uvScales.set(material, (options.metersPerUvUnit ?? 1) / options.metersPerTile);
  photoMaterialDetail(scene).register({
    material,
    normal,
    arm,
    textures: [material.albedoTexture as Texture, normal, arm],
    large: options.large ?? false,
  });
  return material;
}

type Vec3 = readonly [number, number, number];

/**
 * World-planar texture coordinates in meters for a point on a flat face with
 * normal `n`: on walls and slopes u runs horizontally to the right (seen from
 * the front) and v up the face; on horizontal faces u = x, v = z. Textures
 * thus keep their real-world scale and are never mirrored.
 */
export function planarUv(p: Vec3, n: Vec3): [number, number] {
  if (Math.abs(n[1]) > 0.98) return [p[0], p[2]];
  // t = n × up (horizontal, to the right of the face), b = t × n (up the face).
  let tx = -n[2];
  let tz = n[0];
  const tl = Math.hypot(tx, tz);
  tx /= tl;
  tz /= tl;
  const bx = -tz * n[1];
  const by = tz * n[0] - tx * n[2];
  const bz = tx * n[1];
  const bl = Math.hypot(bx, by, bz);
  return [p[0] * tx + p[2] * tz, (p[0] * bx + p[1] * by + p[2] * bz) / bl];
}

/**
 * Replaces a mesh's UVs by `planarUv` of its (local, unscaled) positions and
 * normals, times `scale` (pass `photoUvScale(material)`): for boxes and other
 * flat-faced meshes.
 */
export function applyPlanarUvs(mesh: Mesh, scale = 1): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals) return;
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    const uv = planarUv(
      [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!],
      [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!],
    );
    uvs[i * 2] = uv[0] * scale;
    uvs[i * 2 + 1] = uv[1] * scale;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs, false);
}
