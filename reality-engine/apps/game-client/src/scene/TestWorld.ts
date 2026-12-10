import {
  Color3,
  CreateBox,
  CreateSphere,
  Mesh,
  TransformNode,
} from '@reality/web-runtime/babylon';
import { DEFAULT_TERRAIN, type HeightField } from '@reality/terrain-engine';
import { BiomeMap, houseBounds, type VillagePlan } from '@reality/world-engine';
import {
  PreviousTransformC,
  TransformC,
  createTransform,
  WorldClock,
  createTransformSnapshotSystem,
  rayAabbDistance,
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
import { buildVillageNav, defaultVillagers } from '@reality/npc-intelligence';
import { PLAYER_RADIUS, VillagerSim, nearestNpc, planTestWorld, separateAll, type NpcInfo, type TestWorldLayout } from '@reality/test-world';
import { CorrectionSmoother, Predictor, type InputCommand } from '@reality/netcode';
import { dnaFromSeed } from '@reality/character-engine';
import { pbr } from './materials.js';
import { TINT_GAIN, applyPlanarUvs, photoMaterial, photoMaterialDetail, photoUvScale } from './photoMaterials.js';
import { Forest } from './trees.js';
import { GroundCover } from './groundCover.js';
import { TerrainChunks } from './terrainChunks.js';
import { Boulders } from './boulders.js';
import { createVillage } from './village.js';
import { CharacterView, lookSeed } from './character.js';
import { Villagers } from './npcs.js';
import { RemotePlayers } from './remotePlayers.js';
import type { NetSession, NetStatus } from '../net/session.js';
import {
  TOUCH_STICK_X,
  TOUCH_STICK_Y,
  createPlayerActions,
  createPlayerInputSystem,
} from './playerInput.js';

export { WORLD_HALF_SIZE } from '@reality/test-world';
export { lookSeed } from './character.js';

/** Grass albedo × this ≈ packed dirt (#8a6a48 over the #5d7a3a grass base, linear). */
const DIRT_TINT = [2.3, 0.74, 1.5] as const;
/**
 * The tints below were tuned against a grass-colored ground texture of about
 * #5d7a3a; the ground photo texture is neutral (mean linear luminance
 * TINT_MEAN), so the vertex tint carries that base color.
 */
const GROUND_BASE = [0.1095, 0.1946, 0.0423].map((c) => c * TINT_GAIN) as [number, number, number];

/** Grass albedo × these: darker, mossier forest floor; dry, ochre highland. */
const FOREST_FLOOR_TINT = [0.78, 0.86, 0.7] as const;
const HIGHLAND_TINT = [1.3, 1.02, 0.6] as const;

/**
 * Vertex tint multiplied with the grass texture: per biome (meadow, forest
 * floor, dry highland), darker and browner on steep slopes and at altitude so
 * relief reads even without shadows (tier low); dirt on the road and streets.
 */
function terrainTint(
  height: number,
  normalY: number,
  x: number,
  z: number,
  layout: Pick<TestWorldLayout, 'biomes' | 'pathWeight'>,
): readonly [number, number, number] {
  const { biomes } = layout;
  const w = biomes.at(x, z);
  const biome = [0, 1, 2].map((k) => w.meadow + w.forest * FOREST_FLOOR_TINT[k]! + w.highland * HIGHLAND_TINT[k]!);
  const steep = Math.min(1, Math.max(0, (0.92 - normalY) / 0.25)); // 0 flat … 1 ≈ 40°+
  const high = Math.min(1, Math.max(0, (height - 14) / 20));
  const rock = Math.max(steep, high * 0.8);
  const base = [
    biome[0]! * (1 + 0.15 * rock),
    biome[1]! * (1 - 0.3 * rock),
    biome[2]! * (1 - 0.45 * rock),
  ] as const;
  const dirt = layout.pathWeight(x, z);
  return [
    (base[0] + (DIRT_TINT[0] - base[0]) * dirt) * GROUND_BASE[0],
    (base[1] + (DIRT_TINT[1] - base[1]) * dirt) * GROUND_BASE[1],
    (base[2] + (DIRT_TINT[2] - base[2]) * dirt) * GROUND_BASE[2],
  ];
}

/** Multiplayer diagnostics of the local client. */
export interface NetInfo {
  status: NetStatus;
  sessionId: string;
  /** Reconnected to the tab's earlier character (page reload). */
  resumed: boolean;
  rtt: number | null;
  reconnects: number;
  /** Other players in the room. */
  players: number;
  /** Own commands sent but not yet applied by the server. */
  pending: number;
  /** Seq of the newest own command. */
  seq: number;
  /** Largest and latest correction of the predicted position (m). */
  maxCorrection: number;
  lastCorrection: number;
  corrections: number;
  /** Other players as drawn. */
  remote: { id: string; x: number; y: number; z: number; look: number }[];
}

export interface TestWorldOptions {
  seed: string;
  startHours: number;
  startLook: number;
  /** Connected world room: the server simulates, this client predicts its player and interpolates the rest. */
  net?: NetSession | null;
}

export interface TestWorld {
  player: Entity;
  camera: ThirdPersonCamera;
  environment: DaylightEnvironment;
  clock: WorldClock;
  layout: TestWorldLayout;
  terrain: HeightField;
  terrainChunks: TerrainChunks;
  forest: Forest;
  boulders: Boulders;
  biomes: BiomeMap;
  groundCover: GroundCover;
  village: VillagePlan;
  renderOrder: RenderOrder;
  /** On-screen controls for touch devices (stick, jump, toolbar). */
  touch: TouchControls;
  renderQuality: RenderQuality;
  staticColliders: number;
  playerTransform(): Readonly<Transform>;
  playerBody(): Readonly<CharacterBody>;
  /** The player's animated body (replaced by `nextLook`). */
  character(): CharacterView;
  villagers: Villagers;
  /** The villagers: who, where, doing what. */
  npcs(): NpcInfo[];
  /** The visible villager closest to (x, z) within `maxDistance`, or null. */
  nearestNpc(x: number, z: number, maxDistance: number): NpcInfo | null;
  /** Seed number of the player's look (Character DNA). */
  look(): number;
  /** Switch the player to the next look (new DNA from the next seed). */
  nextLook(): void;
  /** Speed of the world clock (online: asks the server, which owns the clock). */
  setTimeScale(scale: number): void;
  /** Multiplayer state, or null in single player. */
  net(): NetInfo | null;
  /** Photo materials, how many draw normal / ARM maps on the current tier, and scene textures still loading. */
  textures(): { photoMaterials: number; normalMaps: number; armMaps: number; loading: number };
  dispose(): void;
}

/** Input commands go to the server every this many fixed steps (30 Hz at 60 Hz). */
const SEND_EVERY_STEPS = 2;

/**
 * Milestone 1 test scene: a walkable, lit, shadowed area with static
 * obstacles and a controllable character. Layout is generated from `seed`
 * and therefore reproducible; with `net` the world is shared: the server
 * owns players, villagers and clock.
 */
export function createTestWorld(runtime: BrowserRuntime, options: TestWorldOptions): TestWorld {
  const { scene, core, canvas } = runtime;
  const world = core.world;
  const net = options.net ?? null;
  const seed = net ? net.seed : options.seed;

  // --- Layout (pure data, the same on the server) --------------------------
  const layout = planTestWorld(seed);
  const { terrain, village, biomes } = layout;
  const groundHeight = (x: number, z: number): number => terrain.heightAt(x, z);

  // --- Environment, camera, render quality ------------------------------
  // Time of day: advanced by the fixed simulation step, drives sun, moon, sky and lights.
  const clock = new WorldClock({ startHours: net ? net.hours : options.startHours });
  if (net) clock.timeScale = net.timeScale;
  const environment = new DaylightEnvironment(scene, { hours: clock.hours });
  // Houses and the well keep the camera out (tree trunks do not: too thin, the view would jump).
  const viewBlockers = [
    ...village.houses.map((house) => {
      // Grown by the roof overhang (0.45 m) plus a little air for the near plane.
      const b = houseBounds(house);
      const g = 0.5;
      return {
        min: vec3(b.minX - g, house.y - 0.4, b.minZ - g),
        max: vec3(b.maxX + g, house.y + house.wallHeight + house.roofHeight + g, b.maxZ + g),
      };
    }),
    {
      min: vec3(village.well.x - village.well.radius, village.well.y - 0.4, village.well.z - village.well.radius),
      max: vec3(village.well.x + village.well.radius, village.well.y + 0.9, village.well.z + village.well.radius),
    },
  ];
  const camera = new ThirdPersonCamera(scene, canvas, {
    initialYaw: 0,
    groundHeight,
    obstacleDistance: (origin, direction, maxDistance) => {
      let nearest: number | null = null;
      for (const box of viewBlockers) {
        const d = rayAabbDistance(origin, direction, box.min, box.max, nearest ?? maxDistance);
        if (d !== null) nearest = d;
      }
      return nearest;
    },
  });
  scene.activeCamera = camera.camera;
  const renderQuality = new RenderQuality(runtime.engine, scene, camera.camera, environment.sun);
  runtime.setQualityApplier((tier) => {
    renderQuality.apply(tier);
    photoMaterialDetail(scene).apply(tier);
  });

  // --- Ground: chunked render mesh of the same height field (LOD by distance) ---
  // Front-to-back opaque order; terrain and sky last (they hide the least).
  const renderOrder = new RenderOrder(scene);
  renderOrder.setLayer(environment.sky, 2);
  renderOrder.frontToBack = true;
  const terrainChunks = new TerrainChunks(
    scene,
    terrain,
    photoMaterial(scene, 'ground', 'ground', {
      metersPerTile: 3,
      metersPerUvUnit: DEFAULT_TERRAIN.size, // terrain UVs run 0 … 1 across the whole field
      environmentIntensity: 0.6,
      roughness: 0.95,
      large: true,
    }),
    renderOrder,
    (h, n, x, z) => terrainTint(h, n, x, z, layout),
  );
  terrainChunks.update(0, 0); // builds every chunk once, for the first frame

  // --- Static obstacles: meshes here, colliders from the layout -----------
  const placeStatic = (mesh: Mesh, x: number, y: number, z: number, castShadow = true): void => {
    mesh.position.set(x, y, z);
    mesh.receiveShadows = true;
    if (castShadow) renderQuality.addShadowCaster(mesh);
    mesh.freezeWorldMatrix();
  };

  // Stone circle: a ring of pillars around the spawn.
  const stone = photoMaterial(scene, 'stone', 'rock', { metersPerTile: 2 });
  stone.albedoColor = Color3.FromHexString('#9a958c').toLinearSpace().scale(TINT_GAIN);
  layout.pillars.forEach((p, i) => {
    const pillar = CreateBox(`pillar-${i}`, { width: p.size, height: p.height, depth: p.size }, scene);
    applyPlanarUvs(pillar, photoUvScale(stone));
    pillar.material = stone;
    placeStatic(pillar, p.x, p.base + p.height / 2, p.z);
  });

  // Gate (two posts + lintel) north of the spawn.
  const gateMat = photoMaterial(scene, 'gate', 'wood', { metersPerTile: 1.6 });
  gateMat.albedoColor = new Color3(1.3, 1.2, 1.1);
  const { gate } = layout;
  for (const x of gate.postXs) {
    const post = CreateBox(`gate-post-${x}`, { width: gate.postSize.x, height: gate.postSize.y, depth: gate.postSize.z }, scene);
    applyPlanarUvs(post, photoUvScale(gateMat));
    post.material = gateMat;
    placeStatic(post, x, gate.base + gate.postSize.y / 2, gate.z);
  }
  const lintel = CreateBox('gate-lintel', { width: gate.lintel.width, height: gate.lintel.height, depth: gate.lintel.depth }, scene);
  applyPlanarUvs(lintel, photoUvScale(gateMat));
  lintel.material = gateMat;
  placeStatic(lintel, 0, gate.lintel.centerY, gate.z);

  // Crates: one source mesh, GPU instances for the rest (instanced rendering).
  const crateMat = photoMaterial(scene, 'crate', 'wood', { metersPerTile: 1.2 });
  crateMat.albedoColor = new Color3(2.2, 1.7, 1.25); // lighter, warmer wood than the weathered planks
  const crateSource = CreateBox('crate', { size: 1.2 }, scene);
  applyPlanarUvs(crateSource, photoUvScale(crateMat));
  crateSource.material = crateMat;
  crateSource.receiveShadows = true;
  renderQuality.addShadowCaster(crateSource);
  layout.crates.forEach((c, i) => {
    const instance = i === 0 ? crateSource : crateSource.createInstance(`crate-${i}`);
    instance.position.set(c.x, c.base + c.size / 2, c.z);
    instance.freezeWorldMatrix();
  });

  // Forest and boulders: planned in the layout, drawn with thin instances.
  const forest = new Forest(scene, layout.trees, renderQuality);
  const boulders = new Boulders(scene, layout.boulders, renderQuality);

  // Grass and flowers, streamed around the camera; none on paths, in houses or the well.
  const houseFootprints = village.houses.map((house) => houseBounds(house));
  const groundCover = new GroundCover(scene, terrain, renderQuality, {
    seed,
    biomes,
    mask: (x, z) => {
      for (const b of houseFootprints) {
        if (x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3) return 0;
      }
      if (Math.hypot(x - village.well.x, z - village.well.z) < village.well.radius + 0.4) return 0;
      return 1 - layout.pathWeight(x, z);
    },
  });

  // Village: one mesh per surface material (all houses together).
  for (const mesh of createVillage(scene, village)) {
    if (!mesh.name.endsWith('water') && !mesh.name.endsWith('glass')) renderQuality.addShadowCaster(mesh);
  }

  // PBR showcase: roughness (left→right) × metallic (front/back row).
  for (const s of layout.spheres) {
    const name = `pbr-${Math.round((s.roughness - 0.05) / 0.18)}-${s.metallic}`;
    const sphere = CreateSphere(name, { diameter: s.diameter, segments: 24 }, scene);
    sphere.material = pbr(scene, name, s.metallic === 1 ? '#d8b25a' : '#c23b3b', s.roughness, s.metallic);
    placeStatic(sphere, s.x, s.y, s.z);
  }

  // Colliders: exactly the server's list, in the same order.
  for (const box of layout.colliders) world.add(world.createEntity(), StaticBoxC, box);

  // --- Player ---------------------------------------------------------------
  const playerNode = new TransformNode('player', scene);
  // Low-poly body from the Character DNA, animated by the locomotion state machine.
  const characterMaterial = pbr(scene, 'characters', '#ffffff', 0.8);
  let look = net ? net.own().look : options.startLook;
  const createCharacter = (): CharacterView => {
    const view = new CharacterView(scene, dnaFromSeed(lookSeed(look)), 'player', characterMaterial);
    view.root.parent = playerNode;
    renderQuality.addShadowCaster(view.mesh);
    return view;
  };
  let character = createCharacter();

  const player = world.createEntity();
  const own = net?.own();
  const spawn = own ? createTransform(own.x, own.y, own.z, own.yaw) : createTransform(0, 0, 0, 0);
  world.add(player, TransformC, spawn);
  world.add(player, PreviousTransformC, createTransform(spawn.position.x, spawn.position.y, spawn.position.z, spawn.yaw));
  world.add(player, CharacterBodyC, {
    velocity: own ? vec3(own.vx, own.vy, own.vz) : vec3(),
    radius: PLAYER_RADIUS,
    grounded: own ? own.grounded : true,
  });
  world.add(player, CharacterMotorC, { ...DEFAULT_MOTOR });
  world.add(player, MoveIntentC, emptyIntent());
  world.add(player, RenderNodeC, playerNode);
  camera.snapTo(spawn.position);

  // --- Villagers: five NPCs with daily routines (local state machines, no AI calls) ---
  const villageNav = buildVillageNav(village);
  const profiles = defaultVillagers(villageNav, seed);
  const villagers = new Villagers(scene, world, profiles, characterMaterial, renderQuality);
  // Single player: simulated here. Multiplayer: the server simulates them, we draw its states.
  const villagerSim = net ? null : new VillagerSim(villageNav, profiles, clock.hours, groundHeight);
  if (villagerSim) villagers.copyFromSim(villagerSim, true);

  // --- Systems ---------------------------------------------------------------
  const actions = createPlayerActions();
  const keyboard = new KeyboardInput(actions);
  const touch = new TouchControls(actions, document.body, { axisX: TOUCH_STICK_X, axisY: TOUCH_STICK_Y });
  const movement = createCharacterMovementSystem(layout.movement);
  const remotePlayers = net ? new RemotePlayers(scene, world, characterMaterial, renderQuality) : null;
  const predictor = new Predictor(DEFAULT_MOTOR, layout.movement, core.clock.stepSeconds, own?.ack ?? 0);
  const smoother = new CorrectionSmoother();
  const correction = { max: 0, last: 0, count: 0 };

  core.addFixedSystem(createPlayerInputSystem(actions, player, () => camera.yaw));
  if (net && remotePlayers) {
    // --- Multiplayer: predict the own player, send its commands, follow the server ---
    const outbox: InputCommand[] = [];
    core.addFixedSystem({
      name: 'net-input',
      update: ({ tick }) => {
        outbox.push(predictor.record(world.require(player, MoveIntentC)));
        if (tick % SEND_EVERY_STEPS === 0) net.sendInputs(outbox.splice(0));
      },
    });
    net.onPatch = (server) => {
      const t = world.require(player, TransformC);
      const delta = predictor.reconcile(server, t, world.require(player, CharacterBodyC));
      // Keep the interpolated pose continuous; the smoother hides the jump on screen.
      const prev = world.require(player, PreviousTransformC);
      prev.position.x += delta.x;
      prev.position.y += delta.y;
      prev.position.z += delta.z;
      smoother.add(delta);
      const length = Math.hypot(delta.x, delta.y, delta.z);
      correction.last = length;
      correction.max = Math.max(correction.max, length);
      if (length > 1e-6) correction.count++;
      // The server owns the clock: follow its time and speed.
      clock.setHours(net.hours);
      clock.timeScale = net.timeScale;
    };
    net.onPlayersChanged = () => remotePlayers.sync(net.players);
    remotePlayers.sync(net.players);
    core
      .addFixedSystem({ name: 'world-clock', update: ({ dt }) => clock.advance(dt) })
      .addFixedSystem(createTransformSnapshotSystem())
      .addFixedSystem(movement)
      .addFrameSystem({
        // Others and villagers as the server had them a moment ago (interpolated between two states).
        name: 'net-interpolation',
        update: ({ dt }) => {
          const time = net.renderTime();
          remotePlayers.update(net.players, time, dt);
          net.npcs.forEach((npc, i) => {
            const s = npc.track.sample(time);
            if (s) villagers.setPose(i, s.x, s.y, s.z, s.yaw, { visible: s.visible, speed: s.speed, verticalSpeed: s.vy, grounded: s.grounded }, true);
          });
        },
      })
      .addFrameSystem(createRenderSyncSystem())
      .addFrameSystem({
        name: 'net-correction',
        update: ({ dt }) => {
          smoother.update(dt);
          playerNode.position.x += smoother.offset.x;
          playerNode.position.y += smoother.offset.y;
          playerNode.position.z += smoother.offset.z;
        },
      });
  } else if (villagerSim) {
    core
      .addFixedSystem({ name: 'world-clock', update: ({ dt }) => clock.advance(dt) })
      .addFixedSystem(createTransformSnapshotSystem())
      .addFixedSystem({ name: 'npc-sim', update: ({ dt }) => villagerSim.step(clock.hours, layout.movement, dt) })
      .addFixedSystem(movement)
      .addFixedSystem({
        // Characters do not walk through each other: the player and visible NPCs share the push half and half.
        name: 'character-separation',
        update: () => {
          const p = world.require(player, TransformC).position;
          separateAll([{ p, r: PLAYER_RADIUS }, ...villagerSim.bodies()]);
          villagers.copyFromSim(villagerSim);
        },
      })
      .addFrameSystem(createRenderSyncSystem());
  }
  core
    .addFrameSystem({
      // Animation follows what the simulation did: speed, vertical speed, ground contact.
      name: 'character-animation',
      update: ({ dt }) => {
        const body = world.require(player, CharacterBodyC);
        character.update(
          { speed: Math.hypot(body.velocity.x, body.velocity.z), verticalSpeed: body.velocity.y, grounded: body.grounded },
          dt,
        );
      },
    })
    .addFrameSystem({ name: 'npc-animation', update: ({ dt }) => villagers.update(dt) })
    .addFrameSystem({
      name: 'camera-follow',
      update: ({ dt }) => camera.follow(playerNode.position, dt),
    })
    .addFrameSystem({
      name: 'forest-shadows',
      update: () => {
        forest.update(camera.camera.position.x, camera.camera.position.z);
        boulders.update(camera.camera.position.x, camera.camera.position.z);
      },
    })
    .addFrameSystem({
      name: 'day-night',
      update: () => environment.setTime(clock.hours, performance.now()),
    })
    .addFrameSystem({
      name: 'terrain-lod',
      update: () => terrainChunks.update(camera.camera.position.x, camera.camera.position.z),
    })
    .addFrameSystem({
      name: 'ground-cover',
      update: () => groundCover.update(camera.camera.position.x, camera.camera.position.z),
    });

  const npcs = (): NpcInfo[] => {
    if (villagerSim) return villagerSim.info();
    return profiles.map((profile, i) => {
      const remote = net?.npcs[i];
      const pose = villagers.poseOf(i);
      return {
        id: profile.id,
        name: profile.name,
        role: profile.role,
        state: remote?.state ?? 'inside',
        activity: remote?.activity ?? '',
        place: remote?.place ?? '',
        ...pose,
      };
    });
  };

  return {
    player,
    camera,
    environment,
    clock,
    layout,
    terrain,
    terrainChunks,
    forest,
    boulders,
    biomes,
    groundCover,
    village,
    renderOrder,
    touch,
    renderQuality,
    staticColliders: layout.colliders.length,
    playerTransform: () => world.require(player, TransformC),
    playerBody: () => world.require(player, CharacterBodyC),
    character: () => character,
    villagers,
    npcs,
    nearestNpc: (x, z, maxDistance) => nearestNpc(npcs(), x, z, maxDistance),
    look: () => look,
    setTimeScale: (scale) => {
      if (net) net.sendTimeScale(scale);
      else clock.timeScale = scale;
    },
    net: () =>
      net && remotePlayers
        ? {
            status: net.status,
            sessionId: net.sessionId,
            resumed: net.resumed,
            rtt: net.rtt,
            reconnects: net.reconnects,
            players: net.players.size,
            pending: predictor.pendingCount,
            seq: predictor.lastSeq,
            maxCorrection: correction.max,
            lastCorrection: correction.last,
            corrections: correction.count,
            remote: remotePlayers.positions(),
          }
        : null,
    textures: () => {
      const detail = photoMaterialDetail(scene);
      return {
        photoMaterials: detail.materialCount,
        normalMaps: detail.normalMapCount,
        armMaps: detail.armMapCount,
        loading: scene.textures.filter((t) => !t.isReady()).length,
      };
    },
    nextLook: () => {
      character.dispose();
      look = (look + 1) % 1_000_000;
      character = createCharacter();
      net?.sendLook(look);
    },
    dispose: () => {
      if (net) {
        net.onPatch = null;
        net.onPlayersChanged = null;
      }
      remotePlayers?.dispose();
      villagers.dispose();
      character.dispose();
      keyboard.dispose();
      touch.dispose();
      forest.dispose();
      boulders.dispose();
      groundCover.dispose();
      terrainChunks.dispose();
      renderQuality.dispose();
      environment.dispose();
      camera.dispose();
    },
  };
}
