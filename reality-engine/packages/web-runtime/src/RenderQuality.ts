import {
  CascadedShadowGenerator,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  type AbstractEngine,
  type AbstractMesh,
  type Camera,
  type DirectionalLight,
  type Scene,
} from './babylon.js';
import type { QualityTier } from '@reality/engine-core';
import { QUALITY_PROFILES, hardwareScalingLevel, type QualityProfile } from './QualityProfiles.js';

/**
 * Applies a QualityProfile to the Babylon scene: resolution, post-processing
 * pipeline (HDR, Khronos-neutral tonemapping, bloom, MSAA/FXAA), cascaded shadows and
 * view distance. Shadow casters are tracked here so the shadow generator can
 * be rebuilt when its resolution changes.
 */
export class RenderQuality {
  readonly pipeline: DefaultRenderingPipeline;
  private shadowGenerator: CascadedShadowGenerator | null = null;
  private readonly casters = new Set<AbstractMesh>();
  private readonly disposeHooked = new WeakSet<AbstractMesh>();
  private current: QualityProfile | null = null;

  constructor(
    private readonly engine: AbstractEngine,
    scene: Scene,
    private readonly camera: Camera,
    private readonly sun: DirectionalLight,
  ) {
    this.pipeline = new DefaultRenderingPipeline('reality-pipeline', true, scene, [camera]);
    const ip = this.pipeline.imageProcessing;
    ip.toneMappingEnabled = true;
    // Khronos PBR Neutral: keeps base colors and saturation (ACES turned the
    // sky and white clouds into a flat grey); only highlights are compressed.
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = 1;
    ip.contrast = 1;
    this.pipeline.bloomThreshold = 0.85;
    this.pipeline.bloomWeight = 0.25;
    this.pipeline.bloomKernel = 48;
    this.pipeline.bloomScale = 0.5;
  }

  get profile(): QualityProfile | null {
    return this.current;
  }

  get tier(): QualityTier | null {
    return this.current?.tier ?? null;
  }

  /** Idempotent: casters may be toggled every frame (e.g. vegetation tiles by distance). */
  addShadowCaster(mesh: AbstractMesh): void {
    if (this.casters.has(mesh)) return;
    this.casters.add(mesh);
    this.shadowGenerator?.addShadowCaster(mesh, false);
    if (!this.disposeHooked.has(mesh)) {
      this.disposeHooked.add(mesh);
      mesh.onDisposeObservable.addOnce(() => this.removeShadowCaster(mesh));
    }
  }

  removeShadowCaster(mesh: AbstractMesh): void {
    if (!this.casters.delete(mesh)) return;
    this.shadowGenerator?.removeShadowCaster(mesh, false);
  }

  isShadowCaster(mesh: AbstractMesh): boolean {
    return this.casters.has(mesh);
  }

  apply(tier: QualityTier): void {
    const profile = QUALITY_PROFILES[tier];
    const previous = this.current;
    this.current = profile;

    this.engine.setHardwareScalingLevel(hardwareScalingLevel(profile, globalThis.devicePixelRatio ?? 1));

    this.pipeline.samples = profile.msaaSamples;
    this.pipeline.fxaaEnabled = profile.fxaa;
    this.pipeline.bloomEnabled = profile.bloom;

    this.camera.maxZ = profile.viewDistance;

    const shadowsChanged =
      !previous || JSON.stringify(previous.shadows) !== JSON.stringify(profile.shadows);
    if (shadowsChanged) this.rebuildShadows(profile);
  }

  private rebuildShadows(profile: QualityProfile): void {
    this.shadowGenerator?.dispose();
    this.shadowGenerator = null;
    this.sun.shadowEnabled = profile.shadows.enabled;
    if (!profile.shadows.enabled) return;

    const generator = new CascadedShadowGenerator(profile.shadows.mapSize, this.sun, true, this.camera);
    generator.numCascades = profile.shadows.cascades;
    generator.shadowMaxZ = profile.shadows.distance;
    generator.lambda = 0.85;
    generator.stabilizeCascades = true;
    generator.bias = 0.004;
    generator.normalBias = 0.02;
    generator.usePercentageCloserFiltering = profile.shadows.pcf;
    generator.filteringQuality = CascadedShadowGenerator.QUALITY_MEDIUM;
    generator.transparencyShadow = false;
    for (const mesh of this.casters) generator.addShadowCaster(mesh, false);
    this.shadowGenerator = generator;
  }

  dispose(): void {
    this.shadowGenerator?.dispose();
    this.pipeline.dispose();
  }
}
