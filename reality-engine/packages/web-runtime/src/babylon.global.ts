/**
 * Alternative implementation of `./babylon.ts` for the "cdn" build variant:
 * takes every Babylon.js symbol from the global `BABYLON` object of the
 * official UMD build (npm package `babylonjs`, loaded by a <script> tag)
 * instead of bundling `@babylonjs/core`.
 *
 * Used where the page must not ship Babylon itself, e.g. preview links.
 * The type annotations bind each export to the real facade, so both variants
 * stay identical in shape (typecheck fails if one drifts).
 */
import type * as Facade from './babylon.js';

export type {
  AbstractEngine,
  AbstractMesh,
  SubMesh,
  InstancedMesh,
  Camera,
  Observer,
} from './babylon.js';

const B = (globalThis as { BABYLON?: Record<string, unknown> }).BABYLON;
if (!B) {
  throw new Error('Babylon.js (global build) is not loaded: expected window.BABYLON');
}

function pick<K extends keyof typeof Facade>(name: K): (typeof Facade)[K] {
  const value = B![name];
  if (value === undefined) throw new Error(`Babylon.js global build lacks "${name}"`);
  return value as (typeof Facade)[K];
}

export const Engine = pick('Engine');
export const WebGPUEngine = pick('WebGPUEngine');
export const Constants = pick('Constants');
export const Scene = pick('Scene');
export const TransformNode = pick('TransformNode');
export const Mesh = pick('Mesh');
export const VertexData = pick('VertexData');
export const VertexBuffer = pick('VertexBuffer');
export const CreateBox = pick('CreateBox');
export const CreateSphere = pick('CreateSphere');
export const CreateDisc = pick('CreateDisc');
export const CreateCylinder = pick('CreateCylinder');
export const CreateIcoSphere = pick('CreateIcoSphere');
export const CreateCapsule = pick('CreateCapsule');
export const Vector3 = pick('Vector3');
export const Matrix = pick('Matrix');
export const Quaternion = pick('Quaternion');
export const Skeleton = pick('Skeleton');
export const Bone = pick('Bone');
export const Color3 = pick('Color3');
export const Color4 = pick('Color4');
export const ArcRotateCamera = pick('ArcRotateCamera');
export const DirectionalLight = pick('DirectionalLight');
export const HemisphericLight = pick('HemisphericLight');
export const CascadedShadowGenerator = pick('CascadedShadowGenerator');
export const StandardMaterial = pick('StandardMaterial');
export const PBRMaterial = pick('PBRMaterial');
export const ImageProcessingConfiguration = pick('ImageProcessingConfiguration');
export const Texture = pick('Texture');
export const DynamicTexture = pick('DynamicTexture');
export const RawTexture = pick('RawTexture');
export const RawCubeTexture = pick('RawCubeTexture');
export const HDRFiltering = pick('HDRFiltering');
export const DefaultRenderingPipeline = pick('DefaultRenderingPipeline');
export const CreateGround = pick('CreateGround');
export const CreatePlane = pick('CreatePlane');
export const CreateTorus = pick('CreateTorus');
export const Vector4 = pick('Vector4');
export const Viewport = pick('Viewport');
export const UniversalCamera = pick('UniversalCamera');
export const PointLight = pick('PointLight');
export const SSAO2RenderingPipeline = pick('SSAO2RenderingPipeline');
export const VolumetricLightScatteringPostProcess = pick('VolumetricLightScatteringPostProcess');

// Value + type pairs: re-declare the types so `type X` imports keep working.
export type Engine = Facade.Engine;
export type WebGPUEngine = Facade.WebGPUEngine;
export type Constants = Facade.Constants;
export type Scene = Facade.Scene;
export type TransformNode = Facade.TransformNode;
export type Mesh = Facade.Mesh;
export type VertexData = Facade.VertexData;
export type VertexBuffer = Facade.VertexBuffer;
export type Vector3 = Facade.Vector3;
export type Matrix = Facade.Matrix;
export type Quaternion = Facade.Quaternion;
export type Skeleton = Facade.Skeleton;
export type Bone = Facade.Bone;
export type Color3 = Facade.Color3;
export type Color4 = Facade.Color4;
export type ArcRotateCamera = Facade.ArcRotateCamera;
export type DirectionalLight = Facade.DirectionalLight;
export type HemisphericLight = Facade.HemisphericLight;
export type CascadedShadowGenerator = Facade.CascadedShadowGenerator;
export type StandardMaterial = Facade.StandardMaterial;
export type PBRMaterial = Facade.PBRMaterial;
export type ImageProcessingConfiguration = Facade.ImageProcessingConfiguration;
export type Texture = Facade.Texture;
export type DynamicTexture = Facade.DynamicTexture;
export type RawTexture = Facade.RawTexture;
export type RawCubeTexture = Facade.RawCubeTexture;
export type HDRFiltering = Facade.HDRFiltering;
export type DefaultRenderingPipeline = Facade.DefaultRenderingPipeline;
export type Vector4 = Facade.Vector4;
export type Viewport = Facade.Viewport;
export type UniversalCamera = Facade.UniversalCamera;
export type PointLight = Facade.PointLight;
export type SSAO2RenderingPipeline = Facade.SSAO2RenderingPipeline;
export type VolumetricLightScatteringPostProcess = Facade.VolumetricLightScatteringPostProcess;
