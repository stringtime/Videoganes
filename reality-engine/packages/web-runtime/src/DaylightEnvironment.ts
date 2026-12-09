import {
  Color3,
  Color4,
  Constants,
  CreateDisc,
  DirectionalLight,
  DynamicTexture,
  HDRFiltering,
  HemisphericLight,
  CreateSphere,
  Mesh,
  RawCubeTexture,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
} from './babylon.js';
import { buildSkyCubeFaces, domeRowElevation, skyColorAt, type Rgb, type SkyGradientStop } from './skyGradient.js';
import { dayLightingAt, elevationDegrees, skyDifference, type DayLighting, type SkyState, type SolarOptions } from './dayCycle.js';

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
}

/** State of the image-based lighting derived from the sky. */
export type EnvironmentLightingState = 'pending' | 'prefiltered' | 'disabled';

const DOME_RADIUS = 500;
const DOME_INTERVAL_MS = 100;

function color3(rgb: Rgb): Color3 {
  return new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
}

function stopsFor(sky: SkyState): SkyGradientStop[] {
  const DEG = Math.PI / 180;
  return [
    { elevation: -90 * DEG, color: sky.ground },
    { elevation: -10 * DEG, color: sky.ground },
    { elevation: 0, color: sky.horizon },
    { elevation: 14 * DEG, color: sky.horizon },
    { elevation: 90 * DEG, color: sky.zenith },
  ];
}

/**
 * Sky and lighting for a time of day, built only from core, WGSL-capable
 * features (no downloads, no GLSL-only materials):
 * - gradient sky dome, with sun and moon discs
 * - one directional light (sun by day, moon by night; the shadow source) and
 *   a hemispheric fill light
 * - environment cube generated on the CPU from the same gradient as the dome,
 *   GGX-prefiltered on the GPU (image-based lighting)
 * - exponential fog matched to the horizon color
 *
 * `setTime` is cheap per frame (lights, fog, disc positions). The dome texture
 * is redrawn at most every 100 ms and only when the sky changed; the
 * environment cube is rebuilt and prefiltered at most every 2 s and only when
 * the sky changed visibly – never two prefilter passes at once.
 */
export class DaylightEnvironment {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  readonly sky: Mesh;
  readonly sunDisc: Mesh;
  readonly moonDisc: Mesh;
  private environment: RawCubeTexture | null = null;
  private readonly filtering: HDRFiltering;
  private readonly domeTexture: DynamicTexture;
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

    this.domeTexture = new DynamicTexture('sky-gradient', { width: 4, height: 256 }, scene, false);
    this.domeTexture.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.domeTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.sky = this.createSkyDome();
    this.sunDisc = this.createDisc('sun-disc', 16, '#fff2c8');
    this.moonDisc = this.createDisc('moon-disc', 10, '#dfe6ff');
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

    this.placeDisc(this.sunDisc, lighting.sun, light.body === 'sun' ? color3(light.color) : null);
    this.placeDisc(this.moonDisc, lighting.moon, lighting.sunElevation >= 4 ? null : undefined);

    if (force || ((this.domeSky === null || skyDifference(sky, this.domeSky) >= 1) && nowMs - this.domeAt >= DOME_INTERVAL_MS)) {
      this.drawDome(sky);
      this.domeSky = sky;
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

  /**
   * Discs sit on the dome along the body's direction, visible while above
   * −3°. `tint` recolors the sun (orange at sunset); for the moon, `null`
   * hides it by day and `undefined` shows it.
   */
  private placeDisc(disc: Mesh, toward: readonly [number, number, number], tint: Color3 | null | undefined): void {
    const visible = elevationDegrees(toward) > -3 && tint !== null;
    disc.setEnabled(visible);
    if (!visible) return;
    disc.position.set(toward[0] * DOME_RADIUS * 0.9, toward[1] * DOME_RADIUS * 0.9, toward[2] * DOME_RADIUS * 0.9);
    if (tint) (disc.material as StandardMaterial).emissiveColor = tint.add(new Color3(0.15, 0.15, 0.15));
  }

  private drawDome(sky: SkyState): void {
    const stops = stopsFor(sky);
    const ctx = this.domeTexture.getContext();
    const rows = 256;
    // Sphere UV: v = 0 at the bottom pole, v = 1 at the top. Canvas y=0 is the top.
    for (let row = 0; row < rows; row++) {
      const [r, g, b] = skyColorAt(stops, domeRowElevation(row, rows));
      ctx.fillStyle = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
      ctx.fillRect(0, row, 4, 1);
    }
    this.domeTexture.update(false);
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
      buildSkyCubeFaces(stopsFor(sky), size),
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

  private createSkyDome(): Mesh {
    const scene = this.scene;
    const sky = CreateSphere('sky-dome', { diameter: DOME_RADIUS * 2, segments: 24, sideOrientation: 1 }, scene);
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;
    const material = new StandardMaterial('sky-material', scene);
    material.disableLighting = true;
    material.emissiveTexture = this.domeTexture;
    material.backFaceCulling = false;
    material.fogEnabled = false;
    sky.material = material;
    return sky;
  }

  private createDisc(name: string, radius: number, color: string): Mesh {
    const disc = CreateDisc(name, { radius, tessellation: 32 }, this.scene);
    disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    disc.infiniteDistance = true;
    disc.isPickable = false;
    disc.applyFog = false;
    const material = new StandardMaterial(`${name}-material`, this.scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString(color);
    material.fogEnabled = false;
    material.backFaceCulling = false;
    disc.material = material;
    return disc;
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
    this.ambient.dispose();
    this.sun.dispose();
  }
}
