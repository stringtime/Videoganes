// Mirror of the debug API the game client exposes on window (apps/game-client/src/main.ts).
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
  }
}
