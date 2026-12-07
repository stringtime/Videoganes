import {
  Color3,
  Constants,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Quaternion,
  StandardMaterial,
  Vector3,
  Vector4,
  VertexData,
  type AbstractMesh,
  type Scene,
  type Texture,
} from '@babylonjs/core';
import { Random, vec3 } from '@reality/engine-core';
import type { StaticBox } from '@reality/shared-game-logic';
import { DaylightEnvironment, createNormalMap, type DaylightOptions, type RenderQuality } from '@reality/web-runtime';
import type { MissionDef, Theme, WallDef } from './data.js';
import {
  barkTexture,
  campGround,
  campWood,
  concrete,
  coneTexture,
  doorTexture,
  fernTexture,
  grassTexture,
  jungleGround,
  metalFloor,
  metalWall,
  rockTexture,
} from './textures.js';

const TREE_COLLIDER = 0.4;

export type AmbientKind = 'spore' | 'dust' | 'ember';

export interface Fire {
  x: number;
  z: number;
  light: PointLight;
}

export interface WorldFrame {
  /** Seconds since start (for blinking / flicker). */
  t: number;
  /** An objective of kind "hold" is running (bunker alarm). */
  holdActive: boolean;
}

export interface MissionWorld {
  environment: DaylightEnvironment;
  /** Every static collider (walls, trees, crates, tents …). Doors are removed from it when opened. */
  boxes: StaticBox[];
  ambient: AmbientKind;
  fires: readonly Fire[];
  /** Where the extraction shuttle sits; `airborne` = it lands during the last objective. */
  shuttleSpot: { x: number; z: number; yaw: number; airborne: boolean };
  update(frame: WorldFrame): void;
  /** Removes the door's meshes and returns its colliders (already taken out of `boxes`). */
  openDoor(id: string): StaticBox[];
  dispose(): void;
}

const linear = (hex: string): Color3 => Color3.FromHexString(hex).toLinearSpace();

function boxCollider(cx: number, cz: number, w: number, d: number, h: number): StaticBox {
  return { min: vec3(cx - w / 2, 0, cz - d / 2), max: vec3(cx + w / 2, h, cz + d / 2) };
}

/** Thin instances from a list of transforms (+ optional colour); one draw call per mesh. */
function setInstances(mesh: Mesh, items: ReadonlyArray<{ m: Matrix; c?: Color3 }>): void {
  const matrices = new Float32Array(items.length * 16);
  items.forEach((item, i) => item.m.copyToArray(matrices, i * 16));
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
  if (items.some((item) => item.c)) {
    const colors = new Float32Array(items.length * 4);
    items.forEach((item, i) => {
      const c = item.c ?? Color3.White();
      colors.set([c.r, c.g, c.b, 1], i * 4);
    });
    mesh.thinInstanceSetBuffer('color', colors, 4, true);
  }
  mesh.isPickable = false;
  if (items.length === 0) mesh.setEnabled(false);
}

const trs = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, pitch = 0, roll = 0): Matrix =>
  Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.FromEulerAngles(pitch, yaw, roll), new Vector3(x, y, z));

/** Three vertical quads crossed at 60°, origin at the bottom centre (ferns, grass). */
function crossedQuads(name: string, scene: Scene): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const c = Math.cos(a) * 0.5;
    const s = Math.sin(a) * 0.5;
    const base = k * 4;
    positions.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);
  return mesh;
}

