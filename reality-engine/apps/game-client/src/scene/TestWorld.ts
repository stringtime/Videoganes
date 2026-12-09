import {
  Color3,
  CreateBox,
  CreateCapsule,
  CreateGround,
  CreateSphere,
  TransformNode,
  Vector3,
  type Mesh,
} from '@reality/web-runtime/babylon';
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
  RenderQuality,
  ThirdPersonCamera,
  TouchControls,
  createRenderSyncSystem,
  type BrowserRuntime,
} from '@reality/web-runtime';
import { createGroundMaterial, pbr } from './materials.js';
import {
  TOUCH_STICK_X,
  TOUCH_STICK_Y,
  createPlayerActions,
  createPlayerInputSystem,
} from './playerInput.js';

export const WORLD_HALF_SIZE = 60;
const GROUND_SIZE = 480; // visual ground extends past the playable bounds to the fog

export interface TestWorld {
  player: Entity;
  camera: ThirdPersonCamera;
  environment: DaylightEnvironment;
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

  // --- Environment, camera, render quality ------------------------------
  const environment = new DaylightEnvironment(scene);
  const camera = new ThirdPersonCamera(scene, canvas, { initialYaw: 0 });
  scene.activeCamera = camera.camera;
  const renderQuality = new RenderQuality(runtime.engine, scene, camera.camera, environment.sun);
  runtime.setQualityApplier((tier) => renderQuality.apply(tier));

  // --- Ground --------------------------------------------------------------
  const ground = CreateGround('ground', { width: GROUND_SIZE, height: GROUND_SIZE }, scene);
  ground.material = createGroundMaterial(scene, rng.fork('ground'), GROUND_SIZE / 4);
  ground.receiveShadows = true;
  ground.isPickable = false;
  ground.freezeWorldMatrix();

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
    addStaticBox(pillar, new Vector3(Math.sin(angle) * 14, height / 2, Math.cos(angle) * 14), size);
  }

  // Gate (two posts + lintel) north of the spawn.
  const gateMat = pbr(scene, 'gate', '#6e5a48', 0.7);
  for (const x of [-2.5, 2.5]) {
    const post = CreateBox(`gate-post-${x}`, { width: 0.8, height: 4.5, depth: 0.8 }, scene);
    post.material = gateMat;
    addStaticBox(post, new Vector3(x, 2.25, 24), new Vector3(0.8, 4.5, 0.8));
  }
  const lintel = CreateBox('gate-lintel', { width: 6.6, height: 0.7, depth: 1 }, scene);
  lintel.material = gateMat;
  lintel.position.set(0, 4.85, 24);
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
  for (let attempt = 0; attempt < 400 && placed < 40; attempt++) {
    const x = crateRng.range(-WORLD_HALF_SIZE + 4, WORLD_HALF_SIZE - 4);
    const z = crateRng.range(-WORLD_HALF_SIZE + 4, WORLD_HALF_SIZE - 4);
    const r = Math.hypot(x, z);
    if (r < 18 || (Math.abs(x) < 5 && z > 18 && z < 30)) continue; // keep spawn and gate clear
    const instance = placed === 0 ? crateSource : crateSource.createInstance(`crate-${placed}`);
    instance.position.set(x, 0.6, z);
    instance.freezeWorldMatrix();
    const e = world.createEntity();
    world.add(e, StaticBoxC, { min: vec3(x - 0.6, 0, z - 0.6), max: vec3(x + 0.6, 1.2, z + 0.6) });
    staticColliders++;
    placed++;
  }

  // PBR showcase: roughness (left→right) × metallic (front/back row).
  for (let i = 0; i < 6; i++) {
    for (let m = 0; m < 2; m++) {
      const roughness = 0.05 + i * 0.18;
      const sphere = CreateSphere(`pbr-${i}-${m}`, { diameter: 1.1, segments: 24 }, scene);
      sphere.material = pbr(scene, `pbr-${i}-${m}`, m === 1 ? '#d8b25a' : '#c23b3b', roughness, m);
      const position = new Vector3(-9 + i * 1.6, 0.55, -8 - m * 1.6);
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
        groundHeight: () => 0,
        bounds: { minX: -WORLD_HALF_SIZE, maxX: WORLD_HALF_SIZE, minZ: -WORLD_HALF_SIZE, maxZ: WORLD_HALF_SIZE },
      }),
    )
    .addFrameSystem(createRenderSyncSystem())
    .addFrameSystem({
      name: 'camera-follow',
      update: ({ dt }) => camera.follow(playerNode.position, dt),
    });

  return {
    player,
    camera,
    environment,
    renderQuality,
    staticColliders,
    playerTransform: () => world.require(player, TransformC),
    playerBody: () => world.require(player, CharacterBodyC),
    dispose: () => {
      keyboard.dispose();
      touch.dispose();
      renderQuality.dispose();
      environment.dispose();
      camera.dispose();
    },
  };
}
