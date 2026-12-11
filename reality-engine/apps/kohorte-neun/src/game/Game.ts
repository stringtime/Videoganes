import {
  Color3,
  Constants,
  CreateCylinder,
  CreatePlane,
  CreateSphere,
  CreateTorus,
  DynamicTexture,
  Matrix,
  Mesh,
  StandardMaterial,
  Vector3,
  Viewport,
  type Scene,
} from '@reality/web-runtime/babylon';
import {
  ActionMap,
  PreviousTransformC,
  Random,
  TransformC,
  createTransform,
  createTransformSnapshotSystem,
  lerpAngle,
  vec3,
  type Entity,
  type PreviousTransform,
  type Transform,
} from '@reality/engine-core';
import {
  CharacterBodyC,
  CharacterMotorC,
  DEFAULT_MOTOR,
  HealthC,
  MoveIntentC,
  StaticBoxC,
  applyDamage,
  createCharacterMovementSystem,
  createHealth,
  emptyIntent,
  hasLineOfSight,
  pointInBox,
  progressRevive,
  rayBox,
  raySphere,
  regenerate,
  resolveCircleBox,
  type CharacterBody,
  type CharacterMotor,
  type Health,
  type MoveIntent,
  type StaticBox,
} from '@reality/shared-game-logic';
import {
  FirstPersonCamera,
  GamepadInput,
  KeyboardInput,
  tunedProfile,
  RenderNodeC,
  RenderOrder,
  RenderQuality,
  TouchControls,
  createRenderSyncSystem,
  lookCurve,
  wrapAngle,
  type BrowserRuntime,
} from '@reality/web-runtime';
import { Sfx } from './audio.js';
import { BRIEFING, ENEMIES, MISSIONS, SQUAD, type EnemyDef, type EnemyKind, type MissionDef, type ObjectiveDef, type SquadDef, type SquadKey } from './data.js';
import { Effects } from './fx.js';
import { Hud, type MarkerSpec } from './hud.js';
import {
  buildEnemy,
  buildShuttle,
  buildViewModel,
  createModelMaterials,
  type ModelInstance,
  type ModelTemplate,
} from './models.js';
import { Music } from './music.js';
import { KOHORTE_QUALITY } from './qualityTuning.js';
import { buildEnemyBody, buildSoldierBody } from './soldierBody.js';
import { SoldierTemplate } from './soldierFigure.js';
import { combatTarget } from './musicMath.js';
import { Overlay } from './overlay.js';
import { buildMissionWorld, type MissionWorld } from './world.js';

export type GameState = 'menu' | 'play' | 'pause' | 'outro' | 'over' | 'win';
type Team = 'f' | 'e';

const BINDINGS = {
  forward: ['KeyW'],
  back: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
  run: ['ShiftLeft', 'ShiftRight', 'TouchRun'],
  lookLeft: ['ArrowLeft'],
  lookRight: ['ArrowRight'],
  lookUp: ['ArrowUp'],
  lookDown: ['ArrowDown'],
  hold: ['KeyQ', 'Pad:Y', 'TouchHold'],
  focus: ['KeyE', 'Pad:LB', 'TouchFocus'],
  revive: ['KeyF', 'Pad:B', 'TouchRevive'],
  grenade: ['KeyG', 'Pad:RB', 'TouchGrenade'],
  reload: ['KeyR', 'Pad:X', 'TouchReload'],
  pause: ['KeyP', 'Pad:Start'],
  fire: ['Pad:RT', 'TouchFire'],
  sprint: ['Pad:L3'],
} as const;

const KEYS_HELP = [
  'Tastatur: WASD bewegen · Shift sprinten · Maus zielen · Linksklick feuern · Rechtsklick/G Granate · R nachladen · Q Position halten/folgen · E Feuer auf Ziel · F Kamerad wiederbeleben · P Pause · M Musik · F3 Leistungsdaten · F4 Grafikstufe',
  'Controller: linker Stick bewegen (L3 sprinten) · rechter Stick zielen · RT feuern · RB Granate · X nachladen · Y halten/folgen · LB Feuer auf Ziel · B wiederbeleben · Start Pause',
  'Touch (Tablet/Handy): Stick links bewegen (ganz ausgelenkt = sprinten) · rechts wischen zum Zielen · Feuer halten und dabei ziehen = schießen und zielen · Knöpfe für Granate, Nachladen, Halten, Ziel, Beleben',
].join('\n');

/** Touch look: radians of turn per screen width of finger travel (horizontal), less vertically. */
const TOUCH_TURN_PER_WIDTH = 2.4;

const PLAYER_SPEED = { walk: 6, run: 9 };
const MAG_SIZE = 30;
const RELOAD_TIME = 1.6;
const REVIVE_TIME_PLAYER = 2;
const REVIVE_TIME_SQUAD = 2.4;
const REVIVE_HP = 45;
const MAX_BOLTS = 600;

interface Unit {
  entity: Entity;
  team: Team;
  kind: EnemyKind | SquadKey | 'player';
  name: string;
  transform: Transform;
  prev: PreviousTransform;
  body: CharacterBody;
  motor: CharacterMotor;
  intent: MoveIntent;
  health: Health;
  model: ModelInstance | null;
  enemy: EnemyDef | null;
  squad: SquadDef | null;
  /** Aim / facing yaw; the model turns toward it. */
  face: number;
  visualFace: number;
  aimHeight: number;
  hitRadius: number;
  top: number;
  cooldown: number;
  retarget: number;
  target: Unit | null;
  aware: boolean;
  lastX: number;
  lastZ: number;
  strafe: number;
  strafeTimer: number;
  stuck: number;
  steering: boolean;
  wantSpeed: number;
  walk: number;
  grenadeCooldown: number;
  dead: boolean;
  lastPos: { x: number; z: number };
  /** Hit flash timer (enemies light up briefly when hit). */
  flash: number;
}

interface Bolt {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  team: Team;
  damage: number;
  life: number;
}

interface Grenade {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  team: Team;
  mesh: Mesh;
}

interface ObjectiveState {
  progress: number;
  waveTimer: number;
  waveIndex: number;
}

export interface GameOptions {
  seed: string;
  debug: boolean;
}

export interface GameSnapshot {
  state: GameState;
  missionIndex: number;
  missionId: string;
  doorsOpen: number;
  colliders: number;
  captive: boolean;
  music: { theme: string; level: number; enabled: boolean };
  gamepad: { connected: boolean; active: boolean };
  touch: { mode: boolean };
  effects: { ssao: boolean; sunShafts: boolean; filmic: boolean };
  /** World diagnostics: static meshes, trees, ground-cover clumps, height span of the valley (0 on flat maps). */
  terrain: { meshes: number; trees: number; groundCover: number; minHeight: number; maxHeight: number; sky: string };
  objectiveIndex: number;
  objective: string;
  enemiesAlive: number;
  kills: number;
  player: { x: number; y: number; z: number; hp: number; shield: number; down: boolean; ammo: number; grenades: number };
  squad: Array<{ name: string; x: number; z: number; down: boolean; hp: number }>;
  bolts: number;
  particles: number;
  pointerLocked: boolean;
  freeLook: boolean;
  cameraYaw: number;
}

const dist = (a: { transform: Transform }, b: { transform: Transform }): number =>
  Math.hypot(a.transform.position.x - b.transform.position.x, a.transform.position.z - b.transform.position.z);
const yawTo = (fromX: number, fromZ: number, toX: number, toZ: number): number => Math.atan2(toX - fromX, toZ - fromZ);

export class KohorteGame {
  state: GameState = 'menu';
  readonly camera: FirstPersonCamera;
  renderQuality!: RenderQuality;
  private renderOrder: RenderOrder | null = null;
  private missionIndex = 0;
  private mission: MissionDef = MISSIONS[0]!;
  private world: MissionWorld | null = null;
  private readonly fx: Effects;
  private readonly sfx = new Sfx();
  private readonly music = new Music(() => this.sfx.audioContext);
  private readonly hud = new Hud();
  private readonly overlay = new Overlay();
  private readonly actions = new ActionMap(BINDINGS);
  private readonly keyboard: KeyboardInput;
  private readonly pad: GamepadInput;
  private readonly touch: TouchControls;
  /** A touch screen is the main input (tablet, phone): no pointer lock, on-screen controls. */
  private touchMode = false;
  private readonly rng: Random;
  private readonly templates: Record<'charger' | 'turret', ModelTemplate> & Record<'trooper' | 'brute' | SquadKey, SoldierTemplate>;
  private readonly controller = new AbortController();
  private boxes: StaticBox[] = [];
  private readonly boxEntities = new Map<StaticBox, Entity>();
  private readonly bounds = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  private readonly shuttle: ModelTemplate;
  private captive: ModelInstance | null = null;
  private doorsOpened = 0;
  private padActive = false;
  private padSprint = false;
  private navCooldown = 0;
  private forceObjective = false;
  private readonly grenadePool: Mesh[] = [];
  private readonly zone: Mesh;
  private readonly holdRing: Mesh;
  private readonly viewModel: ModelTemplate;
  private readonly muzzleFlash: Mesh;
  private readonly muzzleFlashMat: StandardMaterial;

  private player!: Unit;
  private squad: Unit[] = [];
  private enemies: Unit[] = [];
  private bolts: Bolt[] = [];
  private grenades: Grenade[] = [];
  private objectiveIndex = 0;
  private objectiveState: ObjectiveState = { progress: 0, waveTimer: 1.5, waveIndex: 0 };
  private mode: 'follow' | 'hold' = 'follow';
  private marker: { x: number; z: number; yaw: number } | null = null;
  private focus: Unit | null = null;
  private kills = 0;
  private mag = MAG_SIZE;
  private reload = 0;
  private fireCooldown = 0;
  private grenadeCount = 3;
  private firing = false;
  private mouseFiring = false;
  private grenadeRequest = false;
  private playerFacing = 0;
  private downTime = 0;
  private damageFlash = 0;
  private hitMarker = 0;
  private recoil = 0;
  private wasLocked = false;
  private elapsed = 0;
  private outroTimer = -1;