/** Sky, sun and fog per theme. */
const ATMOSPHERE: Record<Theme, DaylightOptions & { sunColor: string; ambientGround: string }> = {
  jungle: {
    zenithColor: '#4d7a72', horizonColor: '#9bb48c', groundColor: '#3b4a30',
    sunDirection: new Vector3(-0.35, -0.8, -0.25), sunIntensity: 2.3, ambientIntensity: 0.7, fogDensity: 0.024,
    sunColor: '#ffe8b8', ambientGround: '#26341c',
  },
  // Indoors: the "sun" is the overhead lighting, fog is dust in the stale air.
  metal: {
    zenithColor: '#0c0f0e', horizonColor: '#1a201d', groundColor: '#0c0f0e',
    sunDirection: new Vector3(-0.2, -1, -0.3), sunIntensity: 2.4, ambientIntensity: 1.6, fogDensity: 0.022,
    sunColor: '#d8ece4', ambientGround: '#2a302c',
  },
  // Dusk: low orange sun from the west, long shadows.
  camp: {
    zenithColor: '#2c2c4a', horizonColor: '#b8684a', groundColor: '#3a2418',
    sunDirection: new Vector3(0.9, -0.22, -0.2), sunIntensity: 3, ambientIntensity: 0.6, fogDensity: 0.008,
    sunColor: '#ffb46a', ambientGround: '#2e1c14',
  },
};

class WorldBuilder {
  readonly rng: Random;
  readonly boxes: StaticBox[] = [];
  readonly meshes: AbstractMesh[] = [];
  readonly lights: PointLight[] = [];
  readonly doors = new Map<string, { meshes: Mesh[]; boxes: StaticBox[] }>();
  readonly W: number;
  readonly D: number;

  constructor(
    readonly scene: Scene,
    readonly mission: MissionDef,
    readonly quality: RenderQuality,
    seed: string,
  ) {
    this.rng = new Random(`${seed}:${mission.id}`);
    this.W = mission.width;
    this.D = mission.depth;
  }

  keep<T extends AbstractMesh>(mesh: T, castShadow = false): T {
    this.meshes.push(mesh);
    mesh.isPickable = false;
    if (castShadow) this.quality.addShadowCaster(mesh);
    return mesh;
  }

  private readonly normalMaps = new Map<Texture, Texture>();

  /**
   * PBR material; a canvas texture also gets a derived normal map, so its
   * painted cracks, planks and plates catch the light as real relief.
   */
  pbr(name: string, color: string | Texture, roughness = 0.9, metallic = 0, relief = 2): PBRMaterial {
    const m = new PBRMaterial(name, this.scene);
    if (typeof color === 'string') m.albedoColor = linear(color);
    else {
      m.albedoTexture = color;
      if (color instanceof DynamicTexture && relief > 0) {
        let normal = this.normalMaps.get(color);
        if (!normal) {
          normal = createNormalMap(this.scene, color, relief);
          this.normalMaps.set(color, normal);
        }
        m.bumpTexture = normal;
      }
    }
    m.roughness = roughness;
    m.metallic = metallic;
    return m;
  }

