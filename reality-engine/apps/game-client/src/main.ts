import { QUALITY_TIERS } from '@reality/engine-core';
import { LOCOMOTION_STATES, type LocomotionState } from '@reality/character-engine';
import { BrowserRuntime, GpuTimer, PerformanceOverlay } from '@reality/web-runtime';
import { readClientConfig } from './config.js';
import { createTestWorld, type NetInfo, type TestWorld } from './scene/TestWorld.js';
import { NetSession } from './net/session.js';

/** Read-only state exposed for automated browser tests and debugging. */
export interface RealityDebugApi {
  ready: boolean;
  error: string | null;
  snapshot(): {
    backend: string;
    adapter: string;
    tier: string | null;
    frames: number;
    tick: number;
    fps: number;
    entities: number;
    player: { x: number; y: number; z: number; yaw: number; grounded: boolean };
    cameraYaw: number;
    environmentLighting: string;
    groundHeight: number;
    trees: number;
    treeTiles: number;
    treeShadowTiles: number;
    frontToBack: boolean;
    gpuTimer: boolean;
    houses: number;
    cameraDistance: number;
    boulders: number;
    time: { hours: number; scale: number; sunElevation: number; light: 'sun' | 'moon'; lightIntensity: number; environmentRebuilds: number; skyRadius: number; farPlane: number; cameraBeta: number };
    biome: string;
    npcs: { id: string; name: string; role: string; state: 'inside' | 'walking' | 'idle'; activity: string; place: string; visible: boolean; x: number; y: number; z: number }[];
    seed: string;
    /** Multiplayer state, null in single player. */
    net: NetInfo | null;
    character: {
      look: number;
      height: number;
      state: LocomotionState;
      weights: Record<LocomotionState, number>;
      phase: number;
      vertices: number;
      bones: number;
    };
    textures: { photoMaterials: number; normalMaps: number; armMaps: number; loading: number };
    groundCover: { enabled: boolean; patches: number; drawn: number };
    terrain: { chunks: number; levels: number[]; vertices: number; levelUnderPlayer: number };
  } | null;
}

declare global {
  interface Window {
    __REALITY__?: RealityDebugApi;
  }
}

const debugApi: RealityDebugApi = { ready: false, error: null, snapshot: () => null };
window.__REALITY__ = debugApi;

