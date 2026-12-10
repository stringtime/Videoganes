import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import type { Server } from '@colyseus/core';
import { createTransform, vec3 } from '@reality/engine-core';
import { DEFAULT_MOTOR, stepCharacter } from '@reality/shared-game-logic';
import { ClientMessage, TICK_RATE, WORLD_ROOM, intentFromCommand, type InputCommand } from '@reality/netcode';
import { PLAYER_RADIUS, planTestWorld } from '@reality/test-world';
import { createGameServer } from '../src/server.js';
import { WorldSimulation } from '../src/simulation.js';

const PORT = 2591;
const URL = `http://localhost:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until `predicate` holds (polled), or fail after `ms`. */
async function until(predicate: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > end) throw new Error('timed out');
    await sleep(20);
  }
}

// The client decodes the state by reflection: plain objects with the server's fields.
interface PlayerView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  ack: number;
  look: number;
  connected: boolean;
}
interface StateView {
  seed: string;
  tick: number;
  hours: number;
  timeScale: number;
  players: { get(id: string): PlayerView | undefined; size: number };
  npcs: { length: number; [i: number]: { id: string; visible: boolean; state: string; place: string; x: number; z: number } };
}
const stateOf = (room: Room): StateView => room.state as unknown as StateView;

/** Join (or create) the world room and wait for the first full state. */
async function join(options: Record<string, unknown> = {}): Promise<Room> {
  const room = await new Client(URL).joinOrCreate(WORLD_ROOM, options);
  await until(() => (room.state as { players?: unknown } | undefined)?.players !== undefined && stateOf(room).players.get(room.sessionId) !== undefined);
  return room;
}

const walk = (seq: number, i: number): InputCommand => ({
  seq,
  moveX: i % 40 < 20 ? 0 : 0.6,
  moveZ: 1,
  run: i > 30,
  jump: i === 50,
  yaw: 0.4,
});

describe('WorldSimulation (headless)', () => {
  it('applies commands with the movement rules, at most one per step on average', () => {
    const sim = new WorldSimulation('reality-test-world', 10, 1 / TICK_RATE);
    const p = sim.addPlayer('a', 0);
    // 100 commands at once (a cheater, or a stall): a burst of 30, then 1 per step.
    sim.queueInputs('a', Array.from({ length: 100 }, (_, i) => walk(i + 1, i)));
    for (let i = 0; i < 10; i++) sim.step();
    expect(p.queue.lastApplied).toBe(30 + 9);
    // Beyond the queue's capacity (2 s) the oldest commands are dropped.
    sim.queueInputs('a', Array.from({ length: 600 }, (_, i) => walk(i + 101, i)));
    expect(p.queue.length).toBe(120);
  });

  it('pushes two players apart who stand on the same spot', () => {
    const sim = new WorldSimulation('reality-test-world', 10, 1 / TICK_RATE);
    const a = sim.addPlayer('a', 0);
    const b = sim.addPlayer('b', 0);
    b.transform.position.x = a.transform.position.x + 0.1;
    b.transform.position.z = a.transform.position.z;
    sim.step();
    const d = Math.hypot(a.transform.position.x - b.transform.position.x, a.transform.position.z - b.transform.position.z);
    expect(d).toBeCloseTo(2 * PLAYER_RADIUS, 6);
  });

  it('advances the world clock and moves the villagers', () => {
    const sim = new WorldSimulation('reality-test-world', 7.9, 1 / TICK_RATE);
    sim.clock.timeScale = 60;
    const before = sim.villagers.info().map((n) => [n.x, n.z]);
    for (let i = 0; i < 600; i++) sim.step();
    expect(sim.clock.hours).toBeCloseTo(7.9 + (10 * 60) / 60, 6);
    const moved = sim.villagers.info().filter((n, i) => Math.hypot(n.x - before[i]![0]!, n.z - before[i]![1]!) > 1);
    expect(moved.length).toBeGreaterThan(0);
  });
});

describe('WorldRoom over the network', () => {
  let server: Server;

  beforeAll(async () => {
    server = createGameServer({ room: { startHours: 10 } });
    await server.listen(PORT, '127.0.0.1');
  });
  afterAll(async () => {
    await server.gracefullyShutdown(false);
  });

  it('puts two players into the same world and shows each the other', async () => {
    const a = await join({ look: 3 });
    const b = await join({ look: 9 });
    try {
      expect(b.roomId).toBe(a.roomId);
      await until(() => stateOf(a).players.size === 2 && stateOf(b).players.size === 2);
      const sa = stateOf(a);
      expect(sa.seed).toBe('reality-test-world');
      expect(sa.npcs.length).toBe(5);
      expect(sa.players.get(b.sessionId)!.look).toBe(9);
      expect(stateOf(b).players.get(a.sessionId)!.look).toBe(3);
      expect(sa.hours).toBeGreaterThanOrEqual(10);
      // Spawned apart, on the ground.
      const pa = sa.players.get(a.sessionId)!;
      const pb = sa.players.get(b.sessionId)!;
      expect(Math.hypot(pa.x - pb.x, pa.z - pb.z)).toBeGreaterThan(1);
    } finally {
      await a.leave();
      await b.leave();
    }
  });

  it('moves a player exactly as the client predicts it, and the other player sees it', async () => {
    const a = await join();
    const b = await join();
    try {
      await until(() => stateOf(a).players.get(a.sessionId) !== undefined && stateOf(b).players.get(a.sessionId) !== undefined);
      const start = { ...stateOf(a).players.get(a.sessionId)! };
      // Client-side prediction with the shared layout.
      const layout = planTestWorld(stateOf(a).seed);
      const t = createTransform(start.x, start.y, start.z, start.yaw);
      const body = { velocity: vec3(), radius: PLAYER_RADIUS, grounded: true };
      const commands = Array.from({ length: 90 }, (_, i) => walk(i + 1, i));
      for (const c of commands) stepCharacter(t, body, DEFAULT_MOTOR, intentFromCommand(c), layout.movement, 1 / TICK_RATE);
      for (let i = 0; i < commands.length; i += 6) {
        a.send(ClientMessage.inputs, commands.slice(i, i + 6));
        await sleep(100);
      }
      await until(() => stateOf(a).players.get(a.sessionId)!.ack === 90);
      const server = stateOf(a).players.get(a.sessionId)!;
      // B is 2 m away: no push. Exactly the predicted result.
      expect(Math.hypot(server.x - t.position.x, server.y - t.position.y, server.z - t.position.z)).toBeLessThan(1e-9);
      expect(server.z - start.z).toBeGreaterThan(5);
      await until(() => Math.abs(stateOf(b).players.get(a.sessionId)!.z - server.z) < 1e-9);
    } finally {
      await a.leave();
      await b.leave();
    }
  });

  it('ignores malformed and repeated commands', async () => {
    const a = await join();
    try {
      await until(() => stateOf(a).players.get(a.sessionId) !== undefined);
      const before = { ...stateOf(a).players.get(a.sessionId)! };
      a.send(ClientMessage.inputs, 'garbage');
      a.send(ClientMessage.inputs, [{ seq: 1, moveX: Number.NaN, moveZ: 1, run: false, jump: false, yaw: 0 }, { seq: -4 }]);
      a.send(ClientMessage.inputs, [walk(1, 0), walk(1, 0), walk(2, 0)]);
      await until(() => stateOf(a).players.get(a.sessionId)!.ack === 2);
      await sleep(150);
      const after = stateOf(a).players.get(a.sessionId)!;
      expect(after.ack).toBe(2);
      expect(after.z).toBeGreaterThan(before.z);
      expect(after.z - before.z).toBeLessThan(0.1); // two steps of walking, not three
    } finally {
      await a.leave();
    }
  });

  it('keeps named worlds apart and ignores world settings sent by clients', async () => {
    const common = await join();
    // x1 creates the room and tries to pick its seed and time: ignored.
    const x1 = await join({ world: 'test-x', seed: 'hacked', startHours: 3, maxPlayers: 1 });
    const x2 = await join({ world: 'test-x' });
    const y = await join({ world: 'test-y' });
    try {
      expect(x2.roomId).toBe(x1.roomId);
      expect(new Set([common.roomId, x1.roomId, y.roomId]).size).toBe(3);
      expect(stateOf(x1).seed).toBe('reality-test-world');
      expect(stateOf(x1).hours).toBeGreaterThanOrEqual(10);
      await expect(new Client(URL).joinOrCreate(WORLD_ROOM, { world: 'NOT valid!' })).rejects.toThrow();
    } finally {
      await Promise.all([common.leave(), x1.leave(), x2.leave(), y.leave()]);
    }
  });

  it('changes the time scale and the look on request, within limits', async () => {
    const a = await join();
    try {
      a.send(ClientMessage.timeScale, 30);
      a.send(ClientMessage.look, 42);
      await until(() => stateOf(a).timeScale === 30 && stateOf(a).players.get(a.sessionId)?.look === 42);
      a.send(ClientMessage.timeScale, 1e9);
      a.send(ClientMessage.look, -1);
      await until(() => stateOf(a).timeScale === 300);
      expect(stateOf(a).players.get(a.sessionId)!.look).toBe(42);
      a.send(ClientMessage.timeScale, 1);
      await until(() => stateOf(a).timeScale === 1);
    } finally {
      await a.leave();
    }
  });

  it('keeps a dropped player for a reconnect (page reload) and removes one who leaves', async () => {
    const watcher = await join();
    const a = await join();
    try {
      await until(() => stateOf(watcher).players.get(a.sessionId) !== undefined);
      const id = a.sessionId;
      const token = a.reconnectionToken;
      a.send(ClientMessage.inputs, Array.from({ length: 20 }, (_, i) => walk(i + 1, i)));
      await until(() => stateOf(watcher).players.get(id)?.ack === 20);
      const moved = { ...stateOf(watcher).players.get(id)! };
      // Like closing the tab: the connection ends without a consented leave.
      a.reconnection.enabled = false;
      await a.leave(false);
      await until(() => stateOf(watcher).players.get(id)?.connected === false);
      // The reloaded page reconnects with the stored token: same character, same place, same ack.
      const again = await new Client(URL).reconnect(token);
      expect(again.sessionId).toBe(id);
      await until(() => stateOf(watcher).players.get(id)?.connected === true);
      const back = stateOf(again).players.get(id)!;
      expect(back.ack).toBe(20);
      expect(Math.hypot(back.x - moved.x, back.z - moved.z)).toBeLessThan(1e-9);
      // A consented leave frees the character at once.
      await again.leave();
      await until(() => stateOf(watcher).players.get(id) === undefined);
    } finally {
      await watcher.leave();
    }
  });

  it('reconnects on its own after a network drop (SDK auto-reconnect)', { timeout: 15_000 }, async () => {
    const a = await join();
    try {
      let dropped = 0;
      let reconnected = 0;
      a.onDrop(() => dropped++);
      a.onReconnect(() => reconnected++);
      a.reconnection.minUptime = 0;
      await sleep(100);
      // Cut the socket under the SDK's feet (as a lost Wi-Fi would).
      (a.connection as unknown as { transport: { ws: WebSocket } }).transport.ws.close(4010);
      await until(() => reconnected === 1, 8000);
      expect(dropped).toBe(1);
      a.send(ClientMessage.inputs, [walk(1, 0)]);
      await until(() => stateOf(a).players.get(a.sessionId)?.ack === 1);
      expect(stateOf(a).players.get(a.sessionId)!.connected).toBe(true);
    } finally {
      await a.leave();
    }
  });

  it('frees a dropped player\'s character when the reconnect window ends', async () => {
    const short = createGameServer({ room: { reconnectSeconds: 1 } });
    await short.listen(PORT + 1, '127.0.0.1');
    try {
      const url = `http://localhost:${PORT + 1}`;
      const watcher = await new Client(url).joinOrCreate(WORLD_ROOM);
      const a = await new Client(url).joinOrCreate(WORLD_ROOM);
      await until(() => (watcher.state as { players?: unknown }).players !== undefined && stateOf(watcher).players.get(a.sessionId) !== undefined);
      const id = a.sessionId;
      a.reconnection.enabled = false;
      await a.leave(false);
      await until(() => stateOf(watcher).players.get(id)?.connected === false);
      await until(() => stateOf(watcher).players.get(id) === undefined, 4000);
      await expect(new Client(url).reconnect(a.reconnectionToken)).rejects.toThrow();
      await watcher.leave();
    } finally {
      await short.gracefullyShutdown(false);
    }
  });
});