  glow(name: string, color: string): StandardMaterial {
    const m = new StandardMaterial(name, this.scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.FromHexString(color);
    return m;
  }

  ground(texture: Texture, roughness: number, metallic = 0): void {
    const w = this.W + 90;
    const d = this.D + 90;
    const ground = this.keep(MeshBuilder.CreateGround('ground', { width: w, height: d }, this.scene));
    ground.position.set(this.W / 2, 0, this.D / 2);
    texture.uScale = w / 10;
    texture.vScale = d / 10;
    const m = this.pbr('ground', texture, roughness, metallic);
    m.environmentIntensity = 0.5;
    ground.material = m;
    ground.receiveShadows = true;
    ground.freezeWorldMatrix();
  }

  /** Box with world-scaled UVs (texture repeats every `tile` metres). */
  box(name: string, cx: number, cy: number, cz: number, w: number, h: number, d: number, tile = 3): Mesh {
    const u = (len: number): number => Math.max(1, Math.round(len / tile));
    const faceUV = [
      new Vector4(0, 0, u(w), u(h)), new Vector4(0, 0, u(w), u(h)),
      new Vector4(0, 0, u(d), u(h)), new Vector4(0, 0, u(d), u(h)),
      new Vector4(0, 0, u(w), u(d)), new Vector4(0, 0, u(w), u(d)),
    ];
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d, faceUV, wrap: true }, this.scene);
    mesh.position.set(cx, cy, cz);
    return mesh;
  }

  /**
   * Mission walls. Doors become separate meshes so they can be removed; all other
   * walls of one material are merged into a single mesh (one draw call).
   */
  walls(heightOf: (w: WallDef) => number, materialOf: (w: WallDef, h: number) => PBRMaterial, doorMat: PBRMaterial): void {
    const groups = new Map<PBRMaterial, Mesh[]>();
    for (const [i, w] of this.mission.walls.entries()) {
      const h = heightOf(w);
      const cx = w.x + w.w / 2;
      const cz = w.z + w.d / 2;
      const mesh = this.box(`wall-${i}`, cx, h / 2, cz, w.w, h, w.d, w.door ? 100 : 3);
      const collider = boxCollider(cx, cz, w.w, w.d, h);
      this.boxes.push(collider);
      if (w.door) {
        mesh.material = doorMat;
        mesh.receiveShadows = true;
        this.keep(mesh, true);
        const door = this.doors.get(w.door) ?? { meshes: [], boxes: [] };
        door.meshes.push(mesh);
        door.boxes.push(collider);
        this.doors.set(w.door, door);
        continue;
      }
      const material = materialOf(w, h);
      const list = groups.get(material) ?? [];
      list.push(mesh);
      groups.set(material, list);
    }
    for (const [material, list] of groups) {
      const merged = Mesh.MergeMeshes(list, true, true);
      if (!merged) continue;
      merged.name = `walls-${material.name}`;
      merged.material = material;
      merged.receiveShadows = true;
      merged.freezeWorldMatrix();
      this.keep(merged, true);
    }
  }

  blocked(x: number, z: number, r: number): boolean {
    for (const b of this.boxes) {
      const nx = Math.max(b.min.x, Math.min(x, b.max.x));
      const nz = Math.max(b.min.z, Math.min(z, b.max.z));
      if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return true;
    }
    return false;
  }

  nearPath(x: number, z: number, r: number): boolean {
    const s = this.mission.spawn;
    if (Math.hypot(x - s.x, z - s.z) < 6 + r) return true;
    for (const o of this.mission.objectives) if ('x' in o && Math.hypot(x - o.x, z - o.z) < o.r + 2 + r) return true;
    for (const [, x2, z2] of this.mission.enemies) if (Math.hypot(x - x2, z - z2) < 1.5 + r) return true;
    return false;
  }

  scatter(count: number, r: number, random: Random, place: (x: number, z: number) => void, margin = 1): void {
    let placed = 0;
    for (let t = 0; t < count * 12 && placed < count; t++) {
      const x = random.range(margin, this.W - margin);
      const z = random.range(margin, this.D - margin);
      if (this.blocked(x, z, r) || this.nearPath(x, z, r)) continue;
      place(x, z);
      placed++;
    }
  }

  instanced(name: string, mesh: Mesh, material: PBRMaterial | StandardMaterial, items: ReadonlyArray<{ m: Matrix; c?: Color3 }>, castShadow: boolean): Mesh {
    mesh.name = name;
    mesh.material = material;
    mesh.receiveShadows = true;
    setInstances(mesh, items);
    return this.keep(mesh, castShadow && items.length > 0);
  }

  pointLight(name: string, color: string, x: number, y: number, z: number, intensity: number, range: number): PointLight {
    const light = new PointLight(name, new Vector3(x, y, z), this.scene);
    light.diffuse = Color3.FromHexString(color);
    light.intensity = intensity;
    light.range = range;
    this.lights.push(light);
    return light;
  }

  lastObjectiveSpot(): { x: number; z: number } {
    const exit = this.mission.objectives[this.mission.objectives.length - 1];
    return exit && 'x' in exit ? exit : { x: this.W - 5, z: this.D - 5 };
  }
}

// ------------------------------------------------------------------ themes

