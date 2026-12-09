import { Color3, DynamicTexture, PBRMaterial, Texture, type Scene } from '@reality/web-runtime/babylon';
import { Random } from '@reality/engine-core';

export function pbr(
  scene: Scene,
  name: string,
  albedo: string,
  roughness: number,
  metallic = 0,
): PBRMaterial {
  const material = new PBRMaterial(name, scene);
  material.albedoColor = Color3.FromHexString(albedo).toLinearSpace();
  material.roughness = roughness;
  material.metallic = metallic;
  return material;
}

/**
 * Procedural grass-and-soil albedo with a faint 1 m grid, generated from the
 * world seed (reproducible, no external asset needed).
 */
export function createGroundMaterial(scene: Scene, rng: Random, tilesAcross: number): PBRMaterial {
  const size = 512;
  const texture = new DynamicTexture('ground-albedo', { width: size, height: size }, scene, true);
  const ctx = texture.getContext();
  ctx.fillStyle = '#5d7a3a';
  ctx.fillRect(0, 0, size, size);

  // Soft colour variation patches.
  const tones = ['#577236', '#66843f', '#4f6a31', '#6f8a45', '#5a6f3c'];
  for (let i = 0; i < 900; i++) {
    ctx.globalAlpha = rng.range(0.05, 0.2);
    ctx.fillStyle = rng.pick(tones);
    const r = rng.range(4, 26);
    ctx.beginPath();
    ctx.arc(rng.range(0, size), rng.range(0, size), r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine blades / speckles.
  for (let i = 0; i < 14000; i++) {
    ctx.globalAlpha = rng.range(0.15, 0.45);
    ctx.fillStyle = rng.chance(0.5) ? '#7f9c52' : '#3f5628';
    ctx.fillRect(rng.range(0, size), rng.range(0, size), 1, rng.range(1, 3));
  }
  // Subtle grid every 1/4 tile (tile = 4 m → 1 m lines).
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    const p = Math.round((i * size) / 4);
    ctx.fillRect(p, 0, 2, size);
    ctx.fillRect(0, p, size, 2);
  }
  ctx.globalAlpha = 1;
  texture.update(true);
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = tilesAcross;
  texture.vScale = tilesAcross;
  texture.anisotropicFilteringLevel = 8;

  const material = new PBRMaterial('ground', scene);
  material.albedoTexture = texture;
  material.roughness = 0.95;
  material.metallic = 0;
  material.environmentIntensity = 0.6;
  return material;
}
