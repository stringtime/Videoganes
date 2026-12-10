import type { Room } from '@colyseus/sdk';
import {
  ClientMessage,
  INTERPOLATION_DELAY,
  ServerClock,
  SnapshotBuffer,
  TICK_RATE,
  WORLD_ROOM,
  lerpCharacter,
  type AuthoritativeCharacter,
  type CharacterSample,
  type InputCommand,
} from '@reality/netcode';
import type { NpcState } from '@reality/npc-intelligence';

/** sessionStorage key of the reconnection token: a reloaded tab gets its character back. */
const TOKEN_KEY = 'reality:reconnect';

// The state as the client decodes it (by reflection, without the server's schema classes).
interface PlayerData {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  ack: number;
  look: number;
  connected: boolean;
}
interface NpcData {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vy: number;
  grounded: boolean;
  visible: boolean;
  state: string;
  activity: string;
  place: string;
}
interface WorldData {
  seed: string;
  tick: number;
  hours: number;
  timeScale: number;
  players: { get(id: string): PlayerData | undefined; forEach(cb: (value: PlayerData, key: string) => void): void; size: number };
  npcs: { length: number; [i: number]: NpcData };
}

export interface RemotePlayer {
  readonly id: string;
  look: number;
  connected: boolean;
  readonly track: SnapshotBuffer<CharacterSample>;
}

export interface RemoteNpc {
  readonly track: SnapshotBuffer<CharacterSample & { visible: boolean }>;
  state: NpcState;
  activity: string;
  place: string;
}

export type NetStatus = 'online' | 'reconnecting' | 'offline';

const sampleOf = (d: PlayerData | NpcData, speed: number): CharacterSample => ({
  x: d.x,
  y: d.y,
  z: d.z,
  yaw: d.yaw,
  speed,
  vy: d.vy,
  grounded: d.grounded,
});

/** Visibility switches at the newer state's time (no fading). */
const lerpNpc = (a: CharacterSample & { visible: boolean }, b: CharacterSample & { visible: boolean }, t: number) => ({
  ...lerpCharacter(a, b, t),
  visible: t < 1 ? a.visible : b.visible,
});

/**
 * The client's connection to the world room: joins (or, after a reload,
 * reconnects to its character), turns state patches into per-character
 * tracks for interpolation and estimates the server clock. Sends input
 * commands and requests. No rendering, no simulation.
 */
export class NetSession {
  status: NetStatus = 'online';
  /** Round trip time (ms) of the last ping. */
  rtt: number | null = null;
  /** Times the connection dropped and came back. */
  reconnects = 0;
  /** Joined by reconnecting to an earlier character (page reload). */
  readonly resumed: boolean;
  readonly players = new Map<string, RemotePlayer>();
  readonly npcs: RemoteNpc[] = [];
  readonly clock = new ServerClock();
  /** Called after each state patch with the server's word on the own character. */
  onPatch: ((own: AuthoritativeCharacter) => void) | null = null;
  /** Called when a remote player joins or leaves. */
  onPlayersChanged: (() => void) | null = null;
  private lastServerTick = -1;
  private readonly pingTimer: ReturnType<typeof setInterval>;

  private constructor(
    private readonly room: Room,
    resumed: boolean,
  ) {
    this.resumed = resumed;
    this.saveToken();
    room.onStateChange((state) => this.receive(state as unknown as WorldData));
    room.onDrop(() => {
      this.status = 'reconnecting';
    });
    room.onReconnect(() => {
      this.status = 'online';
      this.reconnects++;
      this.saveToken();
    });
    room.onLeave(() => {
      this.status = 'offline';
    });
    const ping = (): void => {
      if (this.status === 'online') room.ping((ms) => (this.rtt = ms));
    };
    ping();
    this.pingTimer = setInterval(ping, 2000);
    this.receive(room.state as unknown as WorldData);
  }

