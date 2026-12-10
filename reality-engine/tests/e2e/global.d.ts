// Mirror of the debug APIs the apps expose on window (apps/game-client/src/main.ts, apps/kohorte-neun/src/main.ts).
export {};

declare global {
  interface Window {
    __REALITY__?: {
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
        character: { look: number; height: number; state: 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land'; weights: Record<string, number>; phase: number; vertices: number; bones: number };
        textures: { photoMaterials: number; normalMaps: number; armMaps: number; loading: number };
        groundCover: { enabled: boolean; patches: number; drawn: number };
        terrain: { chunks: number; levels: number[]; vertices: number; levelUnderPlayer: number };
        seed: string;
        net: {
          status: 'online' | 'reconnecting' | 'offline';
          sessionId: string;
          resumed: boolean;
          rtt: number | null;
          reconnects: number;
          players: number;
          pending: number;
          seq: number;
          maxCorrection: number;
          lastCorrection: number;
          corrections: number;
          remote: { id: string; x: number; y: number; z: number; look: number }[];
        } | null;
      } | null;
    };
    __KOHORTE__?: {
      ready: boolean;
      error: string | null;
      snapshot(): {
        state: 'menu' | 'play' | 'pause' | 'outro' | 'over' | 'win';
        missionIndex: number;
        missionId: string;
        doorsOpen: number;
        colliders: number;
        captive: boolean;
        music: { theme: string; level: number; enabled: boolean };
        gamepad: { connected: boolean; active: boolean };
        touch: { mode: boolean };
        effects: { ssao: boolean; sunShafts: boolean; filmic: boolean };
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
        backend: string;
        tier: string | null;
        frames: number;
        fps: number;
        activeMeshes: number;
      } | null;
      debug: {
        killAll(): void;
        teleport(x: number, z: number): void;
        look(yaw: number, pitch: number): void;
        damagePlayer(amount: number): void;
        fire(on: boolean): void;
        skipObjective(): void;
        startMission(index: number): void;
      } | null;
    };
  }
}