function buildJungle(b: WorldBuilder): Pick<MissionWorld, 'shuttleSpot'> & { update: (f: WorldFrame) => void } {
  const { scene, rng, W, D } = b;
  b.ground(jungleGround(scene, rng.fork('ground')), 0.96);
  const rockTex = rockTexture(scene, rng.fork('rock'));
  const wallMat = b.pbr('ruin-wall', rockTex, 0.9);
  b.walls(() => 3.6, () => wallMat, wallMat);

  const caps = b.mission.walls.map((w) => ({ m: trs(w.x + w.w / 2, 3.68, w.z + w.d / 2, 0, w.w + 0.3, 0.25, w.d + 0.3) }));
  b.instanced('moss-caps', MeshBuilder.CreateBox('moss-caps', { size: 1 }, scene), b.pbr('moss', '#3e5c2c', 0.95), caps, true);

  const exit = b.lastObjectiveSpot();
  // Parked just beyond the north edge, nose toward the landing zone, so the zone stays walkable.
  const shuttleSpot = { x: exit.x - 1, z: D + 2.5, yaw: Math.PI + 0.25, airborne: false };

  const trunks: Array<{ m: Matrix }> = [];
  const roots: Array<{ m: Matrix }> = [];
  const crowns: Array<{ m: Matrix; c: Color3 }> = [];
  const vines: Array<{ m: Matrix }> = [];
  const crownColors = ['#2b4a22', '#355a28', '#24401c', '#3e6a2c'].map(linear);
  const treeRng = rng.fork('trees');
  const tree = (x: number, z: number, big: boolean): void => {
    const h = big ? treeRng.range(14, 18) : treeRng.range(9, 14);
    const s = big ? 1.5 : 1;
    trunks.push({ m: trs(x, 0, z, treeRng.range(0, 6), s, h, s) });
    for (let k = 0; k < 4; k++) {
      const a = k * 1.57 + treeRng.range(-0.3, 0.3);
      roots.push({ m: trs(x + Math.sin(a) * 0.45, 0.5, z + Math.cos(a) * 0.45, a, 0.35, 1.1, 0.9, 0.45) });
    }
    for (let k = 0; k < 4; k++) {
      const r = treeRng.range(2.2, 3.6) * (big ? 1.4 : 1);
      crowns.push({
        m: trs(x + treeRng.range(-1.6, 1.6), h - treeRng.range(0, 2.5) + k * 0.4, z + treeRng.range(-1.6, 1.6), treeRng.range(0, 6), r, r * treeRng.range(0.45, 0.65), r),
        c: crownColors[k % 4]!,
      });
    }
    for (let k = 0; k < 3; k++) vines.push({ m: trs(x + treeRng.range(-1.5, 1.5), h - 4, z + treeRng.range(-1.5, 1.5), 0, 1, treeRng.range(3, 6), 1) });
  };
  b.scatter(46, 3, treeRng, (x, z) => {
    tree(x, z, false);
    b.boxes.push(boxCollider(x, z, TREE_COLLIDER * 2, TREE_COLLIDER * 2, 9));
  });
  // A dense band of big trees just outside the playable rectangle hides the map edge
  // (along the rectangle, not an ellipse, so no collider-less tree stands inside).
  const perimeter = 2 * (W + D);
  for (let k = 0; k < 80; k++) {
    let t = ((k + treeRng.range(0, 0.6)) / 80) * perimeter;
    const out = treeRng.range(4, 11);
    let x: number;
    let z: number;
    if (t < W) [x, z] = [t, -out];
    else if ((t -= W) < D) [x, z] = [W + out, t];
    else if ((t -= D) < W) [x, z] = [W - t, D + out];
    else [x, z] = [-out, D - (t - W)];
    if (Math.hypot(x - shuttleSpot.x, z - shuttleSpot.z) < 9) continue;
    tree(x, z, true);
  }

  const trunk = MeshBuilder.CreateCylinder('trunks', { diameterTop: 0.52, diameterBottom: 0.84, height: 1, tessellation: 8 }, scene);
  trunk.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
  const bark = barkTexture(scene, rng.fork('bark'));
  bark.vScale = 4;
  b.instanced('trunks', trunk, b.pbr('bark', bark, 0.95), trunks, true);
  b.instanced('roots', MeshBuilder.CreateCylinder('roots', { diameterTop: 0, diameterBottom: 2, height: 1, tessellation: 5 }, scene), b.pbr('roots', '#463624', 0.95), roots, true);
  const crownMat = b.pbr('crowns', '#ffffff', 0.85);
  crownMat.albedoColor = Color3.White();
  b.instanced('crowns', MeshBuilder.CreateIcoSphere('crowns', { radius: 1, subdivisions: 1, flat: true }, scene), crownMat, crowns, true);
  const vine = MeshBuilder.CreateCylinder('vines', { diameter: 0.06, height: 1, tessellation: 4 }, scene);
  vine.bakeTransformIntoVertices(Matrix.Translation(0, -0.5, 0));
  b.instanced('vines', vine, b.pbr('vines', '#2e4a20'), vines, false);

  // Ferns: crossed alpha-tested quads, ~900 in one draw call. Gamma tints on purpose.
  const fernRng = rng.fork('ferns');
  const ferns: Array<{ m: Matrix; c: Color3 }> = [];
  const fernTint = ['#d8ecc4', '#c4dcb0', '#e4f2d0'].map((h) => Color3.FromHexString(h));
  b.scatter(900, 0.9, fernRng, (x, z) => {
    const s = fernRng.range(0.9, 1.8);
    ferns.push({ m: trs(x, 0, z, fernRng.range(0, 6), s, fernRng.range(0.7, 1.4), s), c: fernTint[ferns.length % 3]! });
  });
  b.instanced('ferns', crossedQuads('ferns', scene), foliageMaterial(scene, 'fern', fernTexture(scene, rng.fork('fern'))), ferns, false);

  const rockRng = rng.fork('rocks');
  const rocks: Array<{ m: Matrix }> = [];
  b.scatter(90, 1.2, rockRng, (x, z) => {
    const s = rockRng.range(0.3, 0.9);
    rocks.push({ m: trs(x, s * 0.25, z, rockRng.range(0, 6), s, s * 0.6, s * rockRng.range(0.8, 1.3)) });
  });
  b.instanced('rocks', MeshBuilder.CreateIcoSphere('rocks', { radius: 1, subdivisions: 1, flat: true }, scene), b.pbr('rocks', rockTex, 0.9), rocks, true);

  // Signal relay (objective 1) with a blinking light.
  const relay = b.mission.objectives[0];
  const at = relay && 'x' in relay ? relay : { x: W / 2, z: D / 2 };
  const metal = b.pbr('relay-metal', '#2a2e2a', 0.5, 0.6);
  const pole = b.keep(MeshBuilder.CreateCylinder('relay-pole', { diameterTop: 0.16, diameterBottom: 0.24, height: 3.4, tessellation: 6 }, scene), true);
  pole.position.set(at.x, 1.7, at.z);
  pole.material = metal;
  const base = b.keep(MeshBuilder.CreateBox('relay-base', { width: 0.6, height: 0.4, depth: 0.4 }, scene));
  base.position.set(at.x, 0.2, at.z);
  base.material = metal;
  const beacon = b.keep(MeshBuilder.CreateSphere('relay-light', { diameter: 0.28, segments: 8 }, scene));
  beacon.position.set(at.x, 3.5, at.z);
  beacon.material = b.glow('relay-light', '#ffb090');

  return { shuttleSpot, update: (f) => beacon.setEnabled(Math.sin(f.t * 5) > 0) };
}

