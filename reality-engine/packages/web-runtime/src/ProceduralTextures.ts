import { DynamicTexture, Texture, type Scene } from '@babylonjs/core';
import { heightToNormal } from './normalMap.js';

/**
 * Derives a tangent-space normal map from a canvas-drawn texture (its
 * brightness is used as height). Gives procedural surfaces real relief under
 * lighting without any asset download. Tiling, wrap mode and scale follow the source.
 */
export function createNormalMap(scene: Scene, source: DynamicTexture, strength = 2): DynamicTexture {
  const { width, height } = source.getSize();
  const ctx = source.getContext();
  const pixels = ctx.getImageData(0, 0, width, height);
  const normals = heightToNormal(pixels.data, width, height, strength);
  const map = new DynamicTexture(`${source.name}-normal`, { width, height }, scene, true);
  // Babylon's context interface is a subset; the real one is a CanvasRenderingContext2D.
  const target = map.getContext() as unknown as CanvasRenderingContext2D;
  const image = target.createImageData(width, height);
  image.data.set(normals);
  target.putImageData(image, 0, 0);
  map.update(true);
  map.wrapU = source.wrapU;
  map.wrapV = source.wrapV;
  map.uScale = source.uScale;
  map.vScale = source.vScale;
  map.anisotropicFilteringLevel = source.anisotropicFilteringLevel;
  map.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
  return map;
}
