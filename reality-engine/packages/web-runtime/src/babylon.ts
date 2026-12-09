/**
 * The single gateway to Babylon.js for all REALITY ENGINE code.
 *
 * Importing the `@babylonjs/core` barrel pulls the entire engine (~7 MB minified)
 * into the bundle. Instead, every Babylon feature the engine uses is imported
 * here from its own module. Babylon 9's non-".pure" modules register their own
 * side effects (engine extensions, scene components), so importing them is
 * enough to make the feature work.
 *
 * Rule: application and engine code import Babylon symbols ONLY from
 * `@reality/web-runtime/babylon`. Need something new? Add it here.
 */

// Engines
export { Engine } from '@babylonjs/core/Engines/engine.js';
export { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine.js';
export { Constants } from '@babylonjs/core/Engines/constants.js';
export type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';

// Scene graph
export { Scene } from '@babylonjs/core/scene.js';
export { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
export { Mesh } from '@babylonjs/core/Meshes/mesh.js';
export { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
// Thin instances: one draw call for thousands of copies (trees, rocks, …).
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
export type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
export type { SubMesh } from '@babylonjs/core/Meshes/subMesh.js';
// GPU frame time: WebGPU timestamp queries and WebGL timer queries.
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.query.js';
import '@babylonjs/core/Engines/Extensions/engine.query.js';
export type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh.js';
// Registers Mesh.prototype.createInstance.
import '@babylonjs/core/Meshes/instancedMesh.js';

// Mesh builders
export { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
export { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
export { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder.js';
export { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
export { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder.js';
export { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder.js';
export { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
export { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
export { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder.js';
// Per-instance vertex attributes (instance colours, e.g. hit flashes).
export { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';

// Math
export { Matrix, Quaternion, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector.js';
export { Viewport } from '@babylonjs/core/Maths/math.viewport.js';
export type { Observer } from '@babylonjs/core/Misc/observable.js';

// Skeletal animation (GPU skinning)
export { Skeleton } from '@babylonjs/core/Bones/skeleton.js';
export { Bone } from '@babylonjs/core/Bones/bone.js';
export { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';

// Cameras
export type { Camera } from '@babylonjs/core/Cameras/camera.js';
export { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
export { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera.js';
// Default pointer/wheel inputs of the arc rotate camera.
import '@babylonjs/core/Cameras/Inputs/arcRotateCameraPointersInput.js';
import '@babylonjs/core/Cameras/Inputs/arcRotateCameraMouseWheelInput.js';

// Lights & shadows
export { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
export { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
export { PointLight } from '@babylonjs/core/Lights/pointLight.js';
export { CascadedShadowGenerator } from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';

// Materials & textures
export { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
export { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
export { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
export { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
export { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
export { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';

// Environment (CPU-generated cube map, GGX-prefiltered once on the GPU)
export { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture.js';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture.js';
import '@babylonjs/core/Engines/WebGPU/Extensions/engine.rawTexture.js';
export { HDRFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering.js';

// Post-processing
export { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline.js';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js';
// Screen-space ambient occlusion (tiers high/ultra) and volumetric sun shafts.
export { SSAO2RenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline.js';
export { VolumetricLightScatteringPostProcess } from '@babylonjs/core/PostProcesses/volumetricLightScatteringPostProcess.js';