function foliageMaterial(scene: Scene, name: string, texture: Texture): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = texture;
  texture.hasAlpha = true;
  m.useAlphaFromAlbedoTexture = true;
  m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  m.alphaCutOff = 0.45;
  m.backFaceCulling = false;
  m.twoSidedLighting = true;
  m.roughness = 0.8;
  m.environmentIntensity = 0.4;
  return m;
}

function buildBunker(b: WorldBuilder): Pick<MissionWorld, 'shuttleSpot'> & { update: (f: WorldFrame) => void } {
  const { scene, rng, W, D } = b;
  const H = 5;
  b.ground(metalFloor(scene, rng.fork('floor')), 0.55, 0.3);
  const wallMat = b.pbr('bunker-wall', metalWall(scene, rng.fork('wall')), 0.5, 0.45);
  const doorMat = b.pbr('blast-door', doorTexture(scene, rng.fork('door')), 0.6, 0.4);
  doorMat.emissiveColor = linear('#401000');
  b.walls(() => H, () => wallMat, doorMat);

  // Outer shell: perimeter walls and a ceiling (no shadow: the "sun" is the ceiling light).
  const shell: Mesh[] = [];
  for (const [cx, cz, w, d] of [
    [W / 2, -1, W + 4, 2], [W / 2, D + 1, W + 4, 2], [-1, D / 2, 2, D], [W + 1, D / 2, 2, D],
  ] as const) shell.push(b.box('shell', cx, H / 2, cz, w, H, d));
  const shellMesh = Mesh.MergeMeshes(shell, true, true);
  if (shellMesh) {
    shellMesh.material = wallMat;
    shellMesh.receiveShadows = true;
    b.keep(shellMesh);
  }
  const ceiling = b.keep(MeshBuilder.CreatePlane('ceiling', { width: W + 4, height: D + 4, sideOrientation: Mesh.DOUBLESIDE }, scene));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(W / 2, H, D / 2);
  ceiling.material = b.pbr('ceiling', '#16191a', 0.8, 0.4);

  // Light strips in the ceiling grid (unlit, feed the bloom).
  const strips: Array<{ m: Matrix }> = [];
  for (let x = 5; x < W; x += 10) for (let z = 6; z < D; z += 12) strips.push({ m: trs(x, H - 0.05, z, 0, 2.6, 0.08, 0.3) });
  b.instanced('light-strips', MeshBuilder.CreateBox('strips', { size: 1 }, scene), b.glow('strip', '#e8fff8'), strips, false);

  // Pipes along long walls.
  const pipes: Array<{ m: Matrix }> = [];
  for (const w of b.mission.walls) {
    if (w.door) continue;
    const long = w.w > w.d;
    const len = long ? w.w : w.d;
    if (len < 3) continue;
    const side = (long ? w.d : w.w) / 2 + 0.12;
    for (const off of [-0.12, 0.12]) {
      for (const s of [-1, 1]) {
        const x = w.x + w.w / 2 + (long ? 0 : s * side);
        const z = w.z + w.d / 2 + (long ? s * side : 0);
        // Cylinder axis is Y; lay it along X or Z.
        pipes.push({ m: trs(x, 4.2 + off * 2, z, 0, 0.18, len, 0.18, long ? 0 : Math.PI / 2, long ? Math.PI / 2 : 0) });
      }
    }
  }
  b.instanced('pipes', MeshBuilder.CreateCylinder('pipes', { diameter: 1, height: 1, tessellation: 8 }, scene), b.pbr('pipes', '#5a5f58', 0.35, 0.8), pipes, false);

  // Crates (cover) with colliders.
  const crateRng = rng.fork('crates');
  const crates: Array<{ m: Matrix; c: Color3 }> = [];
  b.scatter(28, 1.2, crateRng, (x, z) => {
    crates.push({ m: trs(x, 0.5, z, crateRng.range(0, 1.6), crateRng.range(0.8, 1.2), 1, 1), c: crates.length % 2 ? new Color3(0.8, 0.85, 0.8) : Color3.White() });
    b.boxes.push(boxCollider(x, z, 1, 1, 1));
  });
  const crateMat = b.pbr('crates', metalWall(scene, rng.fork('crate')), 0.6, 0.4);
  b.instanced('crates', MeshBuilder.CreateBox('crates', { size: 1 }, scene), crateMat, crates, true);

  // Alarm light (pulses while a hold objective runs) and the data core.
  const alarm = b.pointLight('alarm', '#ff3a1a', 35, 4, 40, 0, 22);
  const coreX = 100;
  const coreZ = 40;
  b.pointLight('core-light', '#5affd0', coreX, 3.5, coreZ, 18, 18);
  const coreMesh = b.keep(MeshBuilder.CreateCylinder('data-core', { diameterTop: 1.2, diameterBottom: 1.6, height: 2.4, tessellation: 12 }, scene), true);
  coreMesh.position.set(coreX, 1.2, coreZ);
  const coreMat = b.pbr('data-core', '#1a2a28', 0.3, 0.6);
  coreMat.emissiveColor = linear('#1aa088');
  coreMesh.material = coreMat;
  b.boxes.push(boxCollider(coreX, coreZ, 1.2, 1.2, 2.4));

  return {
    shuttleSpot: { x: -100, z: -100, yaw: 0, airborne: false },
    update: (f) => {
      alarm.intensity = f.holdActive ? (Math.sin(f.t * 8) > 0 ? 40 : 4) : 0;
    },
  };
}

