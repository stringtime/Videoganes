import { Room, type Client } from '@colyseus/core';
import {
  ClientMessage,
  MAX_LOOK,
  MAX_TIME_SCALE,
  PATCH_INTERVAL_MS,
  RECONNECT_SECONDS,
  TICK_RATE,
  sanitizeBatch,
} from '@reality/netcode';
import { NpcState, PlayerState, WorldState } from './state.js';
import { WorldSimulation } from './simulation.js';

/** Server-side settings of the world rooms (never taken from clients). */
export interface WorldRoomOptions {
  /** World seed (default "reality-test-world", like the client). */
  seed?: string;
  /** Time of day at creation, hours [0, 24). Default 10. */
  startHours?: number;
  maxPlayers?: number;
  /** Seconds a dropped player's character waits for a reconnect (default RECONNECT_SECONDS). */
  reconnectSeconds?: number;
}

/**
 * Join options a client may send. `world` names a separate instance of
 * the world (matchmaking filters on it): players with the same name meet,
 * nobody else. Empty: the common world.
 */
export interface WorldJoinOptions {
  world?: unknown;
  look?: unknown;
}

/** A world name: 1 … 32 characters a–z, 0–9, "-" and "_". */
export const isWorldName = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,32}$/.test(v);

const DEFAULT_SEED = 'reality-test-world';
/** Simulation steps per timer callback at most; a longer stall drops the backlog (no spiral of death). */
const MAX_STEPS_PER_CALLBACK = 10;

const isLook = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_LOOK;

/**
 * The shared test world: authoritative simulation at 60 Hz, state patches
 * at 20 Hz. Clients send numbered input commands; the room applies them
 * with the same movement rules the clients predict with and acknowledges
 * the last applied one per player. A dropped client keeps its character
 * for RECONNECT_SECONDS.
 */
export class WorldRoom extends Room<{ state: WorldState }> {
  /** Settings for rooms of this class; see `worldRoomWith`. */
  static settings: WorldRoomOptions = {};
  sim!: WorldSimulation;
  private accumulator = 0;

  override onCreate(join: WorldJoinOptions = {}): void {
    const options = (this.constructor as typeof WorldRoom).settings;
    if (join.world !== undefined && !isWorldName(join.world)) throw new Error('invalid world name');
    const seed = typeof options.seed === 'string' && options.seed.length > 0 && options.seed.length <= 64 ? options.seed : DEFAULT_SEED;
    const startHours = typeof options.startHours === 'number' && Number.isFinite(options.startHours) ? options.startHours : 10;
    this.maxClients = Math.min(32, Math.max(1, Math.floor(options.maxPlayers ?? 16)));
    this.sim = new WorldSimulation(seed, startHours, 1 / TICK_RATE);

    const state = new WorldState();
    state.seed = seed;
    for (const npc of this.sim.villagers.npcs) {
      const s = new NpcState();
      s.id = npc.brain.profile.id;
      state.npcs.push(s);
    }
    this.setState(state);
    this.syncState();
    this.patchRate = PATCH_INTERVAL_MS;

    this.onMessage(ClientMessage.inputs, (client, message: unknown) => {
      const player = this.sim.players.get(client.sessionId);
      if (!player) return;
      this.sim.queueInputs(client.sessionId, sanitizeBatch(message, player.queue.lastQueued));
    });
    this.onMessage(ClientMessage.timeScale, (_client, message: unknown) => {
      if (typeof message !== 'number' || !Number.isFinite(message)) return;
      this.sim.clock.timeScale = Math.min(MAX_TIME_SCALE, Math.max(0, message));
    });
    this.onMessage(ClientMessage.look, (client, message: unknown) => {
      const player = this.sim.players.get(client.sessionId);
      if (player && isLook(message)) player.look = message;
    });

    // Fixed steps from real time: the timer is not exact, the accumulator is.
    this.setSimulationInterval((deltaMs) => this.advance(deltaMs / 1000), 1000 / TICK_RATE);
  }

  /** Run as many fixed steps as `seconds` of real time hold. */
  advance(seconds: number): void {
    this.accumulator += Math.max(0, seconds);
    const dt = this.sim.dt;
    let steps = 0;
    while (this.accumulator >= dt && steps < MAX_STEPS_PER_CALLBACK) {
      this.sim.step();
      this.accumulator -= dt;
      steps++;
    }
    if (steps === MAX_STEPS_PER_CALLBACK) this.accumulator = 0;
    if (steps > 0) this.syncState();
  }

  override onJoin(client: Client, options: WorldJoinOptions = {}): void {
    this.sim.addPlayer(client.sessionId, isLook(options.look) ? options.look : 0);
    const s = new PlayerState();
    s.connected = true;
    this.state.players.set(client.sessionId, s);
    this.syncState();
  }

  override onDrop(client: Client): void {
    const s = this.state.players.get(client.sessionId);
    if (s) s.connected = false;
    // Hold the seat; if nobody comes back in time, Colyseus calls onLeave (the rejection is expected).
    const seconds = (this.constructor as typeof WorldRoom).settings.reconnectSeconds ?? RECONNECT_SECONDS;
    this.allowReconnection(client, seconds).catch(() => undefined);
  }

  override onReconnect(client: Client): void {
    const s = this.state.players.get(client.sessionId);
    if (s) s.connected = true;
  }

  override onLeave(client: Client): void {
    this.sim.removePlayer(client.sessionId);
    this.state.players.delete(client.sessionId);
  }

  /** Copy the simulation into the replicated state (only changed fields go out). */
  private syncState(): void {
    const { state, sim } = this;
    state.tick = sim.tick;
    state.hours = sim.clock.hours;
    state.timeScale = sim.clock.timeScale;
    for (const player of sim.players.values()) {
      const s = state.players.get(player.id);
      if (!s) continue;
      const p = player.transform.position;
      const v = player.body.velocity;
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.yaw = player.transform.yaw;
      s.vx = v.x;
      s.vy = v.y;
      s.vz = v.z;
      s.grounded = player.body.grounded;
      s.ack = player.queue.lastApplied;
      s.look = player.look;
    }
    sim.villagers.npcs.forEach((npc, i) => {
      const s = state.npcs[i];
      if (!s) return;
      const p = npc.transform.position;
      const v = npc.body.velocity;
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
      s.yaw = npc.transform.yaw;
      s.speed = Math.hypot(v.x, v.z);
      s.vy = v.y;
      s.grounded = npc.body.grounded;
      s.visible = npc.brain.visible;
      s.state = npc.brain.state;
      s.activity = npc.brain.entry.activity;
      s.place = npc.brain.place.label;
    });
  }
}

/** WorldRoom with fixed server-side settings (clients cannot choose seed, time or size). */
export function worldRoomWith(settings: WorldRoomOptions): typeof WorldRoom {
  return class ConfiguredWorldRoom extends WorldRoom {
    static override settings = settings;
  };
}
