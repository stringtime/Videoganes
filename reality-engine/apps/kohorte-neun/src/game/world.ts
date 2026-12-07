import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  StandardMaterial,
  Vector3,
  Vector4,
  VertexData,
  type AbstractMesh,
  type Scene,
} from '@babylonjs/core';
import { Random, vec3 } from '@reality/engine-core';
import type { StaticBox } from '@reality/shared-game-logic';
import { DaylightEnvironment, type RenderQuality } from '@reality/web-runtime';
import type { MissionDef } from './data.js';
import { barkTexture, fernTexture, jungleGround, rockTexture } from './textures.js';

export const WALL_HEIGHT = 3.6;
const TREE_COLLIDER = 0.4;

export interface MissionWorld {
  environment: DaylightEnvironment;
  /** Every static collider (walls, tree trunks, rocks) for movement, bullets and line of sight. */
  boxes: StaticBox[];
  wallBoxes: StaticBox[];
  /** Blinking light on the signal relay (objective 1). */
  beaconLight: Mesh;
  shuttleSpot: { x: number; z: number; yaw: number };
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
    // Canvas row 0 is the top of the texture; v = 1 there.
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

export function buildJungleWorld(scene: Scene, mission: MissionDef, quality: RenderQuality, seed: string): MissionWorld {
  const rng = new Random(seed);
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const shadow = (mesh: AbstractMesh): void => quality.addShadowCaster(mesh);

  const environment = new DaylightEnvironment(scene, {
    zenithColor: '#4d7a72',
    horizonColor: '#9bb48c',
    groundColor: '#3b4a30',
    sunDirection: new Vector3(-0.35, -0.8, -0.25),
    sunIntensity: 2.3,
    ambientIntensity: 0.7,
    fogDensity: 0.024,
  });
  environment.sun.diffuse = Color3.FromHexString('#ffe8b8');
  environment.ambient.groundColor = Color3.FromHexString('#26341c');

  const { width: W, depth: D } = mission;

  // --- Ground -------------------------------------------------------------
  const groundSize = { w: W + 90, d: D + 90 };
  const ground = keep(MeshBuilder.CreateGround('ground', { width: groundSize.w, height: groundSize.d }, scene));
  ground.position.set(W / 2, 0, D / 2);
  const groundTex = jungleGround(scene, rng.fork('ground'));
  groundTex.uScale = groundSize.w / 10;
  groundTex.vScale = groundSize.d / 10;
  const groundMat = new PBRMaterial('ground', scene);
  groundMat.albedoTexture = groundTex;
  groundMat.roughness = 0.96;
  groundMat.metallic = 0;
  groundMat.environmentIntensity = 0.5;
  ground.material = groundMat;
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.freezeWorldMatrix();

  // --- Ruin walls: one merged mesh, one material, per-face UV repeat --------
  const boxes: StaticBox[] = [];
  const wallBoxes: StaticBox[] = [];
  const rockTex = rockTexture(scene, rng.fork('rock'));
  const wallMat = new PBRMaterial('ruin-wall', scene);
  wallMat.albedoTexture = rockTex;
  wallMat.roughness = 0.9;
  wallMat.metallic = 0;
  const wallMeshes: Mesh[] = [];
  const caps: Array<{ m: Matrix }> = [];
  for (const [i, w] of mission.walls.entries()) {
    const h = WALL_HEIGHT;
    const u = (len: number): number => Math.max(1, Math.round(len / 3));
    const v = u(h);
    const faceUV = [
      new Vector4(0, 0, u(w.w), v), new Vector4(0, 0, u(w.w), v),
      new Vector4(0, 0, u(w.d), v), new Vector4(0, 0, u(w.d), v),
      new Vector4(0, 0, u(w.w), u(w.d)), new Vector4(0, 0, u(w.w), u(w.d)),
    ];
    const mesh = MeshBuilder.CreateBox(`wall-${i}`, { width: w.w, height: h, depth: w.d, faceUV, wrap: true }, scene);
    mesh.position.set(w.x + w.w / 2, h / 2, w.z + w.d / 2);
    wallMeshes.push(mesh);
    const box = boxCollider(w.x + w.w / 2, w.z + w.d / 2, w.w, w.d, h);
    boxes.push(box);
    wallBoxes.push(box);
    caps.push({ m: trs(w.x + w.w / 2, h + 0.08, w.z + w.d / 2, 0, w.w + 0.3, 0.25, w.d + 0.3) });
  }
  const walls = Mesh.MergeMeshes(wallMeshes, true, true);
  if (walls) {
    keep(walls);
    walls.name = 'ruin-walls';
    walls.material = wallMat;
    walls.receiveShadows = true;
    walls.isPickable = false;
    walls.freezeWorldMatrix();
    shadow(walls);
  }
  const capMesh = keep(MeshBuilder.CreateBox('moss-caps', { size: 1 }, scene));
  const mossMat = new PBRMaterial('moss', scene);
  mossMat.albedoColor = linear('#3e5c2c');
  mossMat.roughness = 0.95;
  capMesh.material = mossMat;
  capMesh.receiveShadows = true;
  setInstances(capMesh, caps);
  shadow(capMesh);

  // --- Free spots for scattered decoration --------------------------------
  const blocked = (x: number, z: number, r: number): boolean => {
    for (const b of boxes) {
      const nx = Math.max(b.min.x, Math.min(x, b.max.x));
      const nz = Math.max(b.min.z, Math.min(z, b.max.z));
      if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return true;
    }
    return false;
  };
  const nearPath = (x: number, z: number, r: number): boolean => {
    const s = mission.spawn;
    if (Math.hypot(x - s.x, z - s.z) < 6 + r) return true;
    for (const o of mission.objectives) if ('x' in o && Math.hypot(x - o.x, z - o.z) < o.r + 2 + r) return true;
    return false;
  };
  const scatter = (count: number, r: number, random: Random, place: (x: number, z: number) => void): void => {
    let placed = 0;
    for (let t = 0; t < count * 12 && placed < count; t++) {
      const x = random.range(1, W - 1);
      const z = random.range(1, D - 1);
      if (blocked(x, z, r) || nearPath(x, z, r)) continue;
      place(x, z);
      placed++;
    }
  };

  const exit = mission.objectives[mission.objectives.length - 1];
  // Parked just beyond the north edge, nose toward the landing zone, so the zone stays walkable.
  const shuttleSpot = exit && 'x' in exit ? { x: exit.x - 1, z: D + 2.5, yaw: Math.PI + 0.25 } : { x: W - 5, z: D + 2.5, yaw: Math.PI };
  const shuttleClear = { x: shuttleSpot.x, z: shuttleSpot.z };

  // --- Trees: trunks, roots, crowns, vines (thin instances) ---------------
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
  scatter(46, 3, treeRng, (x, z) => {
    tree(x, z, false);
    boxes.push(boxCollider(x, z, TREE_COLLIDER * 2, TREE_COLLIDER * 2, 9));
  });
  // A dense band of big trees just outside the playable rectangle hides the map edge.
  // (Placed along the rectangle, not an ellipse, so no collider-less tree ends up inside.)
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
    if (Math.hypot(x - shuttleClear.x, z - shuttleClear.z) < 9) continue;
    tree(x, z, true);
  }

