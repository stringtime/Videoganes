import {
  CascadedShadowGenerator,
  Color3,
  CreateDisc,
  DefaultRenderingPipeline,
  ImageProcessingConfiguration,
  Mesh,
  SSAO2RenderingPipeline,
  StandardMaterial,
  Texture,
  Vector3,
  VolumetricLightScatteringPostProcess,
  type AbstractEngine,
  type AbstractMesh,
  type Camera,
  type DirectionalLight,
  type Observer,
  type Scene,
} from './babylon.js';
import type { QualityTier } from '@reality/engine-core';
import { hardwareScalingLevel, tunedProfile, type QualityProfile, type QualityProfileOverrides } from './QualityProfiles.js';

/**
 * Applies a QualityProfile to the Babylon scene: resolution, post-processing
 * pipeline (HDR, Khronos-neutral tonemapping, bloom, MSAA/FXAA), cascaded shadows and
 * view distance, plus optional extras that a scene asks for (`enableExtras`,
 * `enableSunShafts`) and that higher tiers then show: SSAO, a filmic finish
 * and volumetric sun shafts. Shadow casters are tracked here so the
 * shadow generator can be rebuilt when its resolution changes.
 */
export class RenderQuality {
  readonly pipeline: DefaultRenderingPipeline;
  private shadowGenerator: CascadedShadowGenerator | null = null;
  private readonly casters = new Set<AbstractMesh>();
  private readonly disposeHooked = new WeakSet<AbstractMesh>();
  private current: QualityProfile | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private shaftsRequest: { direction: Vector3; color: Color3 } | null = null;
  private shafts: {
    post: VolumetricLightScatteringPostProcess;
    observer: Observer<Scene>;
    ratio: number;
    samples: number;
  } | null = null;

