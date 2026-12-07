import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  MeshBuilder,
  ReflectionProbe,
  RenderTargetTexture,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  type Mesh,
} from '@babylonjs/core';

export interface DaylightOptions {
  /** Direction the sunlight travels (pointing from the sun to the ground). */
  sunDirection?: Vector3;
  sunIntensity?: number;
  ambientIntensity?: number;
  zenithColor?: string;
  horizonColor?: string;
  groundColor?: string;
  fogDensity?: number;
  /** Resolution of the environment reflection cube map. */
  reflectionSize?: number;
}

/**
 * Static daylight setup built only from core, WGSL-capable features
 * (no CDN downloads, no GLSL-only materials):
 * - gradient sky dome
 * - sun (directional light, shadow source) + hemispheric fill light
 * - environment reflections captured once from the sky by a reflection probe
 * - exponential fog matched to the horizon color
 */
export class DaylightEnvironment {
  readonly sun: DirectionalLight;
  readonly ambient: HemisphericLight;
  readonly sky: Mesh;
  readonly probe: ReflectionProbe;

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

    this.sky = this.createSkyDome(zenith, horizon, ground);

    this.probe = new ReflectionProbe('sky-probe', options.reflectionSize ?? 128, scene, true);
    this.probe.renderList?.push(this.sky);
    this.probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    scene.environmentTexture = this.probe.cubeTexture;
    scene.environmentIntensity = 0.9;
  }

  private createSkyDome(zenith: string, horizon: string, ground: string): Mesh {
    const scene = this.scene;
    const sky = MeshBuilder.CreateSphere('sky-dome', { diameter: 1000, segments: 24, sideOrientation: 1 }, scene);
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;

    const texture = new DynamicTexture('sky-gradient', { width: 4, height: 256 }, scene, false);
    const ctx = texture.getContext();
    // Sphere UV: v = 0 at the bottom pole, v = 1 at the top. Canvas y=0 is the top.
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, zenith);
    gradient.addColorStop(0.42, horizon);
    gradient.addColorStop(0.5, horizon);
    gradient.addColorStop(0.56, ground);
    gradient.addColorStop(1, ground);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 4, 256);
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
    this.probe.dispose();
    this.sky.dispose(false, true);
    this.ambient.dispose();
    this.sun.dispose();
  }
}