  const trunkMesh = keep(MeshBuilder.CreateCylinder('trunks', { diameterTop: 0.52, diameterBottom: 0.84, height: 1, tessellation: 8 }, scene));
  trunkMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0));
  const bark = barkTexture(scene, rng.fork('bark'));
  bark.vScale = 4;
  const barkMat = new PBRMaterial('bark', scene);
  barkMat.albedoTexture = bark;
  barkMat.roughness = 0.95;
  trunkMesh.material = barkMat;
  trunkMesh.receiveShadows = true;
  setInstances(trunkMesh, trunks);
  shadow(trunkMesh);

  const rootMesh = keep(MeshBuilder.CreateCylinder('roots', { diameterTop: 0, diameterBottom: 2, height: 1, tessellation: 5 }, scene));
  const rootMat = new PBRMaterial('roots', scene);
  rootMat.albedoColor = linear('#463624');
  rootMat.roughness = 0.95;
  rootMesh.material = rootMat;
  setInstances(rootMesh, roots);
  shadow(rootMesh);

  const crownMesh = keep(MeshBuilder.CreateIcoSphere('crowns', { radius: 1, subdivisions: 1, flat: true }, scene));
  const crownMat = new PBRMaterial('crowns', scene);
  crownMat.albedoColor = Color3.White();
  crownMat.roughness = 0.85;
  crownMesh.material = crownMat;
  crownMesh.receiveShadows = true;
  setInstances(crownMesh, crowns);
  shadow(crownMesh);

  const vineMesh = keep(MeshBuilder.CreateCylinder('vines', { diameter: 0.06, height: 1, tessellation: 4 }, scene));
  vineMesh.bakeTransformIntoVertices(Matrix.Translation(0, -0.5, 0));
  const vineMat = new PBRMaterial('vines', scene);
  vineMat.albedoColor = linear('#2e4a20');
  vineMat.roughness = 0.9;
  vineMesh.material = vineMat;
  setInstances(vineMesh, vines);

  // --- Ferns: crossed alpha-tested quads, ~900 in one draw call -----------
  const fernRng = rng.fork('ferns');
  const ferns: Array<{ m: Matrix; c: Color3 }> = [];
  // Gamma-space tints on purpose: the fern texture is already dark green.
  const fernTint = ['#d8ecc4', '#c4dcb0', '#e4f2d0'].map((h) => Color3.FromHexString(h));
  scatter(900, 0.9, fernRng, (x, z) => {
    const s = fernRng.range(0.9, 1.8);
    ferns.push({ m: trs(x, 0, z, fernRng.range(0, 6), s, fernRng.range(0.7, 1.4), s), c: fernTint[ferns.length % 3]! });
  });
  const fernMesh = keep(crossedQuads('ferns', scene));
  const fernMat = new PBRMaterial('fern', scene);
  fernMat.albedoTexture = fernTexture(scene, rng.fork('fern'));
  fernMat.albedoTexture.hasAlpha = true;
  fernMat.useAlphaFromAlbedoTexture = true;
  fernMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  fernMat.alphaCutOff = 0.45;
  fernMat.backFaceCulling = false;
  fernMat.twoSidedLighting = true;
  fernMat.roughness = 0.8;
  fernMat.environmentIntensity = 0.4;
  fernMesh.material = fernMat;
  fernMesh.receiveShadows = true;
  setInstances(fernMesh, ferns);

  // --- Rocks ----------------------------------------------------------------
  const rockRng = rng.fork('rocks');
  const rocks: Array<{ m: Matrix }> = [];
  scatter(90, 1.2, rockRng, (x, z) => {
    const s = rockRng.range(0.3, 0.9);
    rocks.push({ m: trs(x, s * 0.25, z, rockRng.range(0, 6), s, s * 0.6, s * rockRng.range(0.8, 1.3)) });
  });
  const rockMesh = keep(MeshBuilder.CreateIcoSphere('rocks', { radius: 1, subdivisions: 1, flat: true }, scene));
  const rockMat = new PBRMaterial('rocks', scene);
  rockMat.albedoTexture = rockTex;
  rockMat.roughness = 0.9;
  rockMesh.material = rockMat;
  rockMesh.receiveShadows = true;
  setInstances(rockMesh, rocks);
  shadow(rockMesh);

  // --- Signal relay (objective 1) ------------------------------------------
  const relay = mission.objectives[0];
  const relayAt = relay && 'x' in relay ? relay : { x: W / 2, z: D / 2 };
  const metal = new PBRMaterial('relay-metal', scene);
  metal.albedoColor = linear('#2a2e2a');
  metal.roughness = 0.5;
  metal.metallic = 0.6;
  const pole = keep(MeshBuilder.CreateCylinder('relay-pole', { diameterTop: 0.16, diameterBottom: 0.24, height: 3.4, tessellation: 6 }, scene));
  pole.position.set(relayAt.x, 1.7, relayAt.z);
  pole.material = metal;
  shadow(pole);
  const base = keep(MeshBuilder.CreateBox('relay-base', { width: 0.6, height: 0.4, depth: 0.4 }, scene));
  base.position.set(relayAt.x, 0.2, relayAt.z);
  base.material = metal;
  const beaconLight = keep(MeshBuilder.CreateSphere('relay-light', { diameter: 0.28, segments: 8 }, scene));
  beaconLight.position.set(relayAt.x, 3.5, relayAt.z);
  const beaconMat = new StandardMaterial('relay-light', scene);
  beaconMat.disableLighting = true;
  beaconMat.emissiveColor = Color3.FromHexString('#ffb090');
  beaconLight.material = beaconMat;


  return {
    environment,
    boxes,
    wallBoxes,
    beaconLight,
    shuttleSpot,
    dispose: () => {
      for (const d of disposables) d.dispose();
      environment.dispose();
    },
  };
}
