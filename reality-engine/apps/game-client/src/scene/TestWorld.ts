import {
  Color3,
  CreateBox,
  CreateCapsule,
  CreateSphere,
  Mesh,
  TransformNode,
  Vector3,
  VertexData,
} from '@reality/web-runtime/babylon';
import { DEFAULT_TERRAIN, buildTerrainMeshData, generateTerrain, type HeightField } from '@reality/terrain-engine';
import { planTrees } from '@reality/world-engine';
import {
  PreviousTransformC,
  Random,
  TransformC,
  createTransform,
  createTransformSnapshotSystem,
  vec3,
  type Entity,
  type Transform,
} from '@reality/engine-core';
import {
  CharacterBodyC,
  CharacterMotorC,
  DEFAULT_MOTOR,
  MoveIntentC,
  StaticBoxC,
  createCharacterMovementSystem,
  emptyIntent,
  type CharacterBody,
} from '@reality/shared-game-logic';
import {
  DaylightEnvironment,
  KeyboardInput,
  RenderNodeC,
  RenderOrder,
  RenderQuality,
  ThirdPersonCamera,
  TouchControls,
  createRenderSyncSystem,
  type BrowserRuntime,
} from '@reality/web-runtime';
import { createGroundMaterial, pbr } from './materials.js';
import { Forest, TRUNK_COLLIDER_HALF, TRUNK_COLLIDER_HEIGHT } from './trees.js';
import {
  TOUCH_STICK_X,
  TOUCH_STICK_Y,
  createPlayerActions,
  createPlayerInputSystem,
} from './playerInput.js';

/** Playable area: ±WORLD_HALF_SIZE on X and Z. The terrain extends further to the horizon. */
export const WORLD_HALF_SIZE = 100;
/**
 * Vertex tint multiplied with the grass texture: darker, browner on steep
 * slopes and at altitude, so relief reads even without shadows (tier low).
 */
function terrainTint(height: number, normalY: number): readonly [number, number, number] {
  const steep = Math.min(1, Math.max(0, (0.92 - normalY) / 0.25)); // 0 flat … 1 ≈ 40°+
  const high = Math.min(1, Math.max(0, (height - 14) / 20));
  const rock = Math.max(steep, high * 0.8);
  return [1 + 0.15 * rock, 1 - 0.3 * rock, 1 - 0.45 * rock];
}

/** Crates are scattered within this half extent. */
const CRATE_AREA = 56;

export interface TestWorld {
  player: Entity;
  camera: ThirdPersonCamera;
  environment: DaylightEnvironment;
  terrain: HeightField;
  forest: Forest;
  renderOrder: RenderOrder;
  /** On-screen controls for touch devices (stick, jump, toolbar). */
  touch: TouchControls;
  renderQuality: RenderQuality;
  staticColliders: number;
  playerTransform(): Readonly<Transform>;
  playerBody(): Readonly<CharacterBody>;
  dispose(): void;
}

/**
 * Milestone 1 test scene: a walkable, lit, shadowed area with static
 * obstacles and a controllable character. Layout is generated from `seed`
 * and therefore reproducible.
 */