  /**
   * Connect to the server at `endpoint` (http(s) URL of the game server):
   * back to the tab's earlier character if its seat is still held, else a
   * new one with look `look`, in the world named `world` (null: the
   * common one). Resolves once the first state has arrived.
   */
  static async connect(endpoint: string, look: number, world: string | null = null): Promise<NetSession> {
    const { Client } = await import('@colyseus/sdk');
    const client = new Client(endpoint);
    let room: Room | null = null;
    let resumed = false;
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) {
      try {
        room = await client.reconnect(token);
        resumed = true;
      } catch {
        sessionStorage.removeItem(TOKEN_KEY); // seat expired or server restarted
      }
    }
    room ??= await client.joinOrCreate(WORLD_ROOM, world ? { look, world } : { look });
    const joined = room;
    await new Promise<void>((resolve, reject) => {
      const ready = (): boolean => (joined.state as unknown as Partial<WorldData> | undefined)?.players?.get(joined.sessionId) !== undefined;
      if (ready()) return resolve();
      const timeout = setTimeout(() => reject(new Error('Keine Antwort vom Spielserver (Zustand fehlt)')), 10_000);
      joined.onStateChange(() => {
        if (!ready()) return;
        clearTimeout(timeout);
        resolve();
      });
    });
    return new NetSession(joined, resumed);
  }

  get sessionId(): string {
    return this.room.sessionId;
  }

  private get state(): WorldData {
    return this.room.state as unknown as WorldData;
  }

  get seed(): string {
    return this.state.seed;
  }

  get hours(): number {
    return this.state.hours;
  }

  get timeScale(): number {
    return this.state.timeScale;
  }

  /** The server's state of the own character. */
  own(): AuthoritativeCharacter & { look: number } {
    const p = this.state.players.get(this.sessionId)!;
    return { x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vy: p.vy, vz: p.vz, grounded: p.grounded, ack: p.ack, look: p.look };
  }

  /** Server time at which remote characters are drawn now: a little in the past. */
  renderTime(localSeconds = performance.now() / 1000): number {
    return this.clock.now(localSeconds) - INTERPOLATION_DELAY;
  }

  sendInputs(commands: readonly InputCommand[]): void {
    if (commands.length > 0 && this.status !== 'offline') this.room.send(ClientMessage.inputs, commands);
  }

  sendTimeScale(scale: number): void {
    this.room.send(ClientMessage.timeScale, scale);
  }

  sendLook(look: number): void {
    this.room.send(ClientMessage.look, look);
  }

  /** Leave for good (the character is removed at once). */
  async leave(): Promise<void> {
    clearInterval(this.pingTimer);
    sessionStorage.removeItem(TOKEN_KEY);
    await this.room.leave(true);
  }

  private saveToken(): void {
    try {
      sessionStorage.setItem(TOKEN_KEY, this.room.reconnectionToken);
    } catch {
      // Storage disabled: no reconnect after a reload, everything else works.
    }
  }

  private receive(state: WorldData | undefined): void {
    if (!state?.players) return;
    const tick = state.tick;
    const time = tick / TICK_RATE;
    const fresh = tick !== this.lastServerTick;
    if (fresh) {
      this.clock.observe(time, performance.now() / 1000);
      this.lastServerTick = tick;
    }

    let changed = false;
    const seen = new Set<string>();
    state.players.forEach((p, id) => {
      if (id === this.sessionId) return;
      seen.add(id);
      let remote = this.players.get(id);
      if (!remote) {
        remote = { id, look: p.look, connected: p.connected, track: new SnapshotBuffer(lerpCharacter) };
        this.players.set(id, remote);
        changed = true;
      }
      if (remote.look !== p.look || remote.connected !== p.connected) changed = true;
      remote.look = p.look;
      remote.connected = p.connected;
      if (fresh) remote.track.push(time, sampleOf(p, Math.hypot(p.vx, p.vz)));
    });
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) {
        this.players.delete(id);
        changed = true;
      }
    }

    for (let i = 0; i < state.npcs.length; i++) {
      const n = state.npcs[i]!;
      let npc = this.npcs[i];
      if (!npc) {
        npc = { track: new SnapshotBuffer(lerpNpc), state: 'inside', activity: '', place: '' };
        this.npcs[i] = npc;
      }
      npc.state = n.state as NpcState;
      npc.activity = n.activity;
      npc.place = n.place;
      if (fresh) npc.track.push(time, { ...sampleOf(n, n.speed), visible: n.visible });
    }

    if (changed) this.onPlayersChanged?.();
    if (state.players.get(this.sessionId)) this.onPatch?.(this.own());
  }
}
