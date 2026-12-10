import {
  Color3,
  VertexBuffer,
  Constants,
  CreateBox,
  CreateCylinder,
  CreateGround,
  CreateIcoSphere,
  CreatePlane,
  CreateSphere,
  DynamicTexture,
  Matrix,
  Mesh,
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
} from '@reality/web-runtime/babylon';
import { Random, vec3 } from '@reality/engine-core';
import type { StaticBox } from '@reality/shared-game-logic';
import { buildTerrainMeshData } from '@reality/terrain-engine';
import {
  FOLIAGE_ATLAS_SIZE,
  FOLIAGE_REGIONS,
  buildTropicalTreeGeometry,
  groupIntoTiles,
  scatterPoints,
  type TreeDetail,
  type TreeMesh,
  type TropicalTreeKind,
} from '@reality/world-engine';
import { DaylightEnvironment, createFoliageTexture, createNormalMap, type DaylightOptions, type RenderQuality } from '@reality/web-runtime';
import type { MissionDef, Theme, WallDef } from './data.js';
import { buildValley, jungleFlats, rectDistance, type Valley } from './jungleTerrain.js';
import { TINT_GAIN, photoMaterial, scaleUvs, type PhotoOptions, type PhotoSlot } from './photo.js';
import {
  coneTexture,
  doorTexture,
  fernTexture,
  grassTexture,
  metalFloor,
  metalWall,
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
  /** Ground height at mission coordinates (0 on flat maps). */
  groundAt(x: number, z: number): number;
  /** The jungle valley's height field, null on flat maps. */
  valley: Valley | null;
  /** Large background meshes drawn after everything else (front-to-back order): terrain, then sky. */
  drawLast: ReadonlyArray<{ mesh: AbstractMesh; layer: number }>;
  /** Distant background meshes (far forest tiles): left out of costly extra passes such as the sun shafts. */
  distant: readonly AbstractMesh[];
  /** Static meshes and instances in the world (for diagnostics). */
  stats: { meshes: number; trees: number; groundCover: number };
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

/** Babylon vertex data from an engine mesh, its UVs scaled (photo repeat baked in, no texture matrix). */
function meshVertexData(mesh: TreeMesh, uvScale: number): VertexData {
  const data = new VertexData();
  data.positions = mesh.positions;
  data.normals = mesh.normals;
  data.colors = mesh.colors;
  if (mesh.uvs) data.uvs = scaleUvs(mesh.uvs, uvScale);
  data.indices = mesh.indices;
  return data;
}

function boxCollider(cx: number, cz: number, w: number, d: number, h: number, base = 0, top = h): StaticBox {
  return { min: vec3(cx - w / 2, base, cz - d / 2), max: vec3(cx + w / 2, top, cz + d / 2) };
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

/**
 * Sky per theme on the engine's day-cycle environment (sky dome, sun disc,
 * drifting clouds, image-based light from the same sky). `hours` and the
 * latitude pick the sun; `tune` adjusts fog and lights after every
 * `setTime` (jungle haze, the bunker's artificial light).
 */
interface Atmosphere extends DaylightOptions {
  hours: number;
  tune(environment: DaylightEnvironment, scene: Scene): void;
  /** Hide dome, discs and clouds (indoors). */
  indoor?: boolean;
}

const mixColor = (a: Color3, hex: string, t: number): Color3 => Color3.Lerp(a, Color3.FromHexString(hex), t);

const ATMOSPHERE: Record<Theme, Atmosphere> = {
  // Tropical morning: sun 35° up in the east, humid green haze between the trees.
  jungle: {
    hours: 8.7, latitude: 4, declination: 8, clearSky: 0.22, cloudSeed: 11,
    tune: (env, scene) => {
      scene.fogDensity = 0.02;
      scene.fogColor = mixColor(scene.fogColor, '#a3b994', 0.6);
      scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
      // Humid air: the sky dome and clouds take on the green-grey of the haze.
      (env.sky.material as StandardMaterial).emissiveColor.set(0.74, 0.84, 0.76);
      (env.clouds.material as StandardMaterial).emissiveColor.scaleInPlace(0.92);
      env.ambient.groundColor = Color3.FromHexString('#2c3a20');
      env.sun.intensity *= 1.15;
    },
  },
  // Indoors: the "sun" is the overhead lighting, fog is dust in the stale air.
  metal: {
    hours: 12, indoor: true,
    tune: (env, scene) => {
      env.sun.direction.set(-0.2, -1, -0.3);
      env.sun.diffuse = env.sun.specular = Color3.FromHexString('#d8ece4');
      env.sun.intensity = 2.4;
      env.ambient.diffuse = Color3.FromHexString('#a8bcb2');
      env.ambient.groundColor = Color3.FromHexString('#2a302c');
      env.ambient.intensity = 1.6;
      scene.fogColor = Color3.FromHexString('#1a201d');
      scene.fogDensity = 0.022;
      scene.clearColor.set(0.05, 0.06, 0.06, 1);
      scene.environmentIntensity = 0.35;
    },
  },
  // Dusk: low orange sun in the west, long shadows.
  camp: {
    hours: 18.55, latitude: 30, declination: 10, clearSky: 0.5, cloudSeed: 29,
    tune: (env, scene) => {
      scene.fogDensity = 0.008;
      env.ambient.diffuse = mixColor(env.ambient.diffuse, '#ffc8a0', 0.4);
      env.ambient.groundColor = Color3.FromHexString('#2e1c14');
    },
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
  /** Ground height; the jungle replaces it with its valley. */
  groundAt: (x: number, z: number) => number = () => 0;
  /** Lowest / highest ground under a rectangle. */
  rangeUnder: (x0: number, z0: number, x1: number, z1: number) => { min: number; max: number } = () => ({ min: 0, max: 0 });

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

  /** Photo material of the engine's texture set; normal and ARM maps from tier medium up. */
  photo(name: string, slot: PhotoSlot, options: Omit<PhotoOptions, 'detail'> = {}): PBRMaterial {
    return photoMaterial(this.scene, name, slot, { ...options, detail: this.quality.tier !== 'low' });
  }

  /** Collider standing on the ground (reaches a little below it on slopes). */
  collider(cx: number, cz: number, w: number, d: number, h: number): StaticBox {
    const { min, max } = this.rangeUnder(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2);
    return boxCollider(cx, cz, w, d, h, min - 0.6, max + h);
  }

  /** Flat ground; the texture repeats every `tile` metres (baked into the UVs, no texture matrix). */
  ground(material: PBRMaterial, tile = 10): void {
    const w = this.W + 90;
    const d = this.D + 90;
    const ground = this.keep(CreateGround('ground', { width: w, height: d }, this.scene));
    ground.position.set(this.W / 2, 0, this.D / 2);
    const uvs = ground.getVerticesData(VertexBuffer.UVKind);
    if (uvs) ground.setVerticesData(VertexBuffer.UVKind, scaleUvs(uvs, w / tile, d / tile), false);
    material.environmentIntensity = Math.min(material.environmentIntensity, 0.5);
    ground.material = material;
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
    const mesh = CreateBox(name, { width: w, height: h, depth: d, faceUV, wrap: true }, this.scene);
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
      // On slopes the wall reaches below the ground, so it never floats.
      const collider = this.collider(cx, cz, w.w, w.d, h);
      const total = collider.max.y - collider.min.y;
      const mesh = this.box(`wall-${i}`, cx, collider.min.y + total / 2, cz, w.w, total, w.d, w.door ? 100 : 3);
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
    const light = new PointLight(name, new Vector3(x, y + this.groundAt(x, z), z), this.scene);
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

/** Jungle trees outside the playable area: scattered on the ridges, in tiles of this size (m). */
const JUNGLE_TILE = 48;

function buildJungle(
  b: WorldBuilder,
  valley: Valley,
): Pick<MissionWorld, 'shuttleSpot' | 'distant'> & { update: (f: WorldFrame) => void; trees: number; groundCover: number; terrain: Mesh } {
  const { scene, rng, W, D } = b;
  const ground = b.groundAt;
  const exit = b.lastObjectiveSpot();
  // Parked just beyond the north edge, nose toward the landing zone, so the zone stays walkable.
  const shuttleSpot = { x: exit.x - 1, z: D + 2.5, yaw: Math.PI + 0.25, airborne: false };

  // --- terrain: one mesh for the valley and its ridges, vertex-tinted by slope and height
  const floorLevel = valley.heightAt(W / 2, D / 2);
  // Linear average colors of the photo ground (×TINT_GAIN below): mossy floor, darker heights, bare mud on slopes.
  const moss = [0.11, 0.15, 0.06] as const;
  const mud = [0.2, 0.15, 0.09] as const;
  const dark = [0.07, 0.1, 0.045] as const;
  const data = buildTerrainMeshData(valley.field, (height, normalY) => {
    const steep = Math.min(1, Math.max(0, (0.97 - normalY) * 6));
    const high = Math.min(1, Math.max(0, (height - floorLevel - 2) / 10));
    const base = moss.map((c, k) => c + (dark[k]! - c) * high);
    return base.map((c, k) => (c + (mud[k]! - c) * steep) * TINT_GAIN) as unknown as readonly [number, number, number];
  });
  const terrain = b.keep(new Mesh('valley', scene));
  const vd = new VertexData();
  vd.positions = data.positions;
  vd.normals = data.normals;
  // Terrain UVs run 0 … 1 across the field; the forest-floor photo repeats every 2.5 m.
  vd.uvs = scaleUvs(data.uvs, valley.field.size / 2.5);
  vd.indices = data.indices;
  if (data.colors) vd.colors = data.colors;
  vd.applyToMesh(terrain);
  terrain.position.set(valley.centerX, 0, valley.centerZ);
  const groundMat = b.photo('valley', 'ground', { environmentIntensity: 0.5 });
  terrain.material = groundMat;
  terrain.receiveShadows = true;
  terrain.freezeWorldMatrix();

  // --- ruins: stone walls on the slope, moss caps on top
  const wallMat = b.photo('ruin-wall', 'stone', { environmentIntensity: 0.7 });
  wallMat.albedoColor = new Color3(0.78, 0.86, 0.74); // damp, slightly green stone
  b.walls(() => 3.6, () => wallMat, wallMat);
  const caps = b.mission.walls.map((w) => {
    const top = b.rangeUnder(w.x, w.z, w.x + w.w, w.z + w.d).max + 3.6;
    return { m: trs(w.x + w.w / 2, top + 0.08, w.z + w.d / 2, 0, w.w + 0.3, 0.25, w.d + 0.3) };
  });
  b.instanced('moss-caps', CreateBox('moss-caps', { size: 1 }, scene), b.pbr('moss', '#3e5c2c', 0.95), caps, true);

  // --- trees: rain-forest trees from the world engine (bark tubes + leaf-card crowns),
  // shared by the playable area and the ridges
  const kinds = ['canopy', 'understory'] as const satisfies readonly TropicalTreeKind[];
  // Full detail in and right around the playable area, the far level on the ridges behind it.
  const geometry = {
    full: { canopy: buildTropicalTreeGeometry('canopy'), understory: buildTropicalTreeGeometry('understory') },
    far: { canopy: buildTropicalTreeGeometry('canopy', 'far'), understory: buildTropicalTreeGeometry('understory', 'far') },
  };
  const barkMat = b.photo('bark', 'bark-broadleaf', { environmentIntensity: 0.7 });
  const leafMat = foliageMaterial(scene, 'tree-leaves', createFoliageTexture(scene, { size: FOLIAGE_ATLAS_SIZE, regions: FOLIAGE_REGIONS }));
  leafMat.alphaCutOff = 0.45;
  leafMat.environmentIntensity = 0.6;
  leafMat.albedoColor = new Color3(0.82, 1, 0.78); // deep, humid green
  // Per-tree leaf tints (multiplied with the card colors): fresh, olive, dark, yellowish.
  const leafTints = [new Color3(1, 1, 1), new Color3(0.86, 0.9, 0.72), new Color3(0.7, 0.8, 0.66), new Color3(1.05, 1.02, 0.78)];
  // Bark photo: one repeat per 1.2 m (tube UVs are in meters).
  const trunkData = (kind: TropicalTreeKind, detail: TreeDetail): VertexData => meshVertexData(geometry[detail][kind].trunk, 1 / 1.2);
  const crownData = (kind: TropicalTreeKind, detail: TreeDetail): VertexData => meshVertexData(geometry[detail][kind].crown, 1);
  type TreeParts = Record<TropicalTreeKind, Array<{ m: Matrix; c: Color3 }>> & { vines: Array<{ m: Matrix }> };
  const parts = (): TreeParts => ({ canopy: [], understory: [], vines: [] });
  const tree = (into: TreeParts, random: Random, x: number, z: number, kind: TropicalTreeKind, scale: number, vines: number): void => {
    const y = ground(x, z) - 0.1;
    into[kind].push({ m: trs(x, y, z, random.range(0, Math.PI * 2), scale, scale, scale), c: leafTints[Math.floor(random.range(0, leafTints.length))]! });
    // Lianas hanging from the crown.
    const crownBase = (kind === 'canopy' ? 10.5 : 4.5) * scale;
    for (let k = 0; k < vines; k++) {
      const a = random.range(0, Math.PI * 2);
      const d = random.range(1, 2.6) * scale;
      into.vines.push({ m: trs(x + Math.cos(a) * d, y + crownBase, z + Math.sin(a) * d, 0, 1, random.range(3, crownBase - 1.5), 1) });
    }
  };
  // Thin-instance buffers live on the geometry: every mesh gets its own vertex data.
  const add = (name: string, data: VertexData, material: PBRMaterial, items: Array<{ m: Matrix; c?: Color3 }>, shadow: boolean): Mesh => {
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    return b.instanced(name, mesh, material, items, shadow);
  };
  // Shadows: trunks of nearby tiles, crowns only in the playable area – alpha-tested
  // cards in every shadow cascade were the most expensive part of the forest.
  const distant: Mesh[] = [];
  const addTrees = (id: string, into: TreeParts, detail: TreeDetail, trunkShadow: boolean, crownShadow: boolean): void => {
    for (const kind of kinds) {
      if (into[kind].length === 0) continue;
      const trunks = add(`${id}trunks-${kind}`, trunkData(kind, detail), barkMat, into[kind].map((t) => ({ m: t.m })), trunkShadow);
      const crowns = add(`${id}crowns-${kind}`, crownData(kind, detail), leafMat, into[kind], crownShadow);
      for (const mesh of [trunks, crowns]) mesh.thinInstanceRefreshBoundingInfo(false);
      if (detail === 'far') distant.push(trunks, crowns);
    }
  };

  // Inside the playable area: canopy trees with colliders (cover and obstacles).
  const inner = parts();
  const treeRng = rng.fork('trees');
  let trees = 0;
  b.scatter(52, 3, treeRng, (x, z) => {
    const understory = treeRng.chance(0.3);
    tree(inner, treeRng, x, z, understory ? 'understory' : 'canopy', understory ? treeRng.range(1.1, 1.4) : treeRng.range(0.72, 0.95), 3);
    b.boxes.push(b.collider(x, z, TREE_COLLIDER * 2, TREE_COLLIDER * 2, 9));
    trees++;
  });
  addTrees('', inner, 'full', true, true);
  const vine = CreateCylinder('vines', { diameter: 0.06, height: 1, tessellation: 4 }, scene);
  vine.bakeTransformIntoVertices(Matrix.Translation(0, -0.5, 0));
  b.instanced('vines', vine, b.pbr('vines', '#2e4a20'), inner.vines, false);

  // The ridges: a dense jungle wall from the world engine's seeded scatter, tiled
  // so the camera culls whole tiles; only tiles along the valley cast shadows.
  const half = valley.field.size / 2;
  const outerSeed = `${b.mission.id}:ridge-trees`;
  const ridge = scatterPoints({ seed: outerSeed, halfSize: half - 4, cellSize: 5.2 }, (lx, lz) => {
    const x = lx + valley.centerX;
    const z = lz + valley.centerZ;
    const out = rectDistance(x, z, { x0: 0, z0: 0, x1: W, z1: D });
    if (out < 3.5) return 0;
    if (Math.hypot(x - shuttleSpot.x, z - shuttleSpot.z) < 11) return 0;
    return Math.min(0.92, 0.35 + out * 0.06);
  }).map((p) => ({ x: p.x + valley.centerX, z: p.z + valley.centerZ, u: p.u, v: p.v }));
  for (const tile of groupIntoTiles(ridge, JUNGLE_TILE)) {
    const into = parts();
    const tileRng = new Random(`${outerSeed}:${tile.column}:${tile.row}`);
    for (const p of tile.items) {
      if (p.u < 0.7) tree(into, tileRng, p.x, p.z, 'canopy', 0.9 + p.v * 0.4, 0);
      else tree(into, tileRng, p.x, p.z, 'understory', 1 + p.v * 0.4, 0);
    }
    trees += tile.items.length;
    const distance = rectDistance(tile.minX + tile.size / 2, tile.minZ + tile.size / 2, { x0: 0, z0: 0, x1: W, z1: D });
    const nearValley = distance < tile.size * 0.75;
    addTrees(`ridge-${tile.column}:${tile.row}-`, into, distance < tile.size * 0.6 ? 'full' : 'far', nearValley, false);
  }

  // --- ground cover: ferns and grass tufts, density by quality tier, tiled for culling
  const density = b.quality.profile?.groundCover.density ?? 0.7;
  const coverSeed = `${b.mission.id}:ground-cover`;
  const cover = scatterPoints({ seed: coverSeed, halfSize: half - 2, cellSize: 1.25 }, (lx, lz) => {
    const x = lx + valley.centerX;
    const z = lz + valley.centerZ;
    if (rectDistance(x, z, { x0: -6, z0: -6, x1: W + 6, z1: D + 6 }) > 0) return 0;
    if (b.blocked(x, z, 0.7) || b.nearPath(x, z, 0.3)) return 0;
    return 0.55 * density;
  });
  const fernTint = ['#d8ecc4', '#c4dcb0', '#e4f2d0'].map((h) => Color3.FromHexString(h));
  const grassTint = ['#86c878', '#74b468'].map((h) => Color3.FromHexString(h));
  const fernMat = foliageMaterial(scene, 'fern', fernTexture(scene, rng.fork('fern')));
  const grassMat = foliageMaterial(scene, 'jungle-grass', grassTexture(scene, rng.fork('grass-tex')));
  const items = cover.map((p) => ({ x: p.x + valley.centerX, z: p.z + valley.centerZ, u: p.u, v: p.v }));
  for (const tile of groupIntoTiles(items, 24)) {
    const ferns: Array<{ m: Matrix; c: Color3 }> = [];
    const grass: Array<{ m: Matrix; c: Color3 }> = [];
    for (const p of tile.items) {
      const y = ground(p.x, p.z) - 0.05;
      if (p.u < 0.62) {
        const s = 0.9 + p.v * 0.9;
        ferns.push({ m: trs(p.x, y, p.z, p.u * 40, s, 0.7 + p.v * 0.7, s), c: fernTint[ferns.length % 3]! });
      } else {
        const s = 0.7 + p.v * 0.6;
        grass.push({ m: trs(p.x, y, p.z, p.v * 40, s, 0.45 + p.u * 0.5, s), c: grassTint[grass.length % 2]! });
      }
    }
    const id = `${tile.column}:${tile.row}`;
    if (ferns.length) b.instanced(`ferns-${id}`, crossedQuads(`ferns-${id}`, scene), fernMat, ferns, false).thinInstanceRefreshBoundingInfo(false);
    if (grass.length) b.instanced(`grass-${id}`, crossedQuads(`grass-${id}`, scene), grassMat, grass, false).thinInstanceRefreshBoundingInfo(false);
  }

  // --- rocks, half sunk into the slope
  const rockRng = rng.fork('rocks');
  const rocks: Array<{ m: Matrix }> = [];
  b.scatter(90, 1.2, rockRng, (x, z) => {
    const s = rockRng.range(0.3, 0.9);
    rocks.push({ m: trs(x, ground(x, z) + s * 0.15, z, rockRng.range(0, 6), s, s * 0.6, s * rockRng.range(0.8, 1.3)) });
  });
  const rockGeo = CreateIcoSphere('rocks', { radius: 1, subdivisions: 1, flat: true }, scene);
  const rockUvs = rockGeo.getVerticesData(VertexBuffer.UVKind);
  if (rockUvs) rockGeo.setVerticesData(VertexBuffer.UVKind, scaleUvs(rockUvs, 3, 1.5), false);
  const rockMat = b.photo('rocks', 'rock');
  rockMat.albedoColor = new Color3(0.3, 0.32, 0.26).scale(TINT_GAIN);
  b.instanced('rocks', rockGeo, rockMat, rocks, true);

  // --- signal relay (objective 1) with a blinking light
  const relay = b.mission.objectives[0];
  const at = relay && 'x' in relay ? relay : { x: W / 2, z: D / 2 };
  const gy = ground(at.x, at.z);
  const metal = b.pbr('relay-metal', '#2a2e2a', 0.5, 0.6);
  const pole = b.keep(CreateCylinder('relay-pole', { diameterTop: 0.16, diameterBottom: 0.24, height: 3.4, tessellation: 6 }, scene), true);
  pole.position.set(at.x, gy + 1.7, at.z);
  pole.material = metal;
  const base = b.keep(CreateBox('relay-base', { width: 0.6, height: 0.4, depth: 0.4 }, scene));
  base.position.set(at.x, gy + 0.2, at.z);
  base.material = metal;
  const beacon = b.keep(CreateSphere('relay-light', { diameter: 0.28, segments: 8 }, scene));
  beacon.position.set(at.x, gy + 3.5, at.z);
  beacon.material = b.glow('relay-light', '#ffb090');

  return { shuttleSpot, distant, trees, groundCover: cover.length, terrain, update: (f) => beacon.setEnabled(Math.sin(f.t * 5) > 0) };
}


function foliageMaterial(scene: Scene, name: string, texture: Texture): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = texture;
  texture.hasAlpha = true;
  m.useAlphaFromAlbedoTexture = true;
  m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  m.alphaCutOff = 0.45;
  // Both faces keep the upward normal: lit like the ground they grow on, no black backsides.
  m.backFaceCulling = false;
  m.roughness = 0.8;
  m.environmentIntensity = 0.4;
  m.forceIrradianceInFragment = true; // one varying less: headroom below WebGPU's limit of 16
  return m;
}

function buildBunker(b: WorldBuilder): Pick<MissionWorld, 'shuttleSpot'> & { update: (f: WorldFrame) => void } {
  const { scene, rng, W, D } = b;
  const H = 5;
  const floor = b.pbr('ground', metalFloor(scene, rng.fork('floor')), 0.55, 0.3);
  b.ground(floor);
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
  const ceiling = b.keep(CreatePlane('ceiling', { width: W + 4, height: D + 4, sideOrientation: Mesh.DOUBLESIDE }, scene));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(W / 2, H, D / 2);
  ceiling.material = b.pbr('ceiling', '#16191a', 0.8, 0.4);

  // Light strips in the ceiling grid (unlit, feed the bloom).
  const strips: Array<{ m: Matrix }> = [];
  for (let x = 5; x < W; x += 10) for (let z = 6; z < D; z += 12) strips.push({ m: trs(x, H - 0.05, z, 0, 2.6, 0.08, 0.3) });
  b.instanced('light-strips', CreateBox('strips', { size: 1 }, scene), b.glow('strip', '#e8fff8'), strips, false);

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
  b.instanced('pipes', CreateCylinder('pipes', { diameter: 1, height: 1, tessellation: 8 }, scene), b.pbr('pipes', '#5a5f58', 0.35, 0.8), pipes, false);

  // Crates (cover) with colliders.
  const crateRng = rng.fork('crates');
  const crates: Array<{ m: Matrix; c: Color3 }> = [];
  b.scatter(28, 1.2, crateRng, (x, z) => {
    crates.push({ m: trs(x, 0.5, z, crateRng.range(0, 1.6), crateRng.range(0.8, 1.2), 1, 1), c: crates.length % 2 ? new Color3(0.8, 0.85, 0.8) : Color3.White() });
    b.boxes.push(b.collider(x, z, 1, 1, 1));
  });
  const crateMat = b.pbr('crates', metalWall(scene, rng.fork('crate')), 0.6, 0.4);
  b.instanced('crates', CreateBox('crates', { size: 1 }, scene), crateMat, crates, true);

  // Alarm light (pulses while a hold objective runs) and the data core.
  const alarm = b.pointLight('alarm', '#ff3a1a', 35, 4, 40, 0, 22);
  const coreX = 100;
  const coreZ = 40;
  b.pointLight('core-light', '#5affd0', coreX, 3.5, coreZ, 18, 18);
  const coreMesh = b.keep(CreateCylinder('data-core', { diameterTop: 1.2, diameterBottom: 1.6, height: 2.4, tessellation: 12 }, scene), true);
  coreMesh.position.set(coreX, 1.2, coreZ);
  const coreMat = b.pbr('data-core', '#1a2a28', 0.3, 0.6);
  coreMat.emissiveColor = linear('#1aa088');
  coreMesh.material = coreMat;
  b.boxes.push(b.collider(coreX, coreZ, 1.2, 1.2, 2.4));

  return {
    shuttleSpot: { x: -100, z: -100, yaw: 0, airborne: false },
    update: (f) => {
      alarm.intensity = f.holdActive ? (Math.sin(f.t * 8) > 0 ? 40 : 4) : 0;
    },
  };
}

function buildCamp(b: WorldBuilder): Pick<MissionWorld, 'shuttleSpot' | 'fires'> & { update: (f: WorldFrame) => void } {
  const { scene, rng, W, D } = b;
  const campFloor = b.photo('ground', 'ground', { environmentIntensity: 0.5 });
  campFloor.albedoColor = new Color3(0.3, 0.26, 0.2).scale(TINT_GAIN); // trampled, dusty earth
  b.ground(campFloor, 3);
  // Box UVs repeat every 3 m (see `box`): planks and plastered concrete in real scale.
  const wood = b.photo('camp-wood', 'wood');
  const conc = b.photo('concrete', 'plaster', { bumpLevel: 0.8 });
  conc.albedoColor = new Color3(0.42, 0.42, 0.4).scale(TINT_GAIN);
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
    b.boxes.push(b.collider(x, z, 0.4, 0.4, 8));
  }
  const pole = CreateCylinder('poles', { diameterTop: 0.24, diameterBottom: 0.36, height: 1, tessellation: 6 }, scene);
  pole.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
  b.instanced('poles', pole, b.pbr('poles', '#2a2522', 0.6, 0.5), poles, true);
  b.instanced('lamp-heads', CreateBox('lamp-heads', { size: 1 }, scene), b.glow('lamp', '#fff4d0'), heads, false);
  const coneMat = b.glow('light-cone', '#ffe8b0');
  coneMat.opacityTexture = coneTexture(scene);
  coneMat.alphaMode = Constants.ALPHA_ADD;
  coneMat.alpha = 0.16;
  coneMat.disableDepthWrite = true;
  coneMat.backFaceCulling = false;
  b.instanced('light-cones', CreateCylinder('cones', { diameterTop: 0, diameterBottom: 1, height: 1, tessellation: 20, cap: Mesh.NO_CAP }, scene), coneMat, cones, false);

  // Tents (four-sided cones) with colliders.
  const tents: Array<{ m: Matrix }> = [];
  for (const [x, z] of [[12, 40], [45, 10], [78, 73], [118, 72]] as const) {
    if (b.blocked(x, z, 3)) continue;
    tents.push({ m: trs(x, 1.3, z, Math.PI / 4, 3.8, 2.6, 3.8) });
    b.boxes.push(b.collider(x, z, 3.2, 3.2, 2.6));
  }
  b.instanced('tents', CreateCylinder('tents', { diameterTop: 0, diameterBottom: 1, height: 1, tessellation: 4 }, scene), b.pbr('tents', '#6b6248', 0.95), tents, true);

  // Dry grass.
  const grassRng = rng.fork('grass');
  const grass: Array<{ m: Matrix }> = [];
  b.scatter(500, 0.8, grassRng, (x, z) => grass.push({ m: trs(x, 0, z, grassRng.range(0, 6), grassRng.range(0.8, 1.4), grassRng.range(0.5, 1), grassRng.range(0.8, 1.4)) }));
  b.instanced('grass', crossedQuads('grass', scene), foliageMaterial(scene, 'grass', grassTexture(scene, rng.fork('grass-tex'))), grass, false);

  // Perimeter fence posts.
  const fence: Array<{ m: Matrix }> = [];
  for (let x = 2; x < W; x += 3) for (const z of [0.6, D - 0.6]) fence.push({ m: trs(x, 1.1, z, 0, 0.12, 2.2, 0.12) });
  for (let z = 2; z < D; z += 3) for (const x of [0.6, W - 0.6]) fence.push({ m: trs(x, 1.1, z, 0, 0.12, 2.2, 0.12) });
  b.instanced('fence', CreateBox('fence', { size: 1 }, scene), b.pbr('fence', '#3a3a36', 0.5, 0.6), fence, false);

  // Burning barrels: real point lights, flames come from the effect system.
  const fires: Fire[] = [];
  const barrelMat = b.pbr('barrel', '#4a3a30', 0.6, 0.5);
  for (const [x, z] of [[33, 62], [88, 30], [100, 62]] as const) {
    if (b.blocked(x, z, 1)) continue;
    const barrel = b.keep(CreateCylinder('barrel', { diameter: 0.7, height: 1, tessellation: 12 }, scene), true);
    barrel.position.set(x, 0.5, z);
    barrel.material = barrelMat;
    b.boxes.push(b.collider(x, z, 0.7, 0.7, 1));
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
  const atmosphere = ATMOSPHERE[mission.theme];
  const environment = new DaylightEnvironment(scene, atmosphere);
  const applySky = (nowMs: number): void => {
    environment.setTime(atmosphere.hours, nowMs);
    atmosphere.tune(environment, scene);
  };
  applySky(0);
  if (atmosphere.indoor) for (const mesh of [environment.sky, environment.sunDisc, environment.moonDisc, environment.clouds]) mesh.setEnabled(false);

  const b = new WorldBuilder(scene, mission, quality, seed);
  let valley: Valley | null = null;
  let stats = { trees: 0, groundCover: 0 };
  const drawLast: Array<{ mesh: AbstractMesh; layer: number }> = [environment.sky, environment.clouds].map((mesh) => ({ mesh, layer: 2 }));
  let theme: Pick<MissionWorld, 'shuttleSpot' | 'fires' | 'distant'> & { update: (f: WorldFrame) => void };
  if (mission.theme === 'jungle') {
    valley = buildValley({ seed: `${seed}:${mission.id}`, width: mission.width, depth: mission.depth, flats: jungleFlats(mission) });
    const v = valley;
    b.groundAt = v.heightAt;
    b.rangeUnder = v.rangeUnder;
    const jungle = buildJungle(b, v);
    stats = { trees: jungle.trees, groundCover: jungle.groundCover };
    drawLast.push({ mesh: jungle.terrain, layer: 1 });
    theme = { ...jungle, fires: [] };
  } else if (mission.theme === 'metal') theme = { ...buildBunker(b), fires: [], distant: [] };
  else theme = { ...buildCamp(b), distant: [] };
  const ambient: AmbientKind = mission.theme === 'jungle' ? 'spore' : mission.theme === 'metal' ? 'dust' : 'ember';

  return {
    environment,
    groundAt: b.groundAt,
    valley,
    drawLast,
    distant: theme.distant,
    stats: { meshes: b.meshes.length, ...stats },
    boxes: b.boxes,
    ambient,
    fires: theme.fires,
    shuttleSpot: theme.shuttleSpot,
    update: (f) => {
      // Clouds drift; dome and image-based light are only rebuilt when the sky changes.
      applySky(f.t * 1000);
      theme.update(f);
    },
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