export function createTestWorld(runtime: BrowserRuntime, seed: string): TestWorld {
  const { scene, core, canvas } = runtime;
  const world = core.world;
  const rng = new Random(seed);

  // --- Terrain (pure data, shared with the movement rules) ---------------
  const terrain = generateTerrain({ seed });
  const groundHeight = (x: number, z: number): number => terrain.heightAt(x, z);

  // --- Environment, camera, render quality ------------------------------
  const environment = new DaylightEnvironment(scene);
  const camera = new ThirdPersonCamera(scene, canvas, { initialYaw: 0, groundHeight });
  scene.activeCamera = camera.camera;
  const renderQuality = new RenderQuality(runtime.engine, scene, camera.camera, environment.sun);
  runtime.setQualityApplier((tier) => renderQuality.apply(tier));

  // --- Ground: render mesh built from the same height field ---------------
  const meshData = buildTerrainMeshData(terrain, terrainTint);
  const ground = new Mesh('terrain', scene);
  // Front-to-back opaque order; terrain and sky last (they hide the least).
  const renderOrder = new RenderOrder(scene);
  renderOrder.setLayer(ground, 1);
  renderOrder.setLayer(environment.sky, 2);
  renderOrder.frontToBack = true;
  const vertexData = new VertexData();
  vertexData.positions = meshData.positions;
  vertexData.normals = meshData.normals;
  vertexData.uvs = meshData.uvs;
  vertexData.indices = meshData.indices;
  if (meshData.colors) vertexData.colors = meshData.colors;
  vertexData.applyToMesh(ground, false);
  ground.material = createGroundMaterial(scene, rng.fork('ground'), DEFAULT_TERRAIN.size / 4);
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.freezeWorldMatrix();

  /** Base height for an object with a square footprint: slightly sunk into slopes. */
  const baseHeight = (x: number, z: number, halfExtent: number): number =>
    terrain.minHeightUnder(x, z, halfExtent) - (terrain.heightAt(x, z) === 0 ? 0 : 0.1);

  // --- Static obstacles (render mesh + ECS collider) ----------------------
  let staticColliders = 0;
  const addStaticBox = (mesh: Mesh, center: Vector3, size: Vector3, castShadow = true): void => {
    mesh.position.copyFrom(center);
    mesh.receiveShadows = true;
    if (castShadow) renderQuality.addShadowCaster(mesh);
    mesh.freezeWorldMatrix();
    const half = size.scale(0.5);
    const e = world.createEntity();
    world.add(e, StaticBoxC, {
      min: vec3(center.x - half.x, center.y - half.y, center.z - half.z),
      max: vec3(center.x + half.x, center.y + half.y, center.z + half.z),
    });
    staticColliders++;
  };

  // Stone circle: a ring of pillars around the spawn.
  const stone = pbr(scene, 'stone', '#9a958c', 0.82);
  const pillarCount = 10;
  for (let i = 0; i < pillarCount; i++) {
    const angle = (i / pillarCount) * Math.PI * 2;
    const height = 3 + rng.range(0, 2.5);
    const size = new Vector3(1.2, height, 1.2);
    const pillar = CreateBox(`pillar-${i}`, { width: size.x, height: size.y, depth: size.z }, scene);
    pillar.material = stone;
    const px = Math.sin(angle) * 14;
    const pz = Math.cos(angle) * 14;
    addStaticBox(pillar, new Vector3(px, baseHeight(px, pz, 0.6) + height / 2, pz), size);
  }

  // Gate (two posts + lintel) north of the spawn.
  const gateMat = pbr(scene, 'gate', '#6e5a48', 0.7);
  const gateBase = Math.min(baseHeight(-2.5, 24, 0.4), baseHeight(2.5, 24, 0.4));
  for (const x of [-2.5, 2.5]) {
    const post = CreateBox(`gate-post-${x}`, { width: 0.8, height: 4.5, depth: 0.8 }, scene);
    post.material = gateMat;
    addStaticBox(post, new Vector3(x, gateBase + 2.25, 24), new Vector3(0.8, 4.5, 0.8));
  }
  const lintel = CreateBox('gate-lintel', { width: 6.6, height: 0.7, depth: 1 }, scene);
  lintel.material = gateMat;
  lintel.position.set(0, gateBase + 4.85, 24);
  lintel.receiveShadows = true;
  renderQuality.addShadowCaster(lintel);
  lintel.freezeWorldMatrix();

  // Crates: one source mesh, GPU instances for the rest (instanced rendering).
  const crateMat = pbr(scene, 'crate', '#a0703d', 0.65);
  const crateSource = CreateBox('crate', { size: 1.2 }, scene);
  crateSource.material = crateMat;
  crateSource.receiveShadows = true;
  renderQuality.addShadowCaster(crateSource);
  const crateRng = rng.fork('crates');
  let placed = 0;
  const crates: { x: number; z: number }[] = [];
  for (let attempt = 0; attempt < 400 && placed < 40; attempt++) {
    const x = crateRng.range(-CRATE_AREA, CRATE_AREA);
    const z = crateRng.range(-CRATE_AREA, CRATE_AREA);
    const r = Math.hypot(x, z);
    if (r < 18 || (Math.abs(x) < 5 && z > 18 && z < 30)) continue; // keep spawn and gate clear
    const instance = placed === 0 ? crateSource : crateSource.createInstance(`crate-${placed}`);
    const base = baseHeight(x, z, 0.6);
    instance.position.set(x, base + 0.6, z);
    instance.freezeWorldMatrix();
    const e = world.createEntity();
    world.add(e, StaticBoxC, { min: vec3(x - 0.6, base, z - 0.6), max: vec3(x + 0.6, base + 1.2, z + 0.6) });
    staticColliders++;
    crates.push({ x, z });
    placed++;
  }

  // Forest: planned from the seed on the terrain, drawn with thin instances.
  // A corridor north of the gate stays free (future road to the village).
  const northRoad = (x: number, z: number): boolean => Math.abs(x) < 8 && z > 0;
  const nearCrate = (x: number, z: number): boolean => crates.some((c) => Math.abs(c.x - x) < 2.5 && Math.abs(c.z - z) < 2.5);
  const trees = planTrees(terrain, { seed, exclude: (x, z) => northRoad(x, z) || nearCrate(x, z) });
  const forest = new Forest(scene, trees, renderQuality);
  for (const t of trees) {
    // Trunk colliders only where the player can go.
    if (Math.abs(t.x) > WORLD_HALF_SIZE + 2 || Math.abs(t.z) > WORLD_HALF_SIZE + 2) continue;
    const h = TRUNK_COLLIDER_HALF * t.scale;
    const e = world.createEntity();
    world.add(e, StaticBoxC, {
      min: vec3(t.x - h, t.y - 0.2, t.z - h),
      max: vec3(t.x + h, t.y + TRUNK_COLLIDER_HEIGHT * t.scale, t.z + h),
    });
    staticColliders++;
  }

  // PBR showcase: roughness (left→right) × metallic (front/back row).
  for (let i = 0; i < 6; i++) {
    for (let m = 0; m < 2; m++) {
      const roughness = 0.05 + i * 0.18;
      const sphere = CreateSphere(`pbr-${i}-${m}`, { diameter: 1.1, segments: 24 }, scene);
      sphere.material = pbr(scene, `pbr-${i}-${m}`, m === 1 ? '#d8b25a' : '#c23b3b', roughness, m);
      const sx = -9 + i * 1.6;
      const sz = -8 - m * 1.6;
      const position = new Vector3(sx, terrain.heightAt(sx, sz) + 0.55, sz);
      addStaticBox(sphere, position, new Vector3(1.1, 1.1, 1.1));
    }
  }

  // --- Player ---------------------------------------------------------------
  const playerNode = new TransformNode('player', scene);
  const body = CreateCapsule('player-body', { height: 1.8, radius: 0.4, tessellation: 20 }, scene);
  body.parent = playerNode;
  body.position.y = 0.9;
  const playerMat = pbr(scene, 'player', '#2f6fd6', 0.45, 0.1);
  body.material = playerMat;
  const visor = CreateBox('player-visor', { width: 0.5, height: 0.18, depth: 0.2 }, scene);
  visor.parent = playerNode;
  visor.position.set(0, 1.5, 0.33);
  const visorMat = pbr(scene, 'visor', '#101418', 0.15, 0.8);
  visorMat.emissiveColor = new Color3(0.1, 0.55, 1);
  visor.material = visorMat;
  renderQuality.addShadowCaster(body);
  renderQuality.addShadowCaster(visor);

  const player = world.createEntity();
  const spawn = createTransform(0, 0, 0, 0);
  world.add(player, TransformC, spawn);
  world.add(player, PreviousTransformC, createTransform(0, 0, 0, 0));
  world.add(player, CharacterBodyC, { velocity: vec3(), radius: 0.4, grounded: true });
  world.add(player, CharacterMotorC, { ...DEFAULT_MOTOR });
  world.add(player, MoveIntentC, emptyIntent());
  world.add(player, RenderNodeC, playerNode);
  camera.snapTo(spawn.position);

  // --- Systems ---------------------------------------------------------------
  const actions = createPlayerActions();
  const keyboard = new KeyboardInput(actions);
  const touch = new TouchControls(actions, document.body, { axisX: TOUCH_STICK_X, axisY: TOUCH_STICK_Y });
  core
    .addFixedSystem(createPlayerInputSystem(actions, player, () => camera.yaw))
    .addFixedSystem(createTransformSnapshotSystem())
    .addFixedSystem(
      createCharacterMovementSystem({
        gravity: 20,
        groundHeight,
        bounds: { minX: -WORLD_HALF_SIZE, maxX: WORLD_HALF_SIZE, minZ: -WORLD_HALF_SIZE, maxZ: WORLD_HALF_SIZE },
      }),
    )
    .addFrameSystem(createRenderSyncSystem())
    .addFrameSystem({
      name: 'camera-follow',
      update: ({ dt }) => camera.follow(playerNode.position, dt),
    })
    .addFrameSystem({
      name: 'forest-shadows',
      update: () => forest.update(camera.camera.position.x, camera.camera.position.z),
    });

  return {
    player,
    camera,
    environment,
    terrain,
    forest,
    renderOrder,
    touch,
    renderQuality,
    staticColliders,
    playerTransform: () => world.require(player, TransformC),
    playerBody: () => world.require(player, CharacterBodyC),
    dispose: () => {
      keyboard.dispose();
      touch.dispose();
      forest.dispose();
      renderQuality.dispose();
      environment.dispose();
      camera.dispose();
    },
  };
}
