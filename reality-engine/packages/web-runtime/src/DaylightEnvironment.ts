import {
  Color3,
  Color4,
  Constants,
  CreateDisc,
  DirectionalLight,
  HDRFiltering,
  HemisphericLight,
  Mesh,
  RawCubeTexture,
  RawTexture,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from './babylon.js';
import { buildSkyCubeFaces, type Rgb } from './skyGradient.js';
import {
  dayLightingAt,
  elevationDegrees,
  skyDifference,
  type DayLighting,
  type Direction,
  type SkyState,
  type SolarOptions,
} from './dayCycle.js';
import { cloudCapGeometry, cloudTexture, environmentStops, paintSkyDome, radialFadeTexture, skyDomeGeometry } from './skyDome.js';

export interface DaylightOptions extends SolarOptions {
  /** Time of day at start (hours). Default 10. */
  hours?: number;
  /** Edge length of the environment cube map faces (power of two). */
  reflectionSize?: number;
  environmentIntensity?: number;
  /** Minimum real time between two environment-cube rebuilds (ms). Default 2000. */
  environmentIntervalMs?: number;
  /** Rebuild the environment cube only once the sky changed by this much (sRGB 0..255). Default 3. */
  environmentThreshold?: number;
  /** Seed of the cloud pattern. */
  cloudSeed?: number;
  /** Share of clear sky, 0..1 (higher = fewer clouds). Default 0.45. */
  clearSky?: number;
}

/** State of the image-based lighting derived from the sky. */
export type EnvironmentLightingState = 'pending' | 'prefiltered' | 'disabled';

const DOME_INTERVAL_MS = 100;
/** Dome texture size: azimuth × elevation. */
const DOME_WIDTH = 192;
const DOME_HEIGHT = 96;
/** Redraw the dome once sun or moon moved this far (cosine of 0.3°). */
const DOME_MOVE_COS = Math.cos((0.3 * Math.PI) / 180);
/**
 * The dome sits at this share of the camera's far plane: never clipped (its
 * depth along the view axis is at most its radius) and behind nearly all of
 * the world that is still drawn.
 */
const DOME_FAR_SHARE = 0.98;
/** Sun and moon discs: distance (share of the dome radius) and angular radius. */
const DISC_DISTANCE = 0.95;
const SUN_ANGULAR_RADIUS = (2 * Math.PI) / 180;
const MOON_ANGULAR_RADIUS = (1.4 * Math.PI) / 180;
/**
 * Virtual cloud plane: height to half size sets how close to the horizon the
 * layer reaches (here ~3.4°); texture repeats across it and drift (tiles per
 * second). The cap itself lies just inside the dome.
 */
const CLOUD_HEIGHT = 0.06;
const CLOUD_HALF_SIZE = 1;
const CLOUD_DISTANCE = 0.99;
const CLOUD_REPEAT = 8;
const CLOUD_DRIFT = [0.0025, 0.0011] as const;

function color3(rgb: Rgb): Color3 {
  return new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
}

function dot(a: Direction, b: Direction): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Sky and lighting for a time of day, built only from core, WGSL-capable
 * features (no downloads, no GLSL-only materials):
 * - sky dome with a CPU-painted texture: gradient by elevation, halo around
 *   the sun, horizon glow toward the sun, faint moon glow
 * - soft sun and moon discs and a drifting cloud layer tinted by time of day
 * - dome, discs and clouds follow the camera and scale with its far plane, so
 *   they are never clipped (at 0.98 × maxZ) and lie behind the world
 * - one directional light (sun by day, moon by night; the shadow source) and
 *   a hemispheric fill light
 * - environment cube generated on the CPU from the same gradient as the dome,
 *   GGX-prefiltered on the GPU (image-based lighting)
 * - exponential fog matched to the horizon color
 *
 * `setTime` is cheap per frame (lights, fog, disc positions, cloud drift). The
 * dome texture is redrawn at most every 100 ms and only when the sky changed
 * or sun / moon moved; the
 * environment cube is rebuilt and prefiltered at most every 2 s and only when
 * the sky changed visibly – never two prefilter passes at once.
 */
export class DaylightEnvironment {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  readonly sky: Mesh;
  readonly sunDisc: Mesh;
  readonly moonDisc: Mesh;
  readonly clouds: Mesh;
  private environment: RawCubeTexture | null = null;
  private readonly filtering: HDRFiltering;
  private readonly domePixels = new Uint8Array(DOME_WIDTH * DOME_HEIGHT * 4);
  private readonly domeTexture: RawTexture;
  private readonly cloudTexture: RawTexture;
  private readonly cloudFade: RawTexture;
  private readonly discTexture: RawTexture;
  private domeRadius = 0;
  private domeSun: Direction = [0, 1, 0];
  private domeMoon: Direction = [0, -1, 0];
  private cloudClock = -1;
  private lightingState: EnvironmentLightingState = 'pending';
  private disposed = false;
  private current: DayLighting;
  private domeSky: SkyState | null = null;
  private domeAt = -Infinity;
  private environmentSky: SkyState | null = null;
  private environmentAt = -Infinity;
  private environmentBusy = false;
  private environmentRebuilds = 0;

  constructor(
    readonly scene: Scene,
    private readonly options: DaylightOptions = {},
  ) {
    scene.ambientColor = new Color3(0, 0, 0);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.environmentIntensity = options.environmentIntensity ?? 1;

    this.sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
    this.ambient = new HemisphericLight('sky-fill', new Vector3(0, 1, 0), scene);

    this.domeTexture = this.rawTexture('sky-dome', this.domePixels, DOME_WIDTH, DOME_HEIGHT, false);
    this.domeTexture.wrapU = Texture.WRAP_ADDRESSMODE;
    this.domeTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.discTexture = this.rawTexture('sky-disc', radialFadeTexture(64, 0.4, 0.5), 64, 64, true);
    this.cloudTexture = this.rawTexture(
      'clouds',
      cloudTexture(256, { seed: options.cloudSeed ?? 7, clearSky: options.clearSky ?? 0.45 }),
      256,
      256,
      true,
    );
    this.cloudTexture.uScale = this.cloudTexture.vScale = CLOUD_REPEAT;
    // RawTexture clamps by default; the cloud pattern must repeat.
    this.cloudTexture.wrapU = this.cloudTexture.wrapV = Texture.WRAP_ADDRESSMODE;
    this.cloudFade = this.rawTexture('cloud-fade', radialFadeTexture(64, 0.3, 0.5), 64, 64, true);
    this.cloudFade.wrapU = this.cloudFade.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.sky = this.createSkyDome();
    this.sunDisc = this.createDisc('sun-disc', SUN_ANGULAR_RADIUS, '#fff6dc');
    this.moonDisc = this.createDisc('moon-disc', MOON_ANGULAR_RADIUS, '#dfe6ff');
    this.clouds = this.createClouds();
    this.filtering = new HDRFiltering(scene.getEngine(), { quality: 256 });

    this.current = dayLightingAt(options.hours ?? 10, options);
    this.apply(this.current, 0, true);
  }

  get environmentLighting(): EnvironmentLightingState {
    return this.lightingState;
  }

  /** The prefiltered environment cube currently lighting the scene (null until the first one is ready). */
  get environmentCube(): RawCubeTexture | null {
    return this.environment;
  }

  /** Environment cubes built and prefiltered so far. */
  get environmentRebuildCount(): number {
    return this.environmentRebuilds;
  }

  /** Radius of the sky dome in meters (follows the camera's far plane). */
  get skyRadius(): number {
    return this.domeRadius;
  }

  /** Lighting state of the last `setTime`. */
  get lighting(): DayLighting {
    return this.current;
  }

  /** Per frame: move sun and moon, recolor lights and fog; throttled sky and environment rebuilds. */
  setTime(hours: number, nowMs: number): void {
    if (this.disposed) return;
    this.current = dayLightingAt(hours, this.options);
    this.apply(this.current, nowMs, false);
  }

  private apply(lighting: DayLighting, nowMs: number, force: boolean): void {
    const { sky, light } = lighting;
    const scene = this.scene;

    this.sun.direction.set(light.direction[0], light.direction[1], light.direction[2]);
    this.sun.position = this.sun.direction.scale(-120);
    this.sun.diffuse = color3(light.color);
    this.sun.specular = color3(light.color);
    this.sun.intensity = light.intensity;

    this.ambient.diffuse = color3(sky.ambientColor);
    this.ambient.groundColor = color3(sky.ground);
    this.ambient.intensity = sky.ambientIntensity;

    const horizon = color3(sky.horizon);
    scene.fogColor = horizon;
    scene.fogDensity = sky.fogDensity;
    scene.clearColor = new Color4(horizon.r, horizon.g, horizon.b, 1);

    this.fitToCamera();
    this.placeDisc(this.sunDisc, lighting.sun, light.body === 'sun' ? color3(light.color) : null);
    this.placeDisc(this.moonDisc, lighting.moon, lighting.sunElevation >= 4 ? null : undefined);
    // Lighting is off: color = emissive × texture, so the tint goes into the emissive color.
    (this.clouds.material as StandardMaterial).emissiveColor = color3(sky.cloud);
    if (this.cloudClock >= 0) {
      const seconds = Math.min(1, Math.max(0, (nowMs - this.cloudClock) / 1000));
      this.cloudTexture.uOffset = (this.cloudTexture.uOffset + CLOUD_DRIFT[0] * seconds) % 1;
      this.cloudTexture.vOffset = (this.cloudTexture.vOffset + CLOUD_DRIFT[1] * seconds) % 1;
    }
    this.cloudClock = nowMs;

    const domeStale =
      this.domeSky === null ||
      skyDifference(sky, this.domeSky) >= 1 ||
      dot(lighting.sun, this.domeSun) < DOME_MOVE_COS ||
      dot(lighting.moon, this.domeMoon) < DOME_MOVE_COS;
    if (force || (domeStale && nowMs - this.domeAt >= DOME_INTERVAL_MS)) {
      paintSkyDome(this.domePixels, DOME_WIDTH, DOME_HEIGHT, sky, lighting.sun, lighting.moon);
      this.domeTexture.update(this.domePixels);
      this.domeSky = sky;
      this.domeSun = lighting.sun;
      this.domeMoon = lighting.moon;
      this.domeAt = nowMs;
    }
    const threshold = this.options.environmentThreshold ?? 3;
    const interval = this.options.environmentIntervalMs ?? 2000;
    const changed = this.environmentSky === null || skyDifference(sky, this.environmentSky) >= threshold;
    if (!this.environmentBusy && changed && (force || nowMs - this.environmentAt >= interval)) {
      this.environmentSky = sky;
      this.environmentAt = nowMs;
      void this.rebuildEnvironment(sky);
    }
  }

  /** Dome, discs and clouds at 0.98 × the camera's far plane: inside the view, never clipped. */
  private fitToCamera(): void {
    const radius = DOME_FAR_SHARE * (this.scene.activeCamera?.maxZ ?? 1000);
    if (radius === this.domeRadius) return;
    this.domeRadius = radius;
    this.sky.scaling.setAll(radius);
    this.sunDisc.scaling.setAll(radius);
    this.moonDisc.scaling.setAll(radius);
    this.clouds.scaling.setAll(radius);
  }

  /**
   * Discs sit inside the dome along the body's direction, visible while above
   * −3°. `tint` recolors the sun (orange at sunset); for the moon, `null`
   * hides it by day and `undefined` shows it.
   */
  private placeDisc(disc: Mesh, toward: Direction, tint: Color3 | null | undefined): void {
    const visible = elevationDegrees(toward) > -3 && tint !== null;
    disc.setEnabled(visible);
    if (!visible) return;
    const distance = this.domeRadius * DISC_DISTANCE;
    disc.position.set(toward[0] * distance, toward[1] * distance, toward[2] * distance);
    if (tint) (disc.material as StandardMaterial).emissiveColor = tint.add(new Color3(0.2, 0.2, 0.2));
  }

  /**
   * Why not a ReflectionProbe: a render-target cube used as environment
   * texture produced scattered dark pixels on rough PBR surfaces (seen on
   * WebGPU/Intel and WebGL 2/SwiftShader). A CPU-generated cube of the same
   * gradient is deterministic, needs no extra render pass and showed no such
   * artifacts. A new cube is prefiltered and swapped in; the old one is then
   * released. Until the first is ready (a few frames) and if prefiltering
   * fails, PBR materials are lit by the two lights alone.
   */
  private async rebuildEnvironment(sky: SkyState): Promise<void> {
    this.environmentBusy = true;
    const size = this.options.reflectionSize ?? 64;
    const cube = new RawCubeTexture(
      this.scene,
      buildSkyCubeFaces(environmentStops(sky), size),
      size,
      Constants.TEXTUREFORMAT_RGBA,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true,
      false,
      Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
    );
    cube.name = 'sky-environment';
    cube.gammaSpace = true; // sRGB bytes; the filter outputs linear HDR
    try {
      await this.filtering.prefilter(cube);
      if (this.disposed) {
        cube.dispose();
        return;
      }
      const previous = this.environment;
      this.scene.environmentTexture = cube;
      this.environment = cube;
      previous?.dispose();
      this.environmentRebuilds++;
      this.lightingState = 'prefiltered';
    } catch (error) {
      cube.dispose();
      if (this.disposed) return;
      if (this.lightingState === 'pending') this.lightingState = 'disabled';
      console.warn('[reality] environment prefiltering failed, keeping the previous lighting', error);
    } finally {
      this.environmentBusy = false;
    }
  }

  private rawTexture(name: string, data: Uint8Array, width: number, height: number, mipmaps: boolean): RawTexture {
    const texture = new RawTexture(
      data,
      width,
      height,
      Constants.TEXTUREFORMAT_RGBA,
      this.scene,
      mipmaps,
      false,
      mipmaps ? Constants.TEXTURE_TRILINEAR_SAMPLINGMODE : Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
    );
    texture.name = name;
    return texture;
  }

  private skyMaterial(name: string): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.disableLighting = true;
    material.backFaceCulling = false;
    material.fogEnabled = false;
    material.disableDepthWrite = true;
    return material;
  }

  private skyMesh(mesh: Mesh): Mesh {
    mesh.infiniteDistance = true;
    mesh.isPickable = false;
    mesh.applyFog = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }

  /** Unit dome (scaled in `fitToCamera`); opaque, drawn after the world, writes no depth. */
  private createSkyDome(): Mesh {
    const geometry = skyDomeGeometry();
    const dome = new Mesh('sky-dome', this.scene);
    const data = new VertexData();
    data.positions = geometry.positions;
    data.uvs = geometry.uvs;
    data.indices = geometry.indices;
    data.applyToMesh(dome);
    const material = this.skyMaterial('sky-material');
    material.emissiveTexture = this.domeTexture;
    dome.material = material;
    return this.skyMesh(dome);
  }

  /** Billboard disc of a unit dome (scaled in `fitToCamera`); soft-edged, blended before the clouds. */
  private createDisc(name: string, angularRadius: number, color: string): Mesh {
    const disc = CreateDisc(name, { radius: Math.tan(angularRadius) * DISC_DISTANCE, tessellation: 32 }, this.scene);
    disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    disc.alphaIndex = 0;
    const material = this.skyMaterial(`${name}-material`);
    material.emissiveColor = Color3.FromHexString(color);
    material.diffuseColor = new Color3(0, 0, 0);
    material.opacityTexture = this.discTexture;
    disc.material = material;
    return this.skyMesh(disc);
  }

  /**
   * Cloud layer: a cap just inside the dome, textured like a flat layer
   * above the camera (see `cloudCapGeometry`), scaled in `fitToCamera`. Its
   * texture tiles and drifts; a radial mask fades it out toward the horizon.
   * Tinted per time of day; blended after the sun and moon discs.
   */
  private createClouds(): Mesh {
    const clouds = new Mesh('clouds', this.scene);
    const geometry = cloudCapGeometry({ height: CLOUD_HEIGHT, halfSize: CLOUD_HALF_SIZE, radius: CLOUD_DISTANCE });
    const data = new VertexData();
    data.positions = geometry.positions;
    data.uvs = geometry.uvs;
    data.indices = geometry.indices;
    data.applyToMesh(clouds);
    clouds.alphaIndex = 1;
    const material = this.skyMaterial('clouds-material');
    material.diffuseTexture = this.cloudTexture;
    this.cloudTexture.hasAlpha = true;
    material.useAlphaFromDiffuseTexture = true;
    material.opacityTexture = this.cloudFade;
    material.specularColor = new Color3(0, 0, 0);
    clouds.material = material;
    return this.skyMesh(clouds);
  }

  dispose(): void {
    this.disposed = true;
    if (this.environment && this.scene.environmentTexture === this.environment) {
      this.scene.environmentTexture = null;
    }
    this.environment?.dispose();
    this.sky.dispose(false, true);
    this.sunDisc.dispose(false, true);
    this.moonDisc.dispose(false, true);
    this.clouds.dispose(false, true);
    for (const texture of [this.domeTexture, this.discTexture, this.cloudTexture, this.cloudFade]) texture.dispose();
    this.ambient.dispose();
    this.sun.dispose();
  }
}