  constructor(
    private readonly engine: AbstractEngine,
    private readonly scene: Scene,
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

  private viewDistanceLimit = Infinity;

  /**
   * Caps the view distance below the tier's (e.g. where dense fog hides
   * everything farther away): the far plane then culls what nobody can see.
   * Kept across tier changes.
   */
  limitViewDistance(meters: number): void {
    this.viewDistanceLimit = meters;
    if (this.current) this.camera.maxZ = Math.min(this.current.viewDistance, meters);
  }

  private overrides: QualityProfileOverrides = {};

  /** A game's adjustments of the tiers (see `tunedProfile`); re-applies the current tier. */
  setProfileOverrides(overrides: QualityProfileOverrides): void {
    this.overrides = overrides;
    if (this.current) this.apply(this.current.tier);
  }

  apply(tier: QualityTier): void {
    const profile = tunedProfile(tier, this.overrides);
    const previous = this.current;
    this.current = profile;

    this.engine.setHardwareScalingLevel(hardwareScalingLevel(profile, globalThis.devicePixelRatio ?? 1));

    this.pipeline.samples = profile.msaaSamples;
    this.pipeline.fxaaEnabled = profile.fxaa;
    this.pipeline.bloomEnabled = profile.bloom;
    this.applyFilmic(profile.filmic);

    this.camera.maxZ = Math.min(profile.viewDistance, this.viewDistanceLimit);

    const shadowsChanged =
      !previous || JSON.stringify(previous.shadows) !== JSON.stringify(profile.shadows);
    if (shadowsChanged) this.rebuildShadows(profile);
    this.applyAmbientOcclusion(profile);
    this.applySunShafts(profile);
  }

  /**
   * Volumetric light shafts from a sun disc placed far along `-direction`
   * (the direction the light travels). Occluders such as tree crowns cut the
   * light into beams. Shown on tiers whose profile enables sun shafts.
   */
  /**
   * Opt in to SSAO and the filmic finish (grain, sharpening, chromatic
   * aberration); each is shown on the tiers whose profile enables it. Off by
   * default: they change a scene's look and cost GPU time.
   */
  enableExtras(extras: { ambientOcclusion?: boolean; filmic?: boolean }): void {
    this.aoRequested = extras.ambientOcclusion ?? this.aoRequested;
    this.filmicRequested = extras.filmic ?? this.filmicRequested;
    if (!this.current) return;
    this.applyFilmic(this.current.filmic);
    this.applyAmbientOcclusion(this.current);
  }

  private aoRequested = false;
  private filmicRequested = false;

  private readonly shaftExclusions = new Set<AbstractMesh>();

  /**
   * Leaves meshes out of the sun shafts' occlusion pass (which draws the
   * scene a second time): e.g. distant forest hidden in haze anyway.
   */
  excludeFromSunShafts(meshes: Iterable<AbstractMesh>): void {
    for (const mesh of meshes) this.shaftExclusions.add(mesh);
    if (this.shafts) this.shafts.post.excludedMeshes = [...this.shaftExclusions];
  }

  enableSunShafts(direction: Vector3, color = '#fff0cc'): void {
    this.shaftsRequest = { direction: direction.normalizeToNew(), color: Color3.FromHexString(color) };
    this.disposeShafts();
    if (this.current) this.applySunShafts(this.current);
  }

  private applyFilmic(tierAllows: boolean): void {
    const on = tierAllows && this.filmicRequested;
    const p = this.pipeline;
    p.grainEnabled = on;
    p.chromaticAberrationEnabled = on;
    p.sharpenEnabled = on;
    if (!on) return;
    p.grain.intensity = 5;
    p.grain.animated = true;
    p.chromaticAberration.aberrationAmount = 8;
    p.chromaticAberration.radialIntensity = 1.2;
    p.sharpen.edgeAmount = 0.15;
    p.sharpen.colorAmount = 1;
  }

  private applyAmbientOcclusion(profile: QualityProfile): void {
    const ao = profile.ambientOcclusion;
    if (!ao.enabled || !this.aoRequested) {
      this.ssao?.dispose(true);
      this.ssao = null;
      return;
    }
    if (this.ssao && this.ssao.samples === ao.samples && this.aoRatio === ao.ratio) return;
    this.ssao?.dispose(true);
    const ssao = new SSAO2RenderingPipeline('reality-ssao', this.scene, { ssaoRatio: ao.ratio, blurRatio: 1 }, [this.camera], true);
    ssao.radius = 1.4;
    ssao.totalStrength = 1.1;
    ssao.base = 0.12;
    ssao.samples = ao.samples;
    ssao.maxZ = 80;
    ssao.minZAspect = 0.4;
    ssao.expensiveBlur = true;
    this.ssao = ssao;
    this.aoRatio = ao.ratio;
  }

  private aoRatio = 0;

  private applySunShafts(profile: QualityProfile): void {
    const want = this.shaftsRequest && profile.sunShafts.enabled ? profile.sunShafts : null;
    if (!want || !this.shaftsRequest) {
      this.disposeShafts();
      return;
    }
    if (this.shafts && this.shafts.ratio === want.ratio && this.shafts.samples === want.samples) return;
    this.disposeShafts();
    const { direction, color } = this.shaftsRequest;
    // A round, unlit sun disc that always faces the camera.
    const disc = CreateDisc('reality-sun', { radius: 0.5, tessellation: 48 }, this.scene);
    disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const discMaterial = new StandardMaterial('reality-sun', this.scene);
    discMaterial.disableLighting = true;
    discMaterial.backFaceCulling = false;
    disc.material = discMaterial;
    const post = new VolumetricLightScatteringPostProcess(
      // Full-resolution output; only the light/occlusion pass runs at the reduced ratio.
      'reality-sun-shafts', { postProcessRatio: 1, passRatio: want.ratio }, this.camera, disc, want.samples, Texture.BILINEAR_SAMPLINGMODE, this.engine, false, this.scene,
    );
    post.excludedMeshes = [...this.shaftExclusions];
    post.exposure = 0.16;
    post.decay = 0.965;
    post.weight = 0.6;
    post.density = 0.92;
    const sun = post.mesh;
    sun.isPickable = false;
    discMaterial.emissiveColor = color;
    discMaterial.diffuseColor = color;
    discMaterial.fogEnabled = false;
    // Keep the sun disc in the sky, ahead of the far plane, wherever the camera goes.
    const observer = this.scene.onBeforeRenderObservable.add(() => {
      const distance = Math.min(this.camera.maxZ * 0.8, 170);
      const eye = this.camera.globalPosition;
      sun.position.set(eye.x - direction.x * distance, eye.y - direction.y * distance, eye.z - direction.z * distance);
      sun.scaling.setAll(distance * 0.1);
    });
    this.shafts = { post, observer, ratio: want.ratio, samples: want.samples };
  }

  private disposeShafts(): void {
    if (!this.shafts) return;
    this.scene.onBeforeRenderObservable.remove(this.shafts.observer);
    this.shafts.post.mesh.dispose(false, true);
    this.shafts.post.dispose(this.camera);
    this.shafts = null;
  }

  /** Which optional effects are running (for diagnostics and tests). */
  get effects(): { ssao: boolean; sunShafts: boolean; filmic: boolean } {
    return { ssao: this.ssao !== null, sunShafts: this.shafts !== null, filmic: this.pipeline.grainEnabled };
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
    const pcfQuality = profile.shadows.pcfQuality ?? 'medium';
    generator.filteringQuality =
      pcfQuality === 'low' ? CascadedShadowGenerator.QUALITY_LOW : pcfQuality === 'high' ? CascadedShadowGenerator.QUALITY_HIGH : CascadedShadowGenerator.QUALITY_MEDIUM;
    generator.transparencyShadow = false;
    for (const mesh of this.casters) generator.addShadowCaster(mesh, false);
    this.shadowGenerator = generator;
  }

  dispose(): void {
    this.disposeShafts();
    this.ssao?.dispose(true);
    this.ssao = null;
    this.shadowGenerator?.dispose();
    this.pipeline.dispose();
  }
}