  constructor(
    private readonly runtime: BrowserRuntime,
    private readonly options: GameOptions,
  ) {
    const { scene, canvas, core } = runtime;
    this.rng = new Random(options.seed).fork('gameplay');

    this.camera = new FirstPersonCamera(scene, canvas, { initialYaw: Math.PI / 2, fov: 1.15 });
    this.camera.pitch = -0.05;
    scene.activeCamera = this.camera.camera;

    // Up to 8 lights per material: sun, sky, muzzle, blast plus fires / alarm lamps.
    const moreLights = (material: unknown): void => {
      if (material && typeof material === 'object' && 'maxSimultaneousLights' in material) (material as { maxSimultaneousLights: number }).maxSimultaneousLights = 8;
    };
    for (const material of scene.materials) moreLights(material);
    scene.onNewMaterialAddedObservable.add(moreLights);

    // --- Models -------------------------------------------------------------
    const materials = createModelMaterials(scene);
    this.templates = {
      kessel: new SoldierTemplate(scene, materials, buildSoldierBody(SQUAD.kessel, 'none')),
      funke: new SoldierTemplate(scene, materials, buildSoldierBody(SQUAD.funke, 'antenna')),
      nadel: new SoldierTemplate(scene, materials, buildSoldierBody(SQUAD.nadel, 'sniper')),
      trooper: new SoldierTemplate(scene, materials, buildEnemyBody('trooper')),
      brute: new SoldierTemplate(scene, materials, buildEnemyBody('brute')),
      charger: buildEnemy(scene, materials, 'charger'),
      turret: buildEnemy(scene, materials, 'turret'),
    };
    // Charger and turret are instanced primitives (tint per instance); humanoids are skinned figures.
    for (const kind of ['charger', 'turret'] as const) this.templates[kind].enableTint();
    this.shuttle = buildShuttle(scene, materials);
    this.buildWorld(0);

    // First-person rifle, drawn in a later rendering group so it never clips into walls.
    this.viewModel = buildViewModel(scene, materials);
    this.viewModel.root.parent = this.camera.camera;
    this.viewModel.root.position.set(0.26, -0.24, 0.52);
    this.viewModel.root.scaling.setAll(0.8);
    for (const mesh of this.viewModel.meshes) mesh.renderingGroupId = 1;
    this.muzzleFlash = CreatePlane('muzzle-flash', { size: 0.26 }, scene);
    this.muzzleFlash.parent = this.viewModel.root;
    this.muzzleFlash.position.set(0, 0.015, 0.72);
    this.muzzleFlash.renderingGroupId = 1;
    this.muzzleFlash.isPickable = false;
    this.muzzleFlashMat = new StandardMaterial('muzzle-flash', scene);
    this.muzzleFlashMat.disableLighting = true;
    this.muzzleFlashMat.emissiveColor = Color3.FromHexString('#d8f2ff');
    this.muzzleFlashMat.opacityTexture = null;
    this.muzzleFlashMat.alphaMode = Constants.ALPHA_ADD;
    this.muzzleFlashMat.backFaceCulling = false;
    this.muzzleFlashMat.alpha = 0;
    this.muzzleFlash.material = this.muzzleFlashMat;

    this.fx = new Effects(scene, this.rng.fork('fx'));
    this.muzzleFlashMat.opacityTexture = this.fx.sparks.mesh.material instanceof StandardMaterial ? this.fx.sparks.mesh.material.opacityTexture : null;

    // Grenade meshes (pooled).
    const grenadeMat = new StandardMaterial('grenade', scene);
    grenadeMat.diffuseColor = Color3.FromHexString('#2a2e28');
    grenadeMat.emissiveColor = Color3.FromHexString('#ff5a2a').scale(0.35);
    for (let i = 0; i < 8; i++) {
      const g = CreateSphere(`grenade-${i}`, { diameter: 0.24, segments: 8 }, scene);
      g.material = grenadeMat;
      g.isPickable = false;
      g.setEnabled(false);
      this.grenadePool.push(g);
    }

    // Objective zone: glowing open cylinder + hold marker ring.
    this.zone = CreateCylinder('objective-zone', { diameter: 2, height: 6, tessellation: 40, cap: Mesh.NO_CAP }, scene);
    const zoneMat = new StandardMaterial('objective-zone', scene);
    zoneMat.disableLighting = true;
    zoneMat.emissiveColor = Color3.FromHexString('#ff7a3a');
    zoneMat.opacityTexture = zoneGradient(scene);
    zoneMat.alphaMode = Constants.ALPHA_ADD;
    zoneMat.backFaceCulling = false;
    zoneMat.disableDepthWrite = true;
    this.zone.material = zoneMat;
    this.zone.isPickable = false;
    this.holdRing = CreateTorus('hold-ring', { diameter: 1.2, thickness: 0.08, tessellation: 32 }, scene);
    const ringMat = new StandardMaterial('hold-ring', scene);
    ringMat.disableLighting = true;
    ringMat.emissiveColor = Color3.FromHexString('#7fd0ff');
    this.holdRing.material = ringMat;
    this.holdRing.isPickable = false;
    this.holdRing.setEnabled(false);

    // --- Input ---------------------------------------------------------------
    this.keyboard = new KeyboardInput(this.actions, window, new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'KeyF', 'KeyG', 'KeyR']));
    this.pad = new GamepadInput(this.actions);
    const signal = this.controller.signal;
    this.touch = this.createTouchControls(canvas);
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code === 'KeyM' && !event.repeat) this.toggleMusic();
      },
      { signal },
    );
    // Mouse use hides the controller focus ring again.
    // (Browsers also fire synthetic moves when the page changes under a resting pointer: ignore those.)
    window.addEventListener('mousemove', (e) => (e.movementX || e.movementY) && this.setPadActive(false), { signal });
    const onPointerDown = (event: MouseEvent): void => {
      if (this.state !== 'play') return;
      if (event.target !== canvas && !this.camera.locked) return;
      if (!this.camera.locked) void this.lockPointer();
      if (event.button === 2) this.grenadeRequest = true;
      else if (event.button === 0) this.mouseFiring = true;
    };
    document.addEventListener('mousedown', onPointerDown, { signal });
    window.addEventListener('mouseup', () => (this.mouseFiring = false), { signal });
    window.addEventListener('blur', () => (this.mouseFiring = false), { signal });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    this.camera.onLockChange((locked) => {
      if (locked) {
        this.wasLocked = true;
        this.camera.freeLook = false;
      } else if (this.state === 'play' && this.wasLocked) {
        this.pause();
      }
    });

    // --- Systems -------------------------------------------------------------
    // The bounds object is kept by reference and updated per mission.
    const movement = createCharacterMovementSystem({ gravity: 20, groundHeight: (x, z) => this.ground(x, z), bounds: this.bounds });
    core
      .addFixedSystem(createTransformSnapshotSystem())
      .addFixedSystem({ name: 'kohorte-player', update: ({ dt }) => this.state === 'play' && this.updatePlayer(dt) })
      .addFixedSystem({ name: 'kohorte-squad-ai', update: ({ dt }) => this.state === 'play' && this.updateSquad(dt) })
      .addFixedSystem({ name: 'kohorte-enemy-ai', update: ({ dt }) => this.state === 'play' && this.updateEnemies(dt) })
      .addFixedSystem({ name: 'character-movement', update: (ctx) => this.state === 'play' && movement.update(ctx) })
      .addFixedSystem({ name: 'kohorte-after-move', update: ({ dt }) => this.state === 'play' && this.afterMovement(dt) })
      .addFixedSystem({ name: 'kohorte-projectiles', update: ({ dt }) => this.state === 'play' && this.updateProjectiles(dt) })
      .addFixedSystem({ name: 'kohorte-rules', update: ({ dt }) => this.state === 'play' && this.updateRules(dt) })
      .addFrameSystem(createRenderSyncSystem())
      .addFrameSystem({ name: 'kohorte-present', update: ({ dt, alpha }) => this.present(dt, alpha) });

    this.spawnAll();
  }

  /** Build mission `index`'s world: colliders, lights, render pipeline, shuttle. */
  private buildWorld(index: number): void {
    const { runtime } = this;
    const { scene, core } = runtime;
    this.missionIndex = index;
    this.mission = MISSIONS[index]!;
    if (this.world) {
      for (const entity of this.boxEntities.values()) core.world.destroyEntity(entity);
      this.boxEntities.clear();
      this.world.dispose();
      this.renderQuality.dispose();
    }
    // RenderQuality needs the sun, which the world creates; build the world with a
    // temporary holder and hand casters over once the pipeline exists.
    let quality: RenderQuality | null = null;
    const pendingCasters: Parameters<RenderQuality['addShadowCaster']>[0][] = [];
    const casterProxy = {
      addShadowCaster: (mesh: Parameters<RenderQuality['addShadowCaster']>[0]) => {
        if (quality) quality.addShadowCaster(mesh);
        else pendingCasters.push(mesh);
      },
      // Ground-cover density and texture detail follow the tier the world is built for.
      profile: tunedProfile(runtime.quality.tier, KOHORTE_QUALITY),
      tier: runtime.quality.tier,
    } as unknown as RenderQuality;
    const world = buildMissionWorld(scene, this.mission, casterProxy, this.options.seed);
    this.world = world;
    const q = new RenderQuality(runtime.engine, scene, this.camera.camera, world.environment.sun);
    q.setProfileOverrides(KOHORTE_QUALITY);
    quality = q;
    for (const mesh of pendingCasters) q.addShadowCaster(mesh);
    this.renderQuality = q;
    const pipeline = q.pipeline;
    const dark = this.mission.theme === 'metal';
    pipeline.bloomThreshold = dark ? 0.8 : 0.82;
    pipeline.bloomWeight = dark ? 0.6 : 0.45;
    pipeline.imageProcessing.contrast = 1.15;
    pipeline.imageProcessing.exposure = dark ? 1.15 : 1.0;
    pipeline.imageProcessing.vignetteEnabled = true;
    pipeline.imageProcessing.vignetteWeight = 2.2;
    pipeline.imageProcessing.vignetteColor.set(0.05, 0.02, 0, 0);
    // Sun shafts through the canopy (jungle) and the dusty dusk light (camp); none indoors.
    // No SSAO in the jungle: its depth pass would draw every alpha-tested leaf card again.
    q.enableExtras({ ambientOcclusion: this.mission.theme !== 'jungle', filmic: true });
    if (this.mission.theme !== 'metal') q.enableSunShafts(world.environment.sun.direction, this.mission.theme === 'camp' ? '#ffb070' : '#fff0c8');
    q.excludeFromSunShafts(world.distant);
    runtime.setQualityApplier((tier) => q.apply(tier));

    // Opaque meshes front to back (the engine's RenderOrder): the dense jungle
    // hides most of the terrain and sky, which are shaded last.
    this.renderOrder ??= new RenderOrder(scene);
    for (const { mesh, layer } of world.drawLast) this.renderOrder.setLayer(mesh, layer);
    this.renderOrder.frontToBack = true;

    this.boxes = world.boxes;
    for (const box of this.boxes) {
      const entity = core.world.createEntity();
      core.world.add(entity, StaticBoxC, box);
      this.boxEntities.set(box, entity);
    }
    this.bounds.maxX = this.mission.width;
    this.bounds.maxZ = this.mission.depth;
    // Far plane where the (exponential-squared) fog has hidden everything: beyond
    // 2.6 / density less than 0.2 % of a surface shows, so whole forest tiles are culled.
    this.renderQuality.limitViewDistance(2.6 / Math.max(scene.fogDensity, 1e-4));
    this.doorsOpened = 0;

    const spot = world.shuttleSpot;
    this.shuttle.root.position.set(spot.x, world.groundAt(spot.x, spot.z) + (spot.airborne ? 60 : 0), spot.z);
    this.shuttle.root.rotation.y = spot.yaw;
    this.shuttle.root.setEnabled(this.mission.theme !== 'metal');
    for (const mesh of this.shuttle.meshes) q.addShadowCaster(mesh);

    this.hud.setMission(`MISSION ${index + 1} · ${this.mission.name.toUpperCase()}`);
    this.music.setTheme(this.mission.theme);
  }

  /** Switch to another mission (rebuilds the world) and reset all units. */
  private loadMission(index: number): void {
    this.buildWorld(index);
    this.spawnAll();
  }

  /**
   * Compiles every shader and GPU pipeline the mission will need before it is
   * shown, so turning around or meeting the first enemy later does not stall
   * on a compile. Materials are compiled for all meshes (`whenReadyAsync`);
   * for the GPU pipelines one representative per material and vertex layout is
   * drawn for two frames regardless of the camera – the cheapest of its kind,
   * not all 1500 trees at once (that one huge frame could trip the GPU
   * watchdog on weaker hardware).
   */
  async prewarm(): Promise<void> {
    const scene = this.runtime.scene;
    const cost = (mesh: Mesh): number => mesh.getTotalIndices() * Math.max(1, mesh.thinInstanceCount, mesh.instances.length);
    const representative = new Map<string, Mesh>();
    for (const mesh of scene.meshes) {
      // Instances render through their source mesh, so only real meshes are candidates.
      if (!(mesh instanceof Mesh) || mesh.alwaysSelectAsActiveMesh || !mesh.isEnabled() || !mesh.material) continue;
      const key = [
        mesh.material.uniqueId,
        mesh.getVerticesDataKinds().join(','),
        mesh.hasThinInstances ? 'thin' : '',
        mesh.instances.length ? 'instanced' : '',
        mesh.skeleton ? 'skinned' : '',
      ].join('|');
      const current = representative.get(key);
      if (!current || cost(mesh) < cost(current)) representative.set(key, mesh);
    }
    const forced = [...representative.values()];
    for (const mesh of forced) mesh.alwaysSelectAsActiveMesh = true;
    try {
      await scene.whenReadyAsync();
      for (let frame = 0; frame < 2; frame++) await new Promise<void>((resolve) => scene.onAfterRenderObservable.addOnce(() => resolve()));
    } finally {
      for (const mesh of forced) if (!mesh.isDisposed()) mesh.alwaysSelectAsActiveMesh = false;
    }
  }

  // ---------------------------------------------------------------- lifecycle

  showMenu(): void {
    this.state = 'menu';
    this.hud.show(false);
    this.overlay.show({
      kicker: BRIEFING.kicker,
      title: BRIEFING.title,
      paragraphs: [...BRIEFING.text, `Mission 1 · ${MISSIONS[0]!.name}`],
      keys: KEYS_HELP,
      buttons: [
        { label: 'Einsatz starten', id: 'start-mission', onClick: () => this.begin(0) },
        { label: `Mission 2 · ${MISSIONS[1]!.name}`, ghost: true, id: 'mission-2', onClick: () => this.begin(1) },
        { label: `Mission 3 · ${MISSIONS[2]!.name}`, ghost: true, id: 'mission-3', onClick: () => this.begin(2) },
        { label: this.music.enabled ? 'Musik: an' : 'Musik: aus', ghost: true, id: 'toggle-music', onClick: () => this.toggleMusic() },
      ],
    });
  }

  private toggleMusic(): void {
    this.sfx.unlock();
    this.music.setEnabled(!this.music.enabled);
    const button = document.getElementById('toggle-music');
    if (button) button.textContent = this.music.enabled ? 'Musik: an' : 'Musik: aus';
    if (this.state === 'play') this.say(this.music.enabled ? 'Musik an' : 'Musik aus');
  }

  private setPadActive(on: boolean): void {
    if (this.padActive === on) return;
    this.padActive = on;
    document.body.classList.toggle('pad', on);
  }

  /** Start (or restart) mission `index` from a user gesture. */
  begin(index = this.missionIndex): void {
    this.sfx.unlock();
    if (index !== this.missionIndex || this.doorsOpened > 0) {
      this.loadMission(index);
      void this.prewarm();
    } else if (this.state !== 'menu') this.spawnAll();
    this.music.setTheme(this.mission.theme);
    this.overlay.hide();
    this.hud.show(true);
    document.body.classList.add('play');
    this.touch.reset();
    this.actions.releaseAll();
    this.state = 'play';
    this.runtime.core.clock.reset();
    this.hud.message(this.currentObjective()?.text ?? '');
    void this.lockPointer();
  }

  /**
   * On-screen controls from the engine (`TouchControls`): stick left, action
   * buttons right, drag anywhere else to aim. Shown while playing once a touch
   * screen is the main input (`pointer: coarse`) or the first finger touches.
   */
  private createTouchControls(canvas: HTMLCanvasElement): TouchControls {
    const touch = new TouchControls(this.actions, document.body, { jump: false, radius: 60, runThreshold: 0.95 });
    touch.addActionButton('Feuer', 'TouchFire', { className: 'fire', look: true });
    touch.addActionButton('Laden', 'TouchReload', { className: 'reload' });
    touch.addActionButton('Granate', 'TouchGrenade', { className: 'grenade' });
    touch.addActionButton('Beleben', 'TouchRevive', { className: 'revive' });
    touch.addActionButton('Halten', 'TouchHold', { className: 'hold' });
    touch.addActionButton('Ziel', 'TouchFocus', { className: 'focus' });
    touch.addButton('Pause', () => this.pause());
    const music = touch.addButton('Musik', () => {
      this.toggleMusic();
      music.classList.toggle('off', !this.music.enabled);
    });
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const fullscreenAllowed = document.fullscreenEnabled || (document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled;
    if (fullscreenAllowed) {
      touch.addButton('Vollbild', () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else if (root.requestFullscreen) void root.requestFullscreen().catch(() => undefined);
        else root.webkitRequestFullscreen?.();
      });
    }
    touch.onLook((dx, dy) => {
      if (this.state !== 'play') return;
      const width = Math.max(320, canvas.clientWidth);
      const slow = this.enemyUnderCrosshair() ? 0.6 : 1;
      const turn = (TOUCH_TURN_PER_WIDTH / width) * slow;
      this.camera.look((dx * turn) / this.camera.sensitivity, (dy * turn * 0.8) / this.camera.sensitivity);
    });
    const enable = (): void => {
      if (this.touchMode) return;
      this.touchMode = true;
      document.body.classList.add('touch');
      this.camera.releaseLock();
    };
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) enable();
    window.addEventListener('touchstart', enable, { signal: this.controller.signal, passive: true });
    // Safari: no pinch zoom of the page while playing.
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { signal: this.controller.signal });
    return touch;
  }

  private async lockPointer(): Promise<void> {
    if (this.touchMode) return;
    const granted = await this.camera.requestLock();
    // Without pointer lock (embedded frames, automation) the mouse steers while over the canvas.
    if (!granted) this.camera.freeLook = true;
  }

  pause(): void {
    if (this.state !== 'play') return;
    this.state = 'pause';
    this.mouseFiring = false;
    this.touch.reset();
    this.actions.releaseAll();
    this.camera.releaseLock();
    document.body.classList.remove('play');
    this.overlay.show({
      kicker: 'Pause',
      title: 'Kohorte wartet',
      paragraphs: [`${this.mission.name} · ${this.currentObjective()?.text ?? ''}`],
      buttons: [
        { label: 'Weiter', id: 'resume', onClick: () => this.resume() },
        { label: 'Mission neu starten', ghost: true, onClick: () => this.restart() },
      ],
    });
  }

  private resume(): void {
    this.overlay.hide();
    document.body.classList.add('play');
    this.touch.reset();
    this.actions.releaseAll();
    this.state = 'play';
    this.runtime.core.clock.reset();
    void this.lockPointer();
  }

  private restart(): void {
    this.state = 'over';
    this.begin(this.missionIndex);
  }

  private endScreen(kind: 'over' | 'win'): void {
    this.state = kind;
    this.mouseFiring = false;
    this.touch.reset();
    this.actions.releaseAll();
    this.camera.releaseLock();
    document.body.classList.remove('play');
    this.hud.show(false);
    if (kind === 'over') {
      this.overlay.show({
        kicker: 'Mission gescheitert',
        title: 'Trupp ausgeschaltet',
        paragraphs: ['Niemand ist mehr auf den Beinen. Bleibt in Deckung, haltet den Trupp zusammen und belebt Gefallene mit F.'],
        buttons: [{ label: 'Mission neu starten', id: 'restart', onClick: () => this.restart() }],
      });
    } else if (this.missionIndex + 1 < MISSIONS.length) {
      const next = BRIEFING.between[this.missionIndex + 1];
      this.overlay.show({
        kicker: next?.kicker ?? `Mission ${this.missionIndex + 2}`,
        title: next?.title ?? MISSIONS[this.missionIndex + 1]!.name,
        paragraphs: [...(next?.text ?? []), `${this.mission.name} abgeschlossen · Feinde ausgeschaltet: ${this.kills}`],
        buttons: [
          { label: 'Weiter', id: 'next-mission', onClick: () => this.begin(this.missionIndex + 1) },
          { label: 'Mission wiederholen', ghost: true, id: 'restart', onClick: () => this.restart() },
        ],
      });
    } else {
      this.music.setTheme('ending');
      const ending = BRIEFING.ending;
      this.overlay.show({
        kicker: ending.kicker,
        title: ending.title,
        paragraphs: [...ending.text, `Feinde ausgeschaltet: ${this.kills}`],
        buttons: [
          { label: 'Nochmal von vorn', id: 'restart-campaign', onClick: () => this.begin(0) },
          { label: 'Mission wiederholen', ghost: true, id: 'restart', onClick: () => this.restart() },
        ],
      });
    }
  }

  // ---------------------------------------------------------------- spawning

  private spawnAll(): void {
    for (const u of [this.player, ...this.squad, ...this.enemies]) if (u) this.removeUnit(u);
    for (const g of this.grenades) g.mesh.setEnabled(false);
    this.squad = [];
    this.enemies = [];
    this.bolts = [];
    this.grenades = [];
    this.fx.reset();
    this.objectiveIndex = 0;
    this.objectiveState = { progress: 0, waveTimer: 1.5, waveIndex: 0 };
    this.mode = 'follow';
    this.marker = null;
    this.focus = null;
    this.kills = 0;
    this.mag = MAG_SIZE;
    this.reload = 0;
    this.grenadeCount = 3;
    this.downTime = 0;
    this.outroTimer = -1;
    this.damageFlash = 0;
    this.forceObjective = false;
    this.padSprint = false;

    const { x, z } = this.mission.spawn;
    // Face the first objective that has a position.
    const first = this.mission.objectives.find((o) => 'x' in o);
    const yaw = first && 'x' in first ? yawTo(x, z, first.x, first.z) : Math.PI / 2;
    this.player = this.spawnUnit('f', 'player', x, z, yaw);
    this.camera.yaw = yaw;
    this.camera.pitch = -0.05;
    this.playerFacing = yaw;
    const behind = (back: number, side: number): [number, number] => [x + Math.sin(yaw) * back + Math.cos(yaw) * side, z + Math.cos(yaw) * back - Math.sin(yaw) * side];
    this.squad = [this.spawnUnit('f', 'kessel', ...behind(-2, -2.5), yaw), this.spawnUnit('f', 'funke', ...behind(-2, 2.5), yaw)];
    for (const [kind, ex, ez] of this.mission.enemies) this.enemies.push(this.spawnUnit('e', kind, ex, ez, yawTo(ex, ez, x, z)));
    this.rebuildSquadHud();

    // Rescue missions: the prisoner waits in the cell until freed.
    this.captive?.dispose();
    this.captive = null;
    const rescue = this.mission.objectives.find((o) => o.kind === 'rescue');
    if (rescue && rescue.kind === 'rescue') {
      const captive = this.templates.nadel.spawn('captive-nadel');
      captive.root.position.set(rescue.x, this.ground(rescue.x, rescue.z), rescue.z);
      for (const mesh of captive.meshes) this.renderQuality.addShadowCaster(mesh);
      this.captive = captive;
    }
  }

  private rebuildSquadHud(): void {
    this.hud.buildSquad(this.squad.map((s) => ({ name: s.name, id: s.squad!.id, stripe: s.squad!.stripe })));
  }

  private spawnUnit(team: Team, kind: Unit['kind'], x: number, z: number, yaw: number, aware = false): Unit {
    const world = this.runtime.core.world;
    const entity = world.createEntity();
    const enemy = kind in ENEMIES ? ENEMIES[kind as EnemyKind] : null;
    const squad = kind in SQUAD ? SQUAD[kind as SquadKey] : null;
    const radius = enemy?.radius ?? 0.45;
    const y = this.ground(x, z);
    const transform = world.add(entity, TransformC, createTransform(x, y, z, yaw));
    const prev = world.add(entity, PreviousTransformC, createTransform(x, y, z, yaw));
    const body = world.add(entity, CharacterBodyC, { velocity: vec3(), radius, grounded: true });
    const speed = kind === 'player' ? PLAYER_SPEED.walk : (enemy?.speed ?? 6);
    const motor = world.add(entity, CharacterMotorC, {
      ...DEFAULT_MOTOR,
      walkSpeed: speed,
      runSpeed: kind === 'player' ? PLAYER_SPEED.run : speed,
      acceleration: 60,
      jumpSpeed: 0,
    });
    const intent = world.add(entity, MoveIntentC, emptyIntent());
    const health = world.add(
      entity,
      HealthC,
      kind === 'player' ? createHealth(100, 60) : squad ? createHealth(100, 50) : createHealth(enemy?.hp ?? 50, 0),
    );
    let model: ModelInstance | null = null;
    if (kind !== 'player') {
      model = this.templates[kind].spawn(`${kind}-${entity}`);
      model.root.position.set(x, y, z);
      model.root.rotation.y = yaw;
      for (const mesh of model.meshes) this.renderQuality.addShadowCaster(mesh);
      world.add(entity, RenderNodeC, model.root);
    }
    return {
      entity,
      team,
      kind,
      name: squad?.name ?? (kind === 'player' ? 'Wrack' : kind),
      transform,
      prev,
      body,
      motor,
      intent,
      health,
      model,
      enemy,
      squad,
      face: yaw,
      visualFace: yaw,
      aimHeight: enemy?.aimHeight ?? 1.3,
      hitRadius: enemy?.hitRadius ?? 0.5,
      top: enemy ? enemy.aimHeight + enemy.hitRadius : 1.9,
      cooldown: this.rng.next(),
      retarget: this.rng.range(0, 0.15),
      target: null,
      aware,
      lastX: x,
      lastZ: z,
      strafe: this.rng.chance(0.5) ? 1 : -1,
      strafeTimer: this.rng.range(1, 3),
      stuck: 0,
      steering: false,
      wantSpeed: 0,
      walk: 0,
      grenadeCooldown: 6,
      dead: false,
      lastPos: { x, z },
      flash: 0,
    };
  }

  private removeUnit(u: Unit): void {
    u.dead = true;
    u.model?.dispose();
    this.runtime.core.world.destroyEntity(u.entity);
  }

  // ---------------------------------------------------------------- helpers

  private currentObjective(): ObjectiveDef | undefined {
    return this.mission.objectives[this.objectiveIndex];
  }

  /** Ground height of the current mission (0 on flat maps). */
  private ground(x: number, z: number): number {
    return this.world ? this.world.groundAt(x, z) : 0;
  }

  /**
   * Distance along a ray (unit `dir`) to the ground, at most `max`: marches in
   * 0.5 m steps, then bisects the crossing (the terrain is smooth at that scale).
   */
  private rayGround(origin: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, max: number): number {
    const above = (t: number): boolean => origin.y + dir.y * t > this.ground(origin.x + dir.x * t, origin.z + dir.z * t);
    let prev = 0;
    for (let t = 0.5; t <= max; t += 0.5) {
      if (above(t)) {
        prev = t;
        continue;
      }
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid)) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    return max;
  }

  private los(a: Unit | { x: number; z: number }, b: Unit): boolean {
    const pa = 'transform' in a ? a.transform.position : a;
    return hasLineOfSight(pa, b.transform.position, this.boxes);
  }

  private steer(u: Unit, tx: number, tz: number, speed: number): void {
    const p = u.transform.position;
    let yaw = yawTo(p.x, p.z, tx, tz);
    if (u.stuck > 0) yaw += u.strafe * 1.4;
    u.intent.referenceYaw = yaw;
    u.intent.moveX = 0;
    u.intent.moveZ = 1;
    u.intent.run = false;
    u.motor.walkSpeed = speed;
    u.steering = true;
    u.wantSpeed = speed;
  }

  private strafeAround(u: Unit, aroundYaw: number, speed: number): void {
    u.intent.referenceYaw = aroundYaw + (Math.PI / 2) * u.strafe;
    u.intent.moveX = 0;
    u.intent.moveZ = 1;
    u.motor.walkSpeed = speed;
    u.steering = true;
    u.wantSpeed = speed;
  }

  private stop(u: Unit): void {
    u.intent.moveX = 0;
    u.intent.moveZ = 0;
    u.steering = false;
  }

  private eye(): Vector3 {
    const p = this.player.transform.position;
    return new Vector3(p.x, p.y + this.camera.eyeHeight, p.z);
  }

  private say(text: string): void {
    this.hud.message(text);
  }

  private hit(u: Unit, damage: number): void {
    if (u.dead || u.health.down) return;
    const result = applyDamage(u.health, damage);
    const p = u.transform.position;
    if (u === this.player) {
      this.damageFlash = 0.5;
      this.camera.shake(0.12);
      this.pad.vibrate(0.35, 0.6, 120);
    }
    if (u.team === 'e') {
      u.flash = 0.09;
      u.aware = true;
      u.lastX = this.player.transform.position.x;
      u.lastZ = this.player.transform.position.z;
    }
    if (!result.downed) return;
    if (u.team === 'f') {
      if (u !== this.player) this.say(`${u.name} ist am Boden!`);
      this.sfx.tone(90, 0.4, 'sawtooth', 0.06);
      return;
    }
    this.kills++;
    this.fx.burst(p.x, p.y + u.aimHeight, p.z, '#ffb070', 30, 6, 2, 0.16);
    this.fx.burst(p.x, p.y + u.aimHeight, p.z, '#ff5a2a', 14, 4, 1, 0.22);
    this.fx.smoke(p.x, p.y + u.aimHeight * 0.6, p.z, 6, '#2a2624', 1.2);
    this.sfx.noise(0.25, 0.07, p.x, p.z);
    if (this.focus === u) this.focus = null;
    this.removeUnit(u);
  }

  private shoot(u: Unit, target: Unit, damage: number, spread: number, pellets: number): void {
    const p = u.transform.position;
    const h0 = p.y + u.aimHeight;
    const ox = p.x + Math.sin(u.face) * (u.body.radius + 0.5);
    const oz = p.z + Math.cos(u.face) * (u.body.radius + 0.5);
    const t = target.transform.position;
    const speed = u.team === 'f' ? 48 : 24;
    for (let i = 0; i < pellets; i++) {
      let dx = t.x - ox;
      let dy = t.y + target.aimHeight - h0;
      let dz = t.z - oz;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx = dx / l + this.rng.range(-spread, spread);
      dy = dy / l + this.rng.range(-spread, spread) * 0.6;
      dz = dz / l + this.rng.range(-spread, spread);
      const l2 = Math.hypot(dx, dy, dz) || 1;
      if (this.bolts.length < MAX_BOLTS) {
        this.bolts.push({ x: ox, y: h0, z: oz, vx: (dx / l2) * speed, vy: (dy / l2) * speed, vz: (dz / l2) * speed, team: u.team, damage, life: 2.2 });
      }
    }
    this.fx.muzzle(ox, h0, oz, u.team === 'f' ? '#bfe8ff' : '#ffb070');
    const kind = u.kind === 'player' || u.kind === 'charger' ? 'trooper' : u.kind;
    this.sfx.laser(kind, p.x, p.z);
  }

  private throwGrenade(team: Team, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const mesh = this.grenadePool.find((m) => !m.isEnabled());
    if (!mesh) return;
    mesh.setEnabled(true);
    mesh.position.set(x, y, z);
    this.grenades.push({ x, y, z, vx, vy, vz, t: 1.6, team, mesh });
    this.sfx.tone(600, 0.1, 'triangle', 0.03, x, z);
  }

  private explode(g: Grenade): void {
    const y = g.y + 0.3;
    this.fx.explosion(g.x, y, g.z);
    const pp = this.player.transform.position;
    const dPlayer = Math.hypot(g.x - pp.x, g.z - pp.z);
    this.sfx.noise(0.7, 0.25 * Math.max(0, 1 - dPlayer / 50));
    if (dPlayer < 14) this.camera.shake(0.45 * (1 - dPlayer / 14));
    if (dPlayer < 25) this.pad.vibrate(1 - dPlayer / 25, 0.8 * (1 - dPlayer / 25), 260);
    for (const e of [...this.enemies]) {
      const d = Math.hypot(e.transform.position.x - g.x, e.transform.position.z - g.z);
      if (d < 6 && this.los({ x: g.x, z: g.z }, e)) this.hit(e, 150 * (1 - d / 8));
    }
  }

  // ---------------------------------------------------------------- fixed systems

  private updatePlayer(dt: number): void {
    this.sfx.beginFrame();
    this.elapsed += dt;
    const a = this.actions;
    const p = this.player;
    if (a.wasTriggered('pause')) {
      a.endFrame();
      this.pause();
      return;
    }
    if (!p.health.down) {
      const clamp1 = (v: number): number => Math.max(-1, Math.min(1, v));
      p.intent.moveX = clamp1(a.axis('left', 'right', 'TouchStickX') + this.pad.move.x);
      p.intent.moveZ = clamp1(a.axis('back', 'forward', 'TouchStickY') + this.pad.move.y);
      // L3 latches sprint until the stick is released.
      if (a.wasTriggered('sprint')) this.padSprint = true;
      if (Math.hypot(this.pad.move.x, this.pad.move.y) < 0.3) this.padSprint = false;
      p.intent.run = a.isActive('run') || this.padSprint;
      this.firing = this.mouseFiring || a.isActive('fire');
      p.intent.referenceYaw = this.camera.yaw;
      this.playerFacing += wrapAngle(this.camera.yaw - this.playerFacing) * Math.min(1, dt * 3);
      p.face = this.camera.yaw;

      this.fireCooldown -= dt;
      if (this.reload > 0) {
        this.reload -= dt;
        if (this.reload <= 0) this.mag = MAG_SIZE;
      } else if (this.firing && this.fireCooldown <= 0 && !a.isActive('revive')) {
        if (this.mag > 0) {
          this.playerShot();
          this.mag--;
          this.fireCooldown = 0.11;
        } else {
          this.reload = RELOAD_TIME;
          this.sfx.tone(240, 0.12, 'triangle', 0.03);
        }
      }
      if (a.wasTriggered('reload') && this.mag < MAG_SIZE && this.reload <= 0) {
        this.reload = RELOAD_TIME;
        this.sfx.tone(240, 0.12, 'triangle', 0.03);
      }
      if ((a.wasTriggered('grenade') || this.grenadeRequest) && this.grenadeCount > 0) {
        this.grenadeCount--;
        const d = this.camera.forward();
        const pos = p.transform.position;
        this.throwGrenade('f', pos.x + d.x * 0.5, pos.y + 1.4, pos.z + d.z * 0.5, d.x * 13, d.y * 13 + 5, d.z * 13);
      }
      if (a.isActive('revive')) {
        const t = this.squad.find((s) => s.health.down && dist(s, p) < 2.2);
        if (t && progressRevive(t.health, dt, REVIVE_TIME_PLAYER, REVIVE_HP)) this.revived(t);
      }
      if (a.wasTriggered('hold')) this.toggleHold();
      if (a.wasTriggered('focus')) this.pickFocus();
    } else {
      this.stop(p);
      if (!this.squad.some((s) => !s.health.down)) {
        this.downTime += dt;
        if (this.downTime > 1.5) {
          a.endFrame();
          this.endScreen('over');
          return;
        }
      }
    }
    this.grenadeRequest = false;
    a.endFrame();
  }

  private revived(u: Unit): void {
    this.downTime = 0;
    this.say(u === this.player ? 'Wieder auf den Beinen.' : `${u.name} ist wieder auf den Beinen.`);
    this.sfx.tone(660, 0.25, 'triangle', 0.04);
  }

  private playerShot(): void {
    const origin = this.eye();
    const f = this.camera.forward();
    const dir = new Vector3(f.x + this.rng.range(-0.012, 0.012), f.y + this.rng.range(-0.012, 0.012), f.z + this.rng.range(-0.012, 0.012)).normalize();
    let best = 120;
    let hitEnemy: Unit | null = null;
    for (const box of this.boxes) {
      const t = rayBox(origin, dir, box);
      if (t !== null && t < best) best = t;
    }
    best = Math.min(best, this.rayGround(origin, dir, best));
    for (const e of this.enemies) {
      const p = e.transform.position;
      const t = raySphere(origin, dir, { x: p.x, y: p.y + e.aimHeight, z: p.z }, e.hitRadius);
      if (t !== null && t < best) {
        best = t;
        hitEnemy = e;
      }
    }
    const hx = origin.x + dir.x * best;
    const hy = origin.y + dir.y * best;
    const hz = origin.z + dir.z * best;
    if (hitEnemy) {
      this.hit(hitEnemy, 13);
      this.hitMarker = 0.12;
      this.fx.burst(hx, hy, hz, '#ffcf5a', 8, 3, 0, 0.1);
    } else {
      this.fx.burst(hx, hy, hz, '#d0ecff', 6, 2.5, 1, 0.08);
      this.fx.smoke(hx, hy, hz, 1, '#7a7672', 0.4);
    }
    const muzzle = Vector3.TransformCoordinates(new Vector3(0.26, -0.21, 1.2), this.camera.camera.getWorldMatrix());
    this.fx.tracer(muzzle.x, muzzle.y, muzzle.z, hx, hy, hz);
    this.fx.muzzleLight.position.copyFrom(muzzle);
    this.fx.muzzleLight.intensity = 30;
    this.muzzleFlashMat.alpha = 1;
    this.muzzleFlash.rotation.z = this.rng.range(0, 3);
    this.muzzleFlash.scaling.setAll(this.rng.range(0.8, 1.3));
    this.recoil = 0.06;
    this.camera.kick(0.004, this.rng.range(-0.002, 0.002));
    this.sfx.laser('player');
    this.pad.vibrate(0.05, 0.25, 45);
  }

  private toggleHold(): void {
    if (this.mode === 'follow') {
      const origin = this.eye();
      const f = this.camera.forward();
      const dir = new Vector3(f.x, f.y, f.z);
      let d = f.y < -0.02 ? this.rayGround(origin, dir, 30) : 14;
      for (const box of this.wallsAndTrees()) {
        const t = rayBox(origin, dir, box);
        if (t !== null && t < d) d = t - 1;
      }
      const h = Math.hypot(f.x, f.z) || 1;
      const horizontal = d * Math.cos(Math.asin(Math.max(-1, Math.min(1, f.y))));
      const clampX = (v: number): number => Math.max(0.5, Math.min(this.mission.width - 0.5, v));
      const clampZ = (v: number): number => Math.max(0.5, Math.min(this.mission.depth - 0.5, v));
      this.marker = { x: clampX(origin.x + (f.x / h) * horizontal), z: clampZ(origin.z + (f.z / h) * horizontal), yaw: this.camera.yaw };
      this.mode = 'hold';
      this.say('»Haltet diese Position!«');
    } else {
      this.mode = 'follow';
      this.marker = null;
      this.say('»Formation, mir nach!«');
    }
    this.sfx.tone(500, 0.08, 'triangle', 0.03);
  }

  private wallsAndTrees(): readonly StaticBox[] {
    return this.boxes;
  }

  private pickFocus(): void {
    const origin = this.eye();
    const f = this.camera.forward();
    let best: Unit | null = null;
    let bestAngle = 0.12;
    for (const e of this.enemies) {
      const p = e.transform.position;
      const dx = p.x - origin.x, dy = p.y + e.aimHeight - origin.y, dz = p.z - origin.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const angle = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dy * f.y + dz * f.z) / d)));
      if (angle < bestAngle + 0.6 / d && this.los(this.player, e)) {
        bestAngle = angle;
        best = e;
      }
    }
    this.focus = best;
    this.say(best ? '»Feuer auf mein Ziel!«' : 'Feuer frei.');
    this.sfx.tone(500, 0.08, 'triangle', 0.03);
  }

  private updateSquad(dt: number): void {
    const p = this.player;
    const friends = [p, ...this.squad];
    const downed = friends.filter((u) => u.health.down);
    const helpers = new Map<Unit, Unit>();
    for (const d of downed) {
      let best: Unit | null = null;
      let bd = Infinity;
      for (const s of this.squad) {
        if (s.health.down || helpers.has(s)) continue;
        const q = dist(s, d);
        if (q < bd) {
          bd = q;
          best = s;
        }
      }
      if (best) helpers.set(best, d);
    }
    const pp = p.transform.position;
    this.squad.forEach((s, i) => {
      if (s.health.down) {
        this.stop(s);
        return;
      }
      const def = s.squad!;
      const sp = s.transform.position;
      s.cooldown -= dt;
      s.retarget -= dt;
      const job = helpers.get(s);
      let moving = false;
      if (job) {
        const jp = job.transform.position;
        s.face = yawTo(sp.x, sp.z, jp.x, jp.z);
        if (dist(s, job) > 1.3) {
          this.steer(s, jp.x, jp.z, 7);
          moving = true;
        } else {
          this.stop(s);
          if (progressRevive(job.health, dt, REVIVE_TIME_SQUAD, REVIVE_HP)) this.revived(job);
        }
      } else {
        let tx: number;
        let tz: number;
        const n = this.squad.length;
        if (this.mode === 'hold' && this.marker) {
          const side = (i - (n - 1) / 2) * 1.8;
          const ry = this.marker.yaw + Math.PI / 2;
          tx = this.marker.x + Math.sin(ry) * side;
          tz = this.marker.z + Math.cos(ry) * side;
        } else {
          const fa = this.playerFacing;
          const [back, side] = def.offset;
          tx = pp.x + Math.sin(fa) * back + Math.cos(fa) * side;
          tz = pp.z + Math.cos(fa) * back - Math.sin(fa) * side;
        }
        for (const o of friends) {
          if (o === s) continue;
          const op = o.transform.position;
          if (Math.hypot(op.x - sp.x, op.z - sp.z) < 1.4) {
            tx += (sp.x - op.x) * 1.5;
            tz += (sp.z - op.z) * 1.5;
          }
        }
        const dd = Math.hypot(tx - sp.x, tz - sp.z);
        if (dd > 1) {
          this.steer(s, tx, tz, Math.min(9, 3 + dd * 1.2));
          moving = true;
        } else {
          this.stop(s);
        }
      }
      // Target search is throttled (every 0.15 s instead of every step).
      if (s.retarget <= 0 || (s.target && s.target.dead)) {
        s.retarget = 0.15;
        s.target = null;
        if (this.focus && !this.focus.dead && dist(s, this.focus) < def.range + 8 && this.los(s, this.focus)) s.target = this.focus;
        else {
          let bd = def.range;
          for (const e of this.enemies) {
            const q = dist(s, e);
            if (q < bd && this.los(s, e)) {
              bd = q;
              s.target = e;
            }
          }
        }
      }
      const target = s.target && !s.target.dead ? s.target : null;
      if (target && !job) {
        const tp = target.transform.position;
        s.face = yawTo(sp.x, sp.z, tp.x, tp.z);
        if (s.cooldown <= 0) {
          this.shoot(s, target, def.damage, def.spread, 1);
          s.cooldown = def.cooldown * this.rng.range(0.8, 1.3);
        }
        if (s.kind === 'kessel') {
          s.grenadeCooldown -= dt;
          if (s.grenadeCooldown <= 0) {
            const near = this.enemies.filter((e) => dist(e, target) < 5).length;
            if (near >= 2 || target.kind === 'brute' || target.kind === 'turret') {
              this.throwGrenade('f', sp.x, sp.y + 1.5, sp.z, tp.x - sp.x, 7.5, tp.z - sp.z);
              s.grenadeCooldown = 11;
              this.say('Kessel: »Granate raus!«');
            }
          }
        }
      } else if (!job && !moving) {
        s.face += wrapAngle(this.camera.yaw - s.face) * dt * 2;
      }
    });
  }

  private updateEnemies(dt: number): void {
    const friends = [this.player, ...this.squad].filter((u) => !u.health.down);
    const pp = this.player.transform.position;
    for (const e of this.enemies) {
      const d = e.enemy!;
      const ep = e.transform.position;
      e.cooldown -= dt;
      e.strafeTimer -= dt;
      e.retarget -= dt;
      if (e.strafeTimer < 0) {
        e.strafe *= -1;
        e.strafeTimer = this.rng.range(1, 3);
      }
      if (e.retarget <= 0 || (e.target && e.target.health.down)) {
        e.retarget = 0.15 + this.rng.range(0, 0.05);
        e.target = null;
        let bd = e.aware ? 45 : 28;
        for (const f of friends) {
          const q = dist(e, f);
          if (q < bd && this.los(e, f)) {
            bd = q;
            e.target = f;
          }
        }
      }
      const target = e.target && !e.target.health.down ? e.target : null;
      if (target) {
        const tp = target.transform.position;
        const bd = dist(e, target);
        if (!e.aware) {
          for (const o of this.enemies) {
            if (dist(o, e) < 15) {
              o.aware = true;
              o.lastX = tp.x;
              o.lastZ = tp.z;
            }
          }
        }
        e.aware = true;
        e.lastX = tp.x;
        e.lastZ = tp.z;
        const a = yawTo(ep.x, ep.z, tp.x, tp.z);
        e.face = a;
        if (d.melee) {
          this.steer(e, tp.x, tp.z, d.speed);
          if (bd < e.body.radius + target.body.radius + 0.5 && e.cooldown <= 0) {
            this.hit(target, d.damage);
            e.cooldown = d.cooldown;
            this.sfx.tone(110, 0.12, 'sawtooth', 0.05, ep.x, ep.z);
          }
        } else {
          if (d.speed > 0) {
            if (bd > d.range * 0.75) this.steer(e, tp.x, tp.z, d.speed);
            else this.strafeAround(e, a, d.speed * 0.6);
          }
          if (e.cooldown <= 0 && bd < d.range) {
            this.shoot(e, target, d.damage, d.spread, d.pellets);
            e.cooldown = d.cooldown * this.rng.range(0.8, 1.3);
          }
        }
      } else if (e.aware && d.speed > 0) {
        if (Math.hypot(e.lastX - ep.x, e.lastZ - ep.z) > 1.5) {
          this.steer(e, e.lastX, e.lastZ, d.speed * 0.8);
          e.face = yawTo(ep.x, ep.z, e.lastX, e.lastZ);
        } else {
          e.lastX = pp.x;
          e.lastZ = pp.z;
          this.stop(e);
        }
      } else {
        this.stop(e);
      }
    }
  }

  private afterMovement(dt: number): void {
    // Units push each other apart; then walls win again.
    const all = [this.player, ...this.squad, ...this.enemies];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        const pa = a.transform.position;
        const pb = b.transform.position;
        const dx = pa.x - pb.x;
        const dz = pa.z - pb.z;
        const min = a.body.radius + b.body.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.01;
        const k = (min - d) / 2 / d;
        const movableA = a.motor.walkSpeed > 0 && a !== this.player;
        const movableB = b.motor.walkSpeed > 0 && b !== this.player;
        if (movableA) {
          pa.x += dx * k * (movableB ? 1 : 2);
          pa.z += dz * k * (movableB ? 1 : 2);
        }
        if (movableB) {
          pb.x -= dx * k * (movableA ? 1 : 2);
          pb.z -= dz * k * (movableA ? 1 : 2);
        }
      }
    }
    for (const u of all) {
      const p = u.transform.position;
      for (const box of this.boxes) resolveCircleBox(p, u.body.radius, box);
      const moved = Math.hypot(p.x - u.lastPos.x, p.z - u.lastPos.z);
      u.walk += moved;
      if (u.steering && moved < u.wantSpeed * dt * 0.3) u.stuck = 0.5;
      u.stuck -= dt;
      u.lastPos.x = p.x;
      u.lastPos.z = p.z;
    }
  }

  private updateProjectiles(dt: number): void {
    const friends = [this.player, ...this.squad].filter((u) => !u.health.down);
    for (const b of this.bolts) {
      for (let k = 0; k < 3 && b.life > 0; k++) {
        b.x += (b.vx * dt) / 3;
        b.y += (b.vy * dt) / 3;
        b.z += (b.vz * dt) / 3;
        const point = { x: b.x, y: b.y, z: b.z };
        const floor = this.ground(b.x, b.z);
        let blocked = b.y < floor || b.x < -2 || b.z < -2 || b.x > this.mission.width + 2 || b.z > this.mission.depth + 2;
        if (!blocked) for (const box of this.boxes) if (pointInBox(point, box)) { blocked = true; break; }
        if (blocked) {
          b.life = 0;
          this.fx.burst(b.x, Math.max(floor + 0.05, b.y), b.z, b.team === 'f' ? '#bfe8ff' : '#ffb070', 5, 2.5, 1, 0.08);
          break;
        }
        const targets = b.team === 'f' ? this.enemies : friends;
        for (const u of targets) {
          if (u.health.down || u.dead) continue;
          const up = u.transform.position;
          const r = u.body.radius;
          if (b.y < up.y + u.top && b.y > up.y - 0.2 && (b.x - up.x) ** 2 + (b.z - up.z) ** 2 < r * r * 1.3) {
            this.hit(u, b.damage);
            b.life = 0;
            this.fx.burst(b.x, b.y, b.z, u.team === 'e' ? '#ffcf5a' : '#9fd8ff', 6, 3, 0, 0.1);
            break;
          }
        }
      }
      b.life -= dt;
    }
    this.bolts = this.bolts.filter((b) => b.life > 0);

    for (const g of this.grenades) {
      g.t -= dt;
      g.vy -= 18 * dt;
      let nx = g.x + g.vx * dt;
      let ny = g.y + g.vy * dt;
      let nz = g.z + g.vz * dt;
      const inside = this.boxes.some((box) => pointInBox({ x: nx, y: ny, z: nz }, box));
      if (inside) {
        g.vx *= -0.35;
        g.vz *= -0.35;
        nx = g.x;
        nz = g.z;
      }
      const floor = this.ground(nx, nz) + 0.12;
      if (ny < floor) {
        ny = floor;
        g.vy *= -0.35;
        g.vx *= 0.6;
        g.vz *= 0.6;
      }
      g.x = nx;
      g.y = ny;
      g.z = nz;
      g.mesh.position.set(g.x, g.y, g.z);
      if (g.t <= 0) {
        g.mesh.setEnabled(false);
        this.explode(g);
      }
    }
    this.grenades = this.grenades.filter((g) => g.t > 0);
  }

  private updateRules(dt: number): void {
    for (const u of [this.player, ...this.squad]) regenerate(u.health, dt);
    this.enemies = this.enemies.filter((e) => !e.dead);
    if (this.outroTimer >= 0) {
      this.outroTimer -= dt;
      if (this.outroTimer < 0) this.endScreen('win');
      return;
    }
    const o = this.currentObjective();
    if (!o) return;
    const pp = this.player.transform.position;
    const st = this.objectiveState;
    let done = false;
    if (o.kind === 'reach' || o.kind === 'rescue') done = !this.player.health.down && Math.hypot(pp.x - o.x, pp.z - o.z) < o.r;
    else if (o.kind === 'clear') done = this.enemies.length === 0;
    else {
      if (!this.player.health.down && Math.hypot(pp.x - o.x, pp.z - o.z) < o.r) st.progress += dt;
      st.waveTimer -= dt;
      if (st.waveTimer <= 0 && o.waves.length > 0) {
        st.waveTimer = o.every;
        for (let k = 0; k < 2; k++) {
          const w = o.waves[st.waveIndex++ % o.waves.length]!;
          this.enemies.push(this.spawnUnit('e', w[0], w[1] + this.rng.range(-1.5, 1.5), w[2] + this.rng.range(-1.5, 1.5), 0, true));
        }
      }
      done = st.progress >= o.seconds;
    }
    if (this.forceObjective) {
      done = true;
      this.forceObjective = false;
    }
    if (!done) return;
    if (o.kind === 'hold' && o.open) this.openDoor(o.open);
    if (o.kind === 'rescue') this.freeCaptive();
    this.objectiveIndex++;
    this.objectiveState = { progress: 0, waveTimer: 1.5, waveIndex: 0 };
    this.sfx.tone(880, 0.2, 'triangle', 0.04);
    const next = this.currentObjective();
    if (next) this.say(`${o.done}  ›  ${next.text}`);
    else {
      this.say(o.done);
      this.outroTimer = 1.4;
    }
  }

  private openDoor(id: string): void {
    if (!this.world) return;
    const removed = this.world.openDoor(id);
    for (const box of removed) {
      const entity = this.boxEntities.get(box);
      if (entity !== undefined) this.runtime.core.world.destroyEntity(entity);
      this.boxEntities.delete(box);
      const cx = (box.min.x + box.max.x) / 2;
      const cz = (box.min.z + box.max.z) / 2;
      const len = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      const alongX = box.max.x - box.min.x > box.max.z - box.min.z;
      for (let k = -1; k <= 1; k++) {
        const x = cx + (alongX ? (k * len) / 3 : 0);
        const z = cz + (alongX ? 0 : (k * len) / 3);
        this.fx.burst(x, 1.5, z, '#ffd080', 20, 6, 2, 0.14);
        this.fx.smoke(x, 1, z, 6, '#4a4642', 1.6);
      }
    }
    if (removed.length > 0) {
      this.doorsOpened++;
      const pp = this.player.transform.position;
      this.sfx.noise(0.6, 0.12);
      this.sfx.tone(70, 0.8, 'sawtooth', 0.06);
      const d = Math.hypot((removed[0]!.min.x + removed[0]!.max.x) / 2 - pp.x, (removed[0]!.min.z + removed[0]!.max.z) / 2 - pp.z);
      if (d < 25) this.camera.shake(0.2);
    }
  }

  private freeCaptive(): void {
    const at = this.captive?.root.position;
    const x = at?.x ?? this.player.transform.position.x;
    const z = at?.z ?? this.player.transform.position.z;
    this.captive?.dispose();
    this.captive = null;
    if (this.squad.some((s) => s.kind === 'nadel')) return;
    const nadel = this.spawnUnit('f', 'nadel', x, z, this.camera.yaw);
    nadel.health.hp = 60;
    this.squad.push(nadel);
    this.rebuildSquadHud();
    this.sfx.tone(520, 0.3, 'triangle', 0.05);
  }

  // ---------------------------------------------------------------- per frame

  private present(dt: number, alpha: number): void {
    const playing = this.state === 'play';
    const fdt = playing ? dt : 0;
    const a = this.actions;
    this.pollGamepad(dt);
    // Rate-based look input uses a capped step, so a hitch never spins the view around.
    const lookDt = Math.min(dt, 0.05);
    if (playing && !this.player.health.down) {
      const turn = a.axis('lookLeft', 'lookRight');
      const tilt = a.axis('lookDown', 'lookUp');
      if (turn || tilt) this.camera.look((turn * 2.2 * lookDt) / this.camera.sensitivity, (-tilt * 1.5 * lookDt) / this.camera.sensitivity);
      const look = this.pad.look;
      if (look.x || look.y) {
        // Slightly slower turning while the crosshair is on an enemy (gentle aim assist).
        const slow = this.enemyUnderCrosshair() ? 0.5 : 1;
        this.camera.look((lookCurve(look.x) * 3.2 * slow * lookDt) / this.camera.sensitivity, (-lookCurve(look.y) * 2.2 * slow * lookDt) / this.camera.sensitivity);
      }
    }

    // Camera at the interpolated player position.
    const p = this.player.transform.position;
    const q = this.player.prev.position;
    const px = q.x + (p.x - q.x) * alpha;
    const pz = q.z + (p.z - q.z) * alpha;
    const py = q.y + (p.y - q.y) * alpha;
    const down = this.player.health.down;
    this.camera.eyeHeight += ((down ? 0.45 : 1.62) - this.camera.eyeHeight) * Math.min(1, dt * 8);
    this.camera.roll += ((down ? 0.35 : 0) - this.camera.roll) * Math.min(1, dt * 6);
    const v = this.player.body.velocity;
    this.camera.update({ x: px, y: py, z: pz }, fdt, playing ? Math.hypot(v.x, v.z) : 0);
    this.sfx.listenerX = px;
    this.sfx.listenerZ = pz;

    // View model sway, recoil and reload dip.
    this.recoil = Math.max(0, this.recoil - fdt * 0.5);
    const bob = this.camera.bob;
    const vm = this.viewModel.root;
    vm.position.set(0.24 + Math.cos(bob * 0.5) * 0.008, -0.22 + Math.abs(Math.sin(bob * 0.5)) * 0.01 - (down ? 0.3 : 0) - (this.reload > 0 ? 0.08 : 0), 0.56 - this.recoil);
    vm.rotation.x = this.reload > 0 ? -0.5 : -this.recoil * 2;
    this.muzzleFlashMat.alpha = Math.max(0, this.muzzleFlashMat.alpha - fdt * 20);

    // Units: facing, leg swing, downed pose.
    for (const u of [...this.squad, ...this.enemies]) {
      const m = u.model;
      if (!m) continue;
      if (m.tint && (u.flash > 0 || m.tint.r !== 1)) {
        u.flash = Math.max(0, u.flash - dt);
        const k = u.flash / 0.09;
        m.tint.set(1 + k * 3.5, 1 + k * 2, 1 + k * 1.2, 1);
      }
      u.visualFace = lerpAngle(u.visualFace, u.face, Math.min(1, dt * 10));
      m.root.rotation.y = u.visualFace;
      if (m.update) {
        const v = u.body.velocity;
        m.update(u.health.down ? 0 : Math.hypot(v.x, v.z), dt);
      }
      const swing = Math.sin(u.walk * 2.2) * 0.6;
      for (const [key, node] of m.pivots) {
        if (key === 'head') continue;
        const phase = key === 'legL' || key === 'legFL' || key === 'legBR' ? 1 : -1;
        node.rotation.x = swing * phase;
      }
      if (u.health.down) {
        m.root.rotation.z = (Math.PI / 2) * 0.95;
        m.root.position.y = u.transform.position.y + 0.25;
      } else m.root.rotation.z = 0;
    }

    // Objective zone and hold marker.
    const t = performance.now() / 1000;
    const o = this.currentObjective();
    if (o && 'x' in o) {
      this.zone.setEnabled(true);
      this.zone.position.set(o.x, this.ground(o.x, o.z) + 3, o.z);
      this.zone.scaling.set(o.r, 1, o.r);
      this.zone.visibility = 0.75 + Math.sin(t * 3) * 0.25;
    } else this.zone.setEnabled(false);
    if (this.mode === 'hold' && this.marker) {
      this.holdRing.setEnabled(true);
      this.holdRing.position.set(this.marker.x, this.ground(this.marker.x, this.marker.z) + 0.06, this.marker.z);
      this.holdRing.scaling.setAll(1 + Math.sin(t * 5) * 0.08);
    } else this.holdRing.setEnabled(false);
    const world = this.world!;
    world.update({ t, holdActive: playing && o?.kind === 'hold' });
    if (this.captive) {
      this.captive.update?.(0, dt);
      const cp = this.captive.root;
      cp.rotation.y = lerpAngle(cp.rotation.y, yawTo(cp.position.x, cp.position.z, px, pz), Math.min(1, dt * 2));
    }
    // Camp: the extraction shuttle descends during the final hold.
    const spot = world.shuttleSpot;
    if (spot.airborne) {
      const last = this.mission.objectives.length - 1;
      const lastObjective = this.mission.objectives[last];
      const base = world.groundAt(spot.x, spot.z);
      let y = base + 60;
      if (this.objectiveIndex > last) y = base;
      else if (this.objectiveIndex === last && lastObjective?.kind === 'hold') y = base + (1 - this.objectiveState.progress / lastObjective.seconds) * 55;
      const root = this.shuttle.root;
      root.position.y += (y - root.position.y) * Math.min(1, dt * 2);
      root.setEnabled(root.position.y < base + 58);
    }

    if (playing) this.fx.ambience(world.ambient, px, py, pz);
    for (const fire of world.fires) if (Math.hypot(fire.x - px, fire.z - pz) < 70) this.fx.flame(fire.x, fire.z, dt);
    this.fx.update(fdt, this.camera.camera, this.bolts);
    this.music.update(dt, playing ? this.combatLevel(px, pz) : 0);
    this.updateHud(dt, px, pz);
    if (this.camera.locked) this.wasLocked = true;
  }

  /** Gamepad: overlay navigation outside of play; analog input is read by the play code. */
  private pollGamepad(dt: number): void {
    const pad = this.pad;
    pad.poll();
    if (pad.usedThisFrame) this.setPadActive(true);
    if (this.state === 'play' || !this.overlay.visible) return;
    this.navCooldown -= dt;
    const stick = pad.move.y;
    if (pad.justPressed('Down') || pad.justPressed('Right') || (stick < -0.6 && this.navCooldown <= 0)) {
      this.overlay.moveFocus(1);
      this.navCooldown = 0.25;
    } else if (pad.justPressed('Up') || pad.justPressed('Left') || (stick > 0.6 && this.navCooldown <= 0)) {
      this.overlay.moveFocus(-1);
      this.navCooldown = 0.25;
    }
    if (Math.abs(stick) < 0.3) this.navCooldown = 0;
    if (this.state === 'pause' && (pad.justPressed('Start') || pad.justPressed('B'))) this.resume();
    else if (pad.justPressed('A') || pad.justPressed('Start')) this.overlay.activate();
  }

  private enemyUnderCrosshair(): boolean {
    const origin = this.eye();
    const f = this.camera.forward();
    const dir = new Vector3(f.x, f.y, f.z);
    for (const e of this.enemies) {
      const p = e.transform.position;
      if (Math.hypot(p.x - origin.x, p.z - origin.z) > 60) continue;
      if (raySphere(origin, dir, { x: p.x, y: p.y + e.aimHeight, z: p.z }, e.hitRadius * 1.6) !== null) return true;
    }
    return false;
  }

  /** Target music intensity from what is going on around the player. */
  private combatLevel(px: number, pz: number): number {
    let awareNear = 0;
    for (const e of this.enemies) if (e.aware && Math.hypot(e.transform.position.x - px, e.transform.position.z - pz) < 40) awareNear++;
    return combatTarget({ awareNear, holdActive: this.currentObjective()?.kind === 'hold', recentDamage: this.damageFlash > 0 });
  }

  private updateHud(dt: number, px: number, pz: number): void {
    if (this.state !== 'play') return;
    const o = this.currentObjective();
    const p = this.player;
    this.hud.objective(
      o ? o.text + (o.kind === 'clear' ? ` (${this.enemies.length} übrig)` : '') : 'Abschluss',
      o && o.kind === 'hold' ? this.objectiveState.progress / o.seconds : null,
    );
    this.hud.order(this.focus ? 'Feuer auf Ziel' : this.mode === 'hold' ? 'Position halten' : 'Mir nach', this.mode === 'hold');
    this.hud.player(p.health.shield / p.health.maxShield, p.health.hp / p.health.maxHp, this.reload > 0 ? 'Lädt…' : `${this.mag} / ${MAG_SIZE}`, this.grenadeCount);
    this.squad.forEach((s, i) => {
      const h = s.health;
      this.hud.squadMember(i, s.name + (h.down ? ' · am Boden' : ''), h.down, h.shield / h.maxShield, h.down ? h.revive / REVIVE_TIME_SQUAD : h.hp / h.maxHp);
    });

    // Compass to the objective or the nearest enemy.
    let target: { x: number; z: number } | null = null;
    if (o && 'x' in o) target = o;
    else if (o && o.kind === 'clear') {
      let bd = Infinity;
      for (const e of this.enemies) {
        const d = Math.hypot(e.transform.position.x - px, e.transform.position.z - pz);
        if (d < bd) {
          bd = d;
          target = e.transform.position;
        }
      }
    }
    if (target) this.hud.compass(wrapAngle(yawTo(px, pz, target.x, target.z) - this.camera.yaw), Math.hypot(target.x - px, target.z - pz));
    else this.hud.compass(null, 0);

    // World-space markers projected to the screen.
    const list: Array<{ x: number; y: number; z: number; color: string; label: string }> = [];
    if (o && 'x' in o) list.push({ x: o.x, y: this.ground(o.x, o.z) + 2.6, z: o.z, color: '#ff5a2a', label: o.kind === 'hold' ? 'Halten' : o.kind === 'rescue' ? 'Nadel' : 'Ziel' });
    for (const s of this.squad) {
      if (s.health.down) {
        list.push({ x: s.transform.position.x, y: s.transform.position.y + 1, z: s.transform.position.z, color: '#5ab8ff', label: `F · ${s.name} ${Math.round((s.health.revive / REVIVE_TIME_SQUAD) * 100)}%` });
      }
    }
    if (this.focus && !this.focus.dead) {
      const fp = this.focus.transform.position;
      list.push({ x: fp.x, y: fp.y + this.focus.top + 0.6, z: fp.z, color: '#ff8a5a', label: 'Ziel' });
    }
    const canvas = this.runtime.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const viewport = new Viewport(0, 0, w, h);
    const transform = this.runtime.scene.getTransformMatrix();
    const forward = this.camera.forward();
    const eye = this.camera.camera.position;
    const markers: MarkerSpec[] = [];
    for (const m of list) {
      const dx = m.x - eye.x, dy = m.y - eye.y, dz = m.z - eye.z;
      if (dx * forward.x + dy * forward.y + dz * forward.z <= 0.5) continue;
      const s = Vector3.Project(new Vector3(m.x, m.y, m.z), Matrix.IdentityReadOnly, transform, viewport);
      if (s.x < -20 || s.y < -20 || s.x > w + 20 || s.y > h + 20) continue;
      markers.push({ x: s.x, y: s.y, color: m.color, label: m.label });
    }
    this.hud.markers(markers);

    this.damageFlash -= dt;
    this.hitMarker -= dt;
    this.hud.tick(dt, p.health.down ? 0.6 : Math.max(0, Math.min(0.45, this.damageFlash * 1.2)), this.hitMarker > 0, !this.camera.locked && !this.camera.freeLook && !this.padActive && !this.touchMode);
  }

  // ---------------------------------------------------------------- debug / tests

  snapshot(): GameSnapshot {
    const p = this.player;
    const o = this.currentObjective();
    return {
      state: this.state,
      missionIndex: this.missionIndex,
      missionId: this.mission.id,
      doorsOpen: this.doorsOpened,
      colliders: this.boxes.length,
      captive: this.captive !== null,
      music: { theme: this.music.currentTheme, level: this.music.level, enabled: this.music.enabled },
      gamepad: { connected: this.pad.connected, active: this.padActive },
      touch: { mode: this.touchMode },
      effects: this.renderQuality.effects,
      terrain: this.terrainStats(),
      objectiveIndex: this.objectiveIndex,
      objective: o?.text ?? '',
      enemiesAlive: this.enemies.filter((e) => !e.dead).length,
      kills: this.kills,
      player: {
        x: p.transform.position.x,
        y: p.transform.position.y,
        z: p.transform.position.z,
        hp: p.health.hp,
        shield: p.health.shield,
        down: p.health.down,
        ammo: this.mag,
        grenades: this.grenadeCount,
      },
      squad: this.squad.map((s) => ({ name: s.name, x: s.transform.position.x, z: s.transform.position.z, down: s.health.down, hp: s.health.hp })),
      bolts: this.bolts.length,
      particles: this.fx.particleCount,
      pointerLocked: this.camera.locked,
      freeLook: this.camera.freeLook,
      cameraYaw: this.camera.yaw,
    };
  }

  private terrainStats(): GameSnapshot['terrain'] {
    const world = this.world!;
    let minHeight = 0;
    let maxHeight = 0;
    if (world.valley) {
      minHeight = Infinity;
      maxHeight = -Infinity;
      for (const h of world.valley.field.heights) {
        if (h < minHeight) minHeight = h;
        if (h > maxHeight) maxHeight = h;
      }
    }
    return { ...world.stats, minHeight, maxHeight, sky: world.environment.environmentLighting };
  }

  /** Test hooks, only exposed with ?debug=1. */
  debugApi(): {
    killAll(): void;
    teleport(x: number, z: number): void;
    look(yaw: number, pitch: number): void;
    damagePlayer(amount: number): void;
    fire(on: boolean): void;
    skipObjective(): void;
    startMission(index: number): void;
  } | null {
    if (!this.options.debug) return null;
    return {
      killAll: () => {
        for (const e of [...this.enemies]) this.hit(e, 1e6);
      },
      teleport: (x, z) => {
        const t = this.player.transform.position;
        t.x = x;
        t.z = z;
        t.y = this.ground(x, z);
        this.player.prev.position.x = x;
        this.player.prev.position.z = z;
        this.player.prev.position.y = t.y;
        this.player.lastPos.x = x;
        this.player.lastPos.z = z;
      },
      look: (yaw, pitch) => {
        this.camera.yaw = yaw;
        this.camera.pitch = pitch;
      },
      damagePlayer: (amount) => this.hit(this.player, amount),
      fire: (on) => (this.mouseFiring = on),
      skipObjective: () => (this.forceObjective = true),
      startMission: (index) => this.begin(index),
    };
  }

  dispose(): void {
    this.controller.abort();
    this.keyboard.dispose();
    this.pad.dispose();
    this.touch.dispose();
    this.music.dispose();
    this.sfx.dispose();
    this.fx.dispose();
    this.renderQuality.dispose();
    this.world?.dispose();
    this.camera.dispose();
  }
}

/** Vertical alpha ramp for the objective beam: bright at the ground, fading upward. */
function zoneGradient(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture('zone-gradient', { width: 4, height: size }, scene, false);
  const ctx = tex.getContext();
  const g = ctx.createLinearGradient(0, 0, 0, size);
  // Canvas row 0 ends up at the bottom of the cylinder.
  g.addColorStop(0, 'rgba(255,255,255,.55)');
  g.addColorStop(0.3, 'rgba(255,255,255,.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, size);
  tex.hasAlpha = true;
  tex.update(false);
  return tex;
}