function buildCamp(b: WorldBuilder): Pick<MissionWorld, 'shuttleSpot' | 'fires'> & { update: (f: WorldFrame) => void } {
  const { scene, rng, W, D } = b;
  b.ground(campGround(scene, rng.fork('ground')), 0.95);
  const wood = b.pbr('camp-wood', campWood(scene, rng.fork('wood')), 0.85);
  const conc = b.pbr('concrete', concrete(scene, rng.fork('concrete')), 0.9);
  const doorMat = b.pbr('cell-door', doorTexture(scene, rng.fork('door')), 0.6, 0.4);
  // Thin walls are the concrete cell block (tall); thick ones are stacked crates.
  const height = (w: WallDef): number => (Math.min(w.w, w.d) <= 2.1 ? 4.2 : 2.6);
  b.walls(height, (_w, h) => (h > 3 ? conc : wood), doorMat);

  // Floodlight poles with soft light cones.
  const poles: Array<{ m: Matrix }> = [];
  const heads: Array<{ m: Matrix }> = [];
  const cones: Array<{ m: Matrix }> = [];
  for (const [x, z] of [[40, 30], [70, 20], [90, 55], [55, 72], [115, 40], [25, 55]] as const) {
    if (b.blocked(x, z, 1.2)) continue;
    poles.push({ m: trs(x, 0, z, 0, 1, 8, 1) });
    heads.push({ m: trs(x, 8, z, 0, 0.7, 0.4, 0.7) });
    cones.push({ m: trs(x, 4, z, 0, 8, 8, 8) });
    b.boxes.push(boxCollider(x, z, 0.4, 0.4, 8));
  }
  const pole = MeshBuilder.CreateCylinder('poles', { diameterTop: 0.24, diameterBottom: 0.36, height: 1, tessellation: 6 }, scene);
  pole.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
  b.instanced('poles', pole, b.pbr('poles', '#2a2522', 0.6, 0.5), poles, true);
  b.instanced('lamp-heads', MeshBuilder.CreateBox('lamp-heads', { size: 1 }, scene), b.glow('lamp', '#fff4d0'), heads, false);
  const coneMat = b.glow('light-cone', '#ffe8b0');
  coneMat.opacityTexture = coneTexture(scene);
  coneMat.alphaMode = Constants.ALPHA_ADD;
  coneMat.alpha = 0.16;
  coneMat.disableDepthWrite = true;
  coneMat.backFaceCulling = false;
  b.instanced('light-cones', MeshBuilder.CreateCylinder('cones', { diameterTop: 0, diameterBottom: 1, height: 1, tessellation: 20, cap: Mesh.NO_CAP }, scene), coneMat, cones, false);

  // Tents (four-sided cones) with colliders.
  const tents: Array<{ m: Matrix }> = [];
  for (const [x, z] of [[12, 40], [45, 10], [78, 73], [118, 72]] as const) {
    if (b.blocked(x, z, 3)) continue;
    tents.push({ m: trs(x, 1.3, z, Math.PI / 4, 3.8, 2.6, 3.8) });
    b.boxes.push(boxCollider(x, z, 3.2, 3.2, 2.6));
  }
  b.instanced('tents', MeshBuilder.CreateCylinder('tents', { diameterTop: 0, diameterBottom: 1, height: 1, tessellation: 4 }, scene), b.pbr('tents', '#6b6248', 0.95), tents, true);

  // Dry grass.
  const grassRng = rng.fork('grass');
  const grass: Array<{ m: Matrix }> = [];
  b.scatter(500, 0.8, grassRng, (x, z) => grass.push({ m: trs(x, 0, z, grassRng.range(0, 6), grassRng.range(0.8, 1.4), grassRng.range(0.5, 1), grassRng.range(0.8, 1.4)) }));
  b.instanced('grass', crossedQuads('grass', scene), foliageMaterial(scene, 'grass', grassTexture(scene, rng.fork('grass-tex'))), grass, false);

  // Perimeter fence posts.
  const fence: Array<{ m: Matrix }> = [];
  for (let x = 2; x < W; x += 3) for (const z of [0.6, D - 0.6]) fence.push({ m: trs(x, 1.1, z, 0, 0.12, 2.2, 0.12) });
  for (let z = 2; z < D; z += 3) for (const x of [0.6, W - 0.6]) fence.push({ m: trs(x, 1.1, z, 0, 0.12, 2.2, 0.12) });
  b.instanced('fence', MeshBuilder.CreateBox('fence', { size: 1 }, scene), b.pbr('fence', '#3a3a36', 0.5, 0.6), fence, false);

  // Burning barrels: real point lights, flames come from the effect system.
  const fires: Fire[] = [];
  const barrelMat = b.pbr('barrel', '#4a3a30', 0.6, 0.5);
  for (const [x, z] of [[33, 62], [88, 30], [100, 62]] as const) {
    if (b.blocked(x, z, 1)) continue;
    const barrel = b.keep(MeshBuilder.CreateCylinder('barrel', { diameter: 0.7, height: 1, tessellation: 12 }, scene), true);
    barrel.position.set(x, 0.5, z);
    barrel.material = barrelMat;
    b.boxes.push(boxCollider(x, z, 0.7, 0.7, 1));
    fires.push({ x, z, light: b.pointLight('fire', '#ff8a3a', x, 1.8, z, 25, 14) });
  }

  const exit = b.lastObjectiveSpot();
  return {
    fires,
    shuttleSpot: { x: exit.x + 1, z: exit.z, yaw: -0.4, airborne: true },
    update: (f) => {
      for (const fire of fires) fire.light.intensity = 22 + Math.sin(f.t * 17 + fire.x) * 4 + Math.random() * 5;
    },
  };
}

