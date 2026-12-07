/**
 * Build variant for hosts that serve Babylon.js from a CDN (KOHORTE_CDN=1):
 * `@babylonjs/core` resolves to this module, which re-exports the members the
 * engine uses from the global `BABYLON` namespace of the official UMD build.
 * The list is checked at startup so a missing member fails loudly, not later.
 */
const BABYLON = (globalThis as { BABYLON?: Record<string, unknown> }).BABYLON;
if (!BABYLON) throw new Error('Babylon.js konnte nicht vom CDN geladen werden.');

const NAMES = [
  'ArcRotateCamera', 'CascadedShadowGenerator', 'Color3', 'Color4', 'Constants', 'DefaultRenderingPipeline',
  'DirectionalLight', 'DynamicTexture', 'Engine', 'HemisphericLight', 'ImageProcessingConfiguration', 'Matrix',
  'Mesh', 'MeshBuilder', 'PBRMaterial', 'PointLight', 'Quaternion', 'ReflectionProbe', 'RenderTargetTexture',
  'Scene', 'StandardMaterial', 'Texture', 'TransformNode', 'UniversalCamera', 'Vector3', 'Vector4',
  'VertexBuffer', 'VertexData', 'Viewport', 'WebGPUEngine',
] as const;
const missing = NAMES.filter((name) => BABYLON[name] === undefined);
if (missing.length > 0) throw new Error(`Babylon.js vom CDN unvollständig: ${missing.join(', ')}`);

const B = BABYLON as Record<(typeof NAMES)[number], any>;
export const {
  ArcRotateCamera, CascadedShadowGenerator, Color3, Color4, Constants, DefaultRenderingPipeline,
  DirectionalLight, DynamicTexture, Engine, HemisphericLight, ImageProcessingConfiguration, Matrix,
  Mesh, MeshBuilder, PBRMaterial, PointLight, Quaternion, ReflectionProbe, RenderTargetTexture,
  Scene, StandardMaterial, Texture, TransformNode, UniversalCamera, Vector3, Vector4,
  VertexBuffer, VertexData, Viewport, WebGPUEngine,
} = B;