function showFatal(error: unknown): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  debugApi.error = message;
  console.error('[reality] fatal', error);
  document.getElementById('loading')?.setAttribute('hidden', '');
  const fatal = document.getElementById('fatal');
  const text = document.getElementById('fatal-message');
  if (text) text.textContent = message;
  fatal?.removeAttribute('hidden');
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('render-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Canvas #render-canvas not found');
  const config = readClientConfig(window.location.search, window.location.origin);

  // Multiplayer: join the world room first; seed, time and the own character come from the server.
  let net: NetSession | null = null;
  if (config.server) {
    const status = document.getElementById('loading-text');
    if (status) status.textContent = 'Verbinde mit Spielserver …';
    try {
      net = await NetSession.connect(config.server, config.look, config.room);
    } catch (error) {
      throw new Error(`Spielserver ${config.server} nicht erreichbar: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const runtime = await BrowserRuntime.create({ canvas, backend: config.backend, quality: config.quality });
  const world: TestWorld = createTestWorld(runtime, {
    seed: config.seed,
    startHours: config.startHours,
    startLook: config.look,
    net,
  });
  if (config.quality !== 'auto') runtime.setQuality(config.quality);

  const overlay = new PerformanceOverlay(document.body);
  // Real GPU time per frame (not rounded up to the refresh like the frame delta).
  const gpuTimer = GpuTimer.attach(runtime.engine);
  const gpuTimeLabel = (): string => {
    if (!gpuTimer.supported) return 'n. v.';
    const ms = gpuTimer.averageMs;
    if (ms !== null) return `${ms.toFixed(1)} ms`;
    // Supported, but the browser delivers no (or zeroed) timestamps.
    return performance.now() - startedAt > 5000 ? 'keine Werte' : '…';
  };
  overlay.visible = config.showStats;
  // Last two automatic tier changes with seconds since start, e.g.
  // "↓ low · langsam 34 ms @37 s", for field reports (was it a probe or real slowness?).
  const REASON_LABEL = { slow: 'langsam', headroom: 'Reserve', probe: 'Probe' } as const;
  const startedAt = performance.now();
  let lastAutoChange = '–';
  let previousAutoChange = '–';
  runtime.events.on('quality:changed', ({ change }) => {
    if (!change) return;
    const arrow = QUALITY_TIERS.indexOf(change.to) > QUALITY_TIERS.indexOf(change.from) ? '↑' : '↓';
    const seconds = Math.round((performance.now() - startedAt) / 1000);
    previousAutoChange = lastAutoChange;
    lastAutoChange = `${arrow} ${change.to} · ${REASON_LABEL[change.reason]} ${change.p90Ms.toFixed(0)} ms @${seconds} s`;
  });
  const STATE_LABEL = { idle: 'steht', walk: 'geht', run: 'rennt', jump: 'springt', fall: 'fällt', land: 'landet' } as const;
  const characterLabel = (): string => {
    const c = world.character();
    const share = Math.round(c.locomotion.weight(c.locomotion.state) * 100);
    return `#${world.look()} · ${c.dna.height.toFixed(2)} m · ${STATE_LABEL[c.locomotion.state]} ${share} %`;
  };
  const BIOME_LABEL = { meadow: 'Wiese', forest: 'Wald', highland: 'Hochland' } as const;
  const biomeLabel = (x: number, z: number): string => {
    const w = world.biomes.at(x, z);
    const pct = (v: number): string => `${Math.round(v * 100)} %`;
    return `${BIOME_LABEL[world.biomes.dominant(x, z)]} (W ${pct(w.meadow)} · F ${pct(w.forest)} · H ${pct(w.highland)})`;
  };
  const npcLabel = (): string => {
    const npcs = world.npcs();
    const outside = npcs.filter((n) => n.visible).length;
    const walking = npcs.filter((n) => n.state === 'walking').length;
    return `${outside} draußen (${walking} unterwegs) · ${npcs.length - outside} im Haus`;
  };
  const NET_STATUS_LABEL = { online: 'verbunden', reconnecting: 'verbindet neu …', offline: 'getrennt' } as const;
  const netLabel = (): string => {
    const n = world.net();
    if (!n) return 'aus (Einzelspieler)';
    const rtt = n.rtt === null ? '–' : `${Math.round(n.rtt)} ms`;
    return `${NET_STATUS_LABEL[n.status]} · ${n.players + 1} Spieler · RTT ${rtt} · Korr. ${(n.lastCorrection * 100).toFixed(1)} cm`;
  };
  // Name and activity of the villager next to the player.
  const npcHint = document.getElementById('npc-hint');
  let npcHintText = '';
  runtime.events.on('frame:rendered', () => {
    if (!npcHint) return;
    const p = world.playerTransform().position;
    const npc = world.nearestNpc(p.x, p.z, 4);
    const text = npc ? `${npc.name} · ${npc.role} – ${npc.state === 'walking' ? `unterwegs, ${npc.place}` : `${npc.activity}, ${npc.place}`}` : '';
    if (text === npcHintText) return;
    npcHintText = text;
    npcHint.textContent = text;
    npcHint.hidden = text === '';
  });
  runtime.events.on('frame:rendered', () => {
    if (!overlay.visible) return;
    const p = world.playerTransform().position;
    overlay.update(performance.now(), {
      Backend: runtime.backend.kind.toUpperCase(),
      GPU: runtime.backend.adapter.length > 28 ? `${runtime.backend.adapter.slice(0, 27)}…` : runtime.backend.adapter,
      Qualität: `${runtime.quality.tier}${runtime.quality.enabled ? ' (auto)' : ''}`,
      'Auto-Wechsel': lastAutoChange,
      davor: previousAutoChange,
      FPS: runtime.frameStats.fps().toFixed(0),
      'GPU-Zeit': gpuTimeLabel(),
      'Reihenfolge (O)': world.renderOrder.frontToBack ? 'vorne → hinten' : 'Material',
      'Uhrzeit (T)': `${world.clock.format()} · ×${world.clock.timeScale} · ${
        world.environment.lighting.light.body === 'sun' ? 'Sonne' : 'Mond'
      } ${world.environment.lighting.sunElevation.toFixed(0)}°`,
      'Figur (K)': characterLabel(),
      NPCs: npcLabel(),
      Netz: netLabel(),
      Biom: biomeLabel(p.x, p.z),
      Gelände: `LOD ${world.terrainChunks.levelCounts.join('/')} · ${(world.terrainChunks.vertexCount / 1000).toFixed(1)} k Vert.`,
      'Gras (G)': world.groundCover.enabled
        ? `${world.groundCover.drawnCount.toLocaleString('de-DE')} Büschel · ${world.groundCover.patchCount} Kacheln`
        : 'aus',
      'Frame ⌀ / p95': `${runtime.frameStats.averageMs().toFixed(1)} / ${runtime.frameStats.percentileMs(95).toFixed(1)} ms`,
      'Aktive Meshes': String(runtime.scene.getActiveMeshes().length),
      'Sim-Tick': String(runtime.core.clock.tick),
      Position: `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`,
    });
  });

  // Shared by the keyboard shortcuts (desktop) and the touch toolbar (phones, tablets).
  const cycleQuality = (): void => {
    const index = QUALITY_TIERS.indexOf(runtime.quality.tier);
    runtime.setQuality(QUALITY_TIERS[(index + 1) % QUALITY_TIERS.length]!);
  };
  // Diagnostic A/B switch for the opaque draw order (compare GPU-Zeit).
  const toggleDrawOrder = (): void => {
    world.renderOrder.frontToBack = !world.renderOrder.frontToBack;
    orderButton.textContent = orderLabel();
  };
  const orderLabel = (): string => `Reihenfolge: ${world.renderOrder.frontToBack ? 'v→h' : 'Material'}`;
  // Diagnostic A/B switch for grass and flowers (compare FPS / GPU-Zeit).
  const toggleGroundCover = (): void => {
    world.groundCover.setEnabled(!world.groundCover.enabled);
    grassButton.textContent = grassLabel();
  };
  const grassLabel = (): string => `Gras: ${world.groundCover.enabled ? 'an' : 'aus'}`;
  // Fast-forward the time of day: 1 game hour per minute, per 2 s, per 0.2 s.
  const TIME_SCALES = [1, 30, 300] as const;
  const cycleTimeScale = (): void => {
    // Online the server answers after a round trip: a second press right away continues from the request.
    const current = performance.now() - timeScaleRequest.at < 1000 ? timeScaleRequest.scale : world.clock.timeScale;
    const index = TIME_SCALES.indexOf(current as (typeof TIME_SCALES)[number]);
    const next = TIME_SCALES[(index + 1) % TIME_SCALES.length]!;
    timeScaleRequest = { scale: next, at: performance.now() };
    world.setTimeScale(next); // online: the server owns the clock
    timeButton.textContent = timeLabel(next);
  };
  let timeScaleRequest = { scale: world.clock.timeScale, at: -Infinity };
  const timeLabel = (scale = world.clock.timeScale): string => `Zeit: ×${scale}`;

  const nextLook = (): void => world.nextLook();

  const qualityButton = world.touch.addButton(`Qualität: ${runtime.quality.tier}`, cycleQuality);
  const orderButton = world.touch.addButton(orderLabel(), toggleDrawOrder);
  const grassButton = world.touch.addButton(grassLabel(), toggleGroundCover);
  const timeButton = world.touch.addButton(timeLabel(), cycleTimeScale);
  world.touch.addButton('Figur', nextLook);
  world.touch.addButton('Diagnose', () => (overlay.visible = !overlay.visible));
  runtime.events.on('quality:changed', ({ tier }) => (qualityButton.textContent = `Qualität: ${tier}`));

  window.addEventListener('keydown', (event) => {
    if (event.code === 'F3') {
      event.preventDefault();
      overlay.visible = !overlay.visible;
    } else if (event.code === 'KeyO' && !event.repeat) {
      toggleDrawOrder();
    } else if (event.code === 'KeyT' && !event.repeat) {
      cycleTimeScale();
    } else if (event.code === 'KeyK' && !event.repeat) {
      nextLook();
    } else if (event.code === 'KeyG' && !event.repeat) {
      toggleGroundCover();
    } else if (event.code === 'KeyQ' && !event.repeat) {
      cycleQuality();
    }
  });

  const characterSnapshot = () => {
    const c = world.character();
    return {
      look: world.look(),
      height: c.dna.height,
      state: c.locomotion.state,
      weights: Object.fromEntries(LOCOMOTION_STATES.map((state) => [state, c.locomotion.weight(state)])) as Record<LocomotionState, number>,
      phase: c.locomotion.phase,
      vertices: c.mesh.getTotalVertices(),
      bones: c.skeleton.bones.length,
    };
  };

  debugApi.snapshot = () => {
    const t = world.playerTransform();
    return {
      backend: runtime.backend.kind,
      adapter: runtime.backend.adapter,
      tier: runtime.quality.tier,
      frames: runtime.renderedFrames,
      tick: runtime.core.clock.tick,
      fps: runtime.frameStats.fps(),
      entities: runtime.core.world.entityCount,
      player: { ...t.position, yaw: t.yaw, grounded: world.playerBody().grounded },
      cameraYaw: world.camera.yaw,
      environmentLighting: world.environment.environmentLighting,
      groundHeight: world.terrain.heightAt(t.position.x, t.position.z),
      trees: world.forest.count,
      treeTiles: world.forest.tileCount,
      treeShadowTiles: world.forest.shadowTileCount,
      frontToBack: world.renderOrder.frontToBack,
      gpuTimer: gpuTimer.supported,
      houses: world.village.houses.length,
      boulders: world.boulders.count,
      time: {
        hours: world.clock.hours,
        scale: world.clock.timeScale,
        sunElevation: world.environment.lighting.sunElevation,
        light: world.environment.lighting.light.body,
        lightIntensity: world.environment.lighting.light.intensity,
        environmentRebuilds: world.environment.environmentRebuildCount,
        skyRadius: world.environment.skyRadius,
        farPlane: world.camera.camera.maxZ,
        cameraBeta: world.camera.camera.beta,
      },
      biome: world.biomes.dominant(t.position.x, t.position.z),
      character: characterSnapshot(),
      npcs: world.npcs(),
      seed: world.layout.seed,
      net: world.net(),
      textures: world.textures(),
      cameraDistance: world.camera.camera.radius,
      terrain: {
        chunks: world.terrainChunks.chunkCount,
        levels: world.terrainChunks.levelCounts,
        vertices: world.terrainChunks.vertexCount,
        levelUnderPlayer: world.terrainChunks.levelAt(t.position.x, t.position.z),
      },
      groundCover: { enabled: world.groundCover.enabled, patches: world.groundCover.patchCount, drawn: world.groundCover.drawnCount },
    };
  };

  console.info(
    `[reality] backend=${runtime.backend.kind} (${runtime.backend.reason}) adapter="${runtime.backend.adapter}" ` +
      `tier=${runtime.quality.tier} seed="${world.layout.seed}" colliders=${world.staticColliders}` +
      (net ? ` server=${config.server} session=${net.sessionId}${net.resumed ? ' (wiederverbunden)' : ''}` : ''),
  );

  await runtime.scene.whenReadyAsync();
  runtime.start();
  runtime.events.once('frame:rendered', () => {
    document.getElementById('loading')?.setAttribute('hidden', '');
    debugApi.ready = true;
    canvas.focus();
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      overlay.dispose();
      world.dispose();
      runtime.dispose();
    });
  }
}

// Errors before the first rendered frame mean the engine could not start.
window.addEventListener('error', (event) => {
  if (!debugApi.ready) showFatal(event.error ?? event.message);
});
boot().catch(showFatal);
