import {
  Color3,
  CreateBox,
  CreateSphere,
  Mesh,
  TransformNode,
  Vector3,
} from '@reality/web-runtime/babylon';
import { DEFAULT_TERRAIN, generateTerrain, type HeightField } from '@reality/terrain-engine';
import { BiomeMap, houseBounds, planBoulders, planTrees, planVillage, type VillagePlan } from '@reality/world-engine';
import {
  PreviousTransformC,
  Random,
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
import { pbr } from './materials.js';
import { TINT_GAIN, applyPlanarUvs, photoMaterial, photoMaterialDetail, photoUvScale } from './photoMaterials.js';
import { Forest, TRUNK_COLLIDER_HALF, TRUNK_COLLIDER_HEIGHT } from './trees.js';
import { GroundCover } from './groundCover.js';
import { TerrainChunks } from './terrainChunks.js';
import { Boulders, boulderCollider } from './boulders.js';
import { createVillage } from './village.js';
import { CharacterView } from './character.js';
import { Villagers } from './npcs.js';
import { buildVillageNav, defaultVillagers } from '@reality/npc-intelligence';
import { dnaFromSeed } from '@reality/character-engine';
import {
  TOUCH_STICK_X,
  TOUCH_STICK_Y,
  createPlayerActions,
  createPlayerInputSystem,
} from './playerInput.js';

/** Playable area: ±WORLD_HALF_SIZE on X and Z. The terrain extends further to the horizon. */
export const WORLD_HALF_SIZE = 100;
/** Village north of the spawn, at the end of the road through the gate. */
const VILLAGE = { center: { x: 0, z: 70 }, radius: 30, blend: 14 } as const;
/** Half width of the dirt road from the gate to the village. */
const ROAD_HALF_WIDTH = 2.5;
/** Grass albedo × this ≈ packed dirt (#8a6a48 over the #5d7a3a grass base, linear). */
const DIRT_TINT = [2.3, 0.74, 1.5] as const;
/**
 * The tints below were tuned against a grass-colored ground texture of about
 * #5d7a3a; the ground photo texture is neutral (mean linear luminance
 * TINT_MEAN), so the vertex tint carries that base color.
 */
const GROUND_BASE = [0.1095, 0.1946, 0.0423].map((c) => c * TINT_GAIN) as [number, number, number];

/** 0 … 1: how much of a dirt path lies at (x, z) — road, village streets, plaza (1 m soft edge). */
function pathWeight(x: number, z: number, village: Pick<VillagePlan, 'center' | 'radius' | 'streetWidth' | 'plazaSize'>): number {
  const edge = (distanceInside: number): number => Math.min(1, Math.max(0, distanceInside + 0.5));
  const { center, radius, streetWidth, plazaSize } = village;
  const dx = x - center.x;
  const dz = z - center.z;
  const inVillage = edge(radius - 2 - Math.hypot(dx, dz));
  const streets = Math.max(edge(streetWidth / 2 - Math.abs(dx)), edge(streetWidth / 2 - Math.abs(dz)));
  const plaza = Math.min(edge(plazaSize / 2 - Math.abs(dx)), edge(plazaSize / 2 - Math.abs(dz)));
  const road = Math.min(edge(ROAD_HALF_WIDTH - Math.abs(x)), edge(z - 22), edge(center.z - z));
  return Math.max(road, inVillage * Math.max(streets, plaza));
}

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
  village: Pick<VillagePlan, 'center' | 'radius' | 'streetWidth' | 'plazaSize'>,
  biomes: BiomeMap,
): readonly [number, number, number] {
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
  const dirt = pathWeight(x, z, village);
  return [
    (base[0] + (DIRT_TINT[0] - base[0]) * dirt) * GROUND_BASE[0],
    (base[1] + (DIRT_TINT[1] - base[1]) * dirt) * GROUND_BASE[1],
    (base[2] + (DIRT_TINT[2] - base[2]) * dirt) * GROUND_BASE[2],
  ];
}

/** Crates are scattered within this half extent. */
const CRATE_AREA = 56;

export interface TestWorld {
  player: Entity;
  camera: ThirdPersonCamera;
  environment: DaylightEnvironment;
  clock: WorldClock;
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
  /** Seed number of the player's look (Character DNA). */
  look(): number;
  /** Switch the player to the next look (new DNA from the next seed). */
  nextLook(): void;
  /** Photo materials, how many draw normal / ARM maps on the current tier, and scene textures still loading. */
  textures(): { photoMaterials: number; normalMaps: number; armMaps: number; loading: number };
  dispose(): void;
}

/** DNA seed of look number `n`: the same number always gives the same character. */
export const lookSeed = (n: number): string => `look-${n}`;

