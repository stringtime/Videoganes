import {
  Color3,
  Color4,
  Constants,
  DirectionalLight,
  DynamicTexture,
  HDRFiltering,
  HemisphericLight,
  CreateSphere,
  RawCubeTexture,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  type Mesh,
} from './babylon.js';
import { buildSkyCubeFaces, domeRowElevation, skyColorAt, skyGradientStops, type SkyGradientStop } from './skyGradient.js';

export interface DaylightOptions {
  /** Direction the sunlight travels (pointing from the sun to the ground). */
  sunDirection?: Vector3;
  sunIntensity?: number;
  ambientIntensity?: number;
  zenithColor?: string;
  horizonColor?: string;
  groundColor?: string;
  fogDensity?: number;
  /** Edge length of the environment cube map faces (power of two). */
  reflectionSize?: number;
  environmentIntensity?: number;
}

/** State of the image-based lighting derived from the sky. */
export type EnvironmentLightingState = 'pending' | 'prefiltered' | 'disabled';

/**
 * Static daylight setup built only from core, WGSL-capable features
 * (no CDN downloads, no GLSL-only materials):
 * - gradient sky dome
 * - sun (directional light, shadow source) + hemispheric fill light
 * - environment cube generated on the CPU from the same gradient as the sky
 *   dome, GGX-prefiltered once on the GPU (image-based lighting)
 * - exponential fog matched to the horizon color
 */
export class DaylightEnvironment {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  readonly sky: Mesh;
  readonly environmentCube: RawCubeTexture;
  private lightingState: EnvironmentLightingState = 'pending';
  private disposed = false;

  constructor(
    readonly scene: Scene,
    options: DaylightOptions = {},
  ) {
    const horizon = options.horizonColor ?? '#c9dcec';
    const zenith = options.zenithColor ?? '#3f78c4';
    const ground = options.groundColor ?? '#6b6a5a';

    scene.clearColor = Color4.FromHexString(`${horizon}ff`);
    scene.ambientColor = new Color3(0, 0, 0);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = options.fogDensity ?? 0.0045;
    scene.fogColor = Color3.FromHexString(horizon);

    this.sun = new DirectionalLight(
      'sun',
      (options.sunDirection ?? new Vector3(-0.35, -0.8, 0.55)).normalize(),
      scene,
    );
    this.sun.intensity = options.sunIntensity ?? 2.6;
    this.sun.diffuse = Color3.FromHexString('#fff3e0');
    this.sun.position = this.sun.direction.scale(-120);

    this.ambient = new HemisphericLight('sky-fill', new Vector3(0, 1, 0), scene);
    this.ambient.intensity = options.ambientIntensity ?? 0.55;
    this.ambient.diffuse = Color3.FromHexString(zenith).scale(0.5).add(Color3.FromHexString(horizon).scale(0.5));
    this.ambient.groundColor = Color3.FromHexString(ground);

    const stops = skyGradientStops({ zenith, horizon, ground });
    this.sky = this.createSkyDome(stops);
    scene.environmentIntensity = options.environmentIntensity ?? 1;

    // Why not a ReflectionProbe: a render-target cube used as environment
    // texture produced scattered dark pixels on rough PBR surfaces (seen on
    // WebGPU/Intel and WebGL 2/SwiftShader, with and without prefiltering).
    // A CPU-generated cube of the same gradient is deterministic, needs no
    // extra render pass and showed no such artifacts.
    const size = options.reflectionSize ?? 64;
    this.environmentCube = new RawCubeTexture(
      scene,
      buildSkyCubeFaces(stops, size),
      size,
      Constants.TEXTUREFORMAT_RGBA,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true,
      false,
      Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
    );
    this.environmentCube.name = 'sky-environment';
    this.environmentCube.gammaSpace = true; // sRGB bytes; the filter outputs linear HDR

    // The environment texture is only assigned once it is prefiltered. Until
    // then (a few frames) and if prefiltering fails, PBR materials are lit by
    // the sun and the hemispheric light alone.
    void this.prefilterEnvironment();
  }

  get environmentLighting(): EnvironmentLightingState {
    return this.lightingState;
  }

  private async prefilterEnvironment(): Promise<void> {
    const texture = this.environmentCube;
    try {
      const filtering = new HDRFiltering(this.scene.getEngine(), { quality: 256 });
      await filtering.prefilter(texture);
      if (this.disposed) return;
      this.scene.environmentTexture = texture;
      this.lightingState = 'prefiltered';
    } catch (error) {
      if (this.disposed) return;
      this.lightingState = 'disabled';
      console.warn('[reality] environment prefiltering failed, image-based lighting disabled', error);
    }
  }

  private createSkyDome(stops: readonly SkyGradientStop[]): Mesh {
    const scene = this.scene;
    const sky = CreateSphere('sky-dome', { diameter: 1000, segments: 24, sideOrientation: 1 }, scene);
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;

    const rows = 256;
    const texture = new DynamicTexture('sky-gradient', { width: 4, height: rows }, scene, false);
    const ctx = texture.getContext();
    // Sphere UV: v = 0 at the bottom pole, v = 1 at the top. Canvas y=0 is the top.
    for (let row = 0; row < rows; row++) {
      const [r, g, b] = skyColorAt(stops, domeRowElevation(row, rows));
      ctx.fillStyle = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
      ctx.fillRect(0, row, 4, 1);
    }
    texture.update(false);
    texture.wrapU = Texture.CLAMP_ADDRESSMODE;
    texture.wrapV = Texture.CLAMP_ADDRESSMODE;

    const material = new StandardMaterial('sky-material', scene);
    material.disableLighting = true;
    material.emissiveTexture = texture;
    material.backFaceCulling = false;
    material.fogEnabled = false;
    sky.material = material;
    return sky;
  }

  dispose(): void {
    this.disposed = true;
    if (this.scene.environmentTexture === this.environmentCube) {
      this.scene.environmentTexture = null;
    }
    this.environmentCube.dispose();
    this.sky.dispose(false, true);
    this.ambient.dispose();
    this.sun.dispose();
  }
}