export function buildMissionWorld(scene: Scene, mission: MissionDef, quality: RenderQuality, seed: string): MissionWorld {
  const a = ATMOSPHERE[mission.theme];
  const environment = new DaylightEnvironment(scene, a);
  environment.sun.diffuse = Color3.FromHexString(a.sunColor);
  environment.ambient.groundColor = Color3.FromHexString(a.ambientGround);
  if (mission.theme === 'metal') environment.ambient.diffuse = Color3.FromHexString('#a8bcb2');
  if (mission.theme === 'camp') environment.ambient.diffuse = Color3.FromHexString('#ffc8a0');

  const b = new WorldBuilder(scene, mission, quality, seed);
  const theme =
    mission.theme === 'jungle' ? { ...buildJungle(b), fires: [] } : mission.theme === 'metal' ? { ...buildBunker(b), fires: [] } : buildCamp(b);
  const ambient: AmbientKind = mission.theme === 'jungle' ? 'spore' : mission.theme === 'metal' ? 'dust' : 'ember';

  return {
    environment,
    boxes: b.boxes,
    ambient,
    fires: theme.fires,
    shuttleSpot: theme.shuttleSpot,
    update: theme.update,
    openDoor: (id) => {
      const door = b.doors.get(id);
      if (!door) return [];
      b.doors.delete(id);
      for (const mesh of door.meshes) mesh.dispose();
      for (const box of door.boxes) {
        const i = b.boxes.indexOf(box);
        if (i >= 0) b.boxes.splice(i, 1);
      }
      return door.boxes;
    },
    dispose: () => {
      for (const mesh of b.meshes) if (!mesh.isDisposed()) mesh.dispose(false, true);
      for (const light of b.lights) light.dispose();
      environment.dispose();
    },
  };
}