/**
 * Milestone 1 test scene: a walkable, lit, shadowed area with static
 * obstacles and a controllable character. Layout is generated from `seed`
 * and therefore reproducible.
 */
export function createTestWorld(runtime: BrowserRuntime, seed: string, startHours = 10, startLook = 0): TestWorld {
  const { scene, core, canvas } = runtime;
  const world = core.world;
  const rng = new Random(seed);

  // --- Terrain (pure data, shared with the movement rules) ---------------
  const terrain = generateTerrain({
    seed,
    flatZones: [{ ...VILLAGE.center, radius: VILLAGE.radius, blend: VILLAGE.blend }],
  });
  const village = planVillage(terrain, { seed, center: VILLAGE.center, radius: VILLAGE.radius });
  const biomes = new BiomeMap(terrain, { seed, clearings: [{ ...VILLAGE.center, radius: VILLAGE.radius + 4 }] });
  const groundHeight = (x: number, z: number): number => terrain.heightAt(x, z);

  // --- Environment, camera, render quality ------------------------------
  // Time of day: advanced by the fixed simulation step, drives sun, moon, sky and lights.
  const clock = new WorldClock({ startHours });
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
    (h, n, x, z) => terrainTint(h, n, x, z, village, biomes),
  );
  terrainChunks.update(0, 0); // builds every chunk once, for the first frame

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
  const stone = photoMaterial(scene, 'stone', 'rock', { metersPerTile: 2 });
  stone.albedoColor = Color3.FromHexString('#9a958c').toLinearSpace().scale(TINT_GAIN);
  const pillarCount = 10;
  for (let i = 0; i < pillarCount; i++) {
    const angle = (i / pillarCount) * Math.PI * 2;
    const height = 3 + rng.range(0, 2.5);
    const size = new Vector3(1.2, height, 1.2);
    const pillar = CreateBox(`pillar-${i}`, { width: size.x, height: size.y, depth: size.z }, scene);
    applyPlanarUvs(pillar, photoUvScale(stone));
    pillar.material = stone;
    const px = Math.sin(angle) * 14;
    const pz = Math.cos(angle) * 14;
    addStaticBox(pillar, new Vector3(px, baseHeight(px, pz, 0.6) + height / 2, pz), size);
  }

  // Gate (two posts + lintel) north of the spawn.
  const gateMat = photoMaterial(scene, 'gate', 'wood', { metersPerTile: 1.6 });
  gateMat.albedoColor = new Color3(1.3, 1.2, 1.1);
  const gateBase = Math.min(baseHeight(-2.5, 24, 0.4), baseHeight(2.5, 24, 0.4));
  for (const x of [-2.5, 2.5]) {
    const post = CreateBox(`gate-post-${x}`, { width: 0.8, height: 4.5, depth: 0.8 }, scene);
    applyPlanarUvs(post, photoUvScale(gateMat));
    post.material = gateMat;
    addStaticBox(post, new Vector3(x, gateBase + 2.25, 24), new Vector3(0.8, 4.5, 0.8));
  }
  const lintel = CreateBox('gate-lintel', { width: 6.6, height: 0.7, depth: 1 }, scene);
  applyPlanarUvs(lintel, photoUvScale(gateMat));
  lintel.material = gateMat;
  lintel.position.set(0, gateBase + 4.85, 24);
  lintel.receiveShadows = true;
  renderQuality.addShadowCaster(lintel);
  lintel.freezeWorldMatrix();

  // Crates: one source mesh, GPU instances for the rest (instanced rendering).
  const crateMat = photoMaterial(scene, 'crate', 'wood', { metersPerTile: 1.2 });
  crateMat.albedoColor = new Color3(2.2, 1.7, 1.25); // lighter, warmer wood than the weathered planks
  const crateSource = CreateBox('crate', { size: 1.2 }, scene);
  applyPlanarUvs(crateSource, photoUvScale(crateMat));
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
    if (Math.abs(x) < ROAD_HALF_WIDTH + 2 && z > 0) continue; // road to the village
    if (Math.hypot(x - VILLAGE.center.x, z - VILLAGE.center.z) < VILLAGE.radius + 3) continue;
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
  const inVillage = (x: number, z: number): boolean =>
    Math.hypot(x - VILLAGE.center.x, z - VILLAGE.center.z) < VILLAGE.radius + 4;
  const trees = planTrees(terrain, {
    seed,
    biomes,
    exclude: (x, z) => northRoad(x, z) || nearCrate(x, z) || inVillage(x, z),
  });
  const forest = new Forest(scene, trees, renderQuality);

  // Boulders: mostly in the highland; not on paths, in the village, at crates or trunks.
  const treeCells = new Map<string, { x: number; z: number }[]>();
  for (const t of trees) {
    const key = `${Math.floor(t.x / 4)}:${Math.floor(t.z / 4)}`;
    treeCells.set(key, [...(treeCells.get(key) ?? []), t]);
  }
  const nearTree = (x: number, z: number): boolean => {
    const cx = Math.floor(x / 4);
    const cz = Math.floor(z / 4);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        if (treeCells.get(`${cx + i}:${cz + j}`)?.some((t) => Math.hypot(t.x - x, t.z - z) < 2.5)) return true;
      }
    }
    return false;
  };
  const boulderPlan = planBoulders(terrain, {
    seed,
    biomes,
    exclude: (x, z) => northRoad(x, z) || nearCrate(x, z) || inVillage(x, z) || nearTree(x, z),
  });
  const boulders = new Boulders(scene, boulderPlan, renderQuality);
  for (const b of boulderPlan) {
    if (Math.abs(b.x) > WORLD_HALF_SIZE + 4 || Math.abs(b.z) > WORLD_HALF_SIZE + 4) continue;
    const c = boulderCollider(b);
    world.add(world.createEntity(), StaticBoxC, { min: vec3(c.minX, c.minY, c.minZ), max: vec3(c.maxX, c.maxY, c.maxZ) });
    staticColliders++;
  }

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
      return 1 - pathWeight(x, z, village);
    },
  });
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

  // Village: one mesh per surface material (all houses together) + a box collider per house and the well.
  for (const mesh of createVillage(scene, village)) {
    if (!mesh.name.endsWith('water') && !mesh.name.endsWith('glass')) renderQuality.addShadowCaster(mesh);
  }
  for (const house of village.houses) {
    const b = houseBounds(house);
    const e = world.createEntity();
    world.add(e, StaticBoxC, {
      min: vec3(b.minX, house.y - 0.4, b.minZ),
      max: vec3(b.maxX, house.y + house.wallHeight + house.roofHeight, b.maxZ),
    });
    staticColliders++;
  }
  {
    const { x, z, y, radius } = village.well;
    const e = world.createEntity();
    world.add(e, StaticBoxC, { min: vec3(x - radius, y - 0.4, z - radius), max: vec3(x + radius, y + 0.9, z + radius) });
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
  // Low-poly body from the Character DNA, animated by the locomotion state machine.
  const characterMaterial = pbr(scene, 'characters', '#ffffff', 0.8);
  let look = startLook;
  const createCharacter = (): CharacterView => {
    const view = new CharacterView(scene, dnaFromSeed(lookSeed(look)), 'player', characterMaterial);
    view.root.parent = playerNode;
    renderQuality.addShadowCaster(view.mesh);
    return view;
  };
  let character = createCharacter();

  const player = world.createEntity();
  const spawn = createTransform(0, 0, 0, 0);
  world.add(player, TransformC, spawn);
  world.add(player, PreviousTransformC, createTransform(0, 0, 0, 0));
  world.add(player, CharacterBodyC, { velocity: vec3(), radius: 0.4, grounded: true });
  world.add(player, CharacterMotorC, { ...DEFAULT_MOTOR });
  world.add(player, MoveIntentC, emptyIntent());
  world.add(player, RenderNodeC, playerNode);
  camera.snapTo(spawn.position);

  // --- Villagers: five NPCs with daily routines (local state machines, no AI calls) ---
  const villageNav = buildVillageNav(village);
  const villagers = new Villagers(
    scene,
    world,
    villageNav,
    defaultVillagers(villageNav, seed),
    clock,
    groundHeight,
    characterMaterial,
    renderQuality,
  );

  // --- Systems ---------------------------------------------------------------
  const actions = createPlayerActions();
  const keyboard = new KeyboardInput(actions);
  const touch = new TouchControls(actions, document.body, { axisX: TOUCH_STICK_X, axisY: TOUCH_STICK_Y });
  core
    .addFixedSystem(createPlayerInputSystem(actions, player, () => camera.yaw))
    .addFixedSystem({ name: 'world-clock', update: ({ dt }) => clock.advance(dt) })
    .addFixedSystem(villagers.brainSystem())
    .addFixedSystem(createTransformSnapshotSystem())
    .addFixedSystem(
      createCharacterMovementSystem({
        gravity: 20,
        groundHeight,
        bounds: { minX: -WORLD_HALF_SIZE, maxX: WORLD_HALF_SIZE, minZ: -WORLD_HALF_SIZE, maxZ: WORLD_HALF_SIZE },
      }),
    )
    .addFixedSystem(villagers.separationSystem(player))
    .addFrameSystem(createRenderSyncSystem())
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

  return {
    player,
    camera,
    environment,
    clock,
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
    staticColliders,
    playerTransform: () => world.require(player, TransformC),
    playerBody: () => world.require(player, CharacterBodyC),
    character: () => character,
    villagers,
    look: () => look,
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
      look++;
      character = createCharacter();
    },
    dispose: () => {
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
