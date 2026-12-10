import { Color3, PBRMaterial, type Scene } from '@reality/web-runtime/babylon';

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
