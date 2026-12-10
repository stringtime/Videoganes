import { describe, expect, it } from 'vitest';
import { createTransform, vec3 } from '@reality/engine-core';
import { DEFAULT_MOTOR, stepCharacter, type CharacterBody, type MovementEnvironment, type MoveIntent } from '@reality/shared-game-logic';
import {
  CommandQueue,
  CorrectionSmoother,
  InputGate,
  MAX_INPUT_BATCH,
  Predictor,
  ServerClock,
  SnapshotBuffer,
  intentFromCommand,
  lerpCharacter,
  sanitizeBatch,
  sanitizeCommand,
  type AuthoritativeCharacter,
  type CharacterSample,
  type InputCommand,
} from '../src/index.js';

const DT = 1 / 60;
const env: MovementEnvironment = {
  gravity: 20,
  groundHeight: (x, z) => 0.05 * x + 0.02 * z,
  bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
  obstacles: [{ min: vec3(3, -1, 2), max: vec3(5, 3, 4) }],
};
const body = (): CharacterBody => ({ velocity: vec3(), radius: 0.4, grounded: true });

/** A varied input sequence: walk, run diagonally, jump, turn the camera. */
function intentAt(i: number): MoveIntent {
  return {
    moveX: i % 90 < 30 ? 0 : 0.7,
    moveZ: 1,
    run: i % 120 > 60,
    jump: i % 75 === 10,
    referenceYaw: 0.3 + Math.sin(i / 40),
  };
}

/** The server's side: applies commands as they arrive, as many as the gate allows per step. */
class FakeServer {
  readonly transform = createTransform(0, 0, 0, 0);
  readonly body = body();
  readonly queue = new CommandQueue<InputCommand>();
  readonly gate = new InputGate(30);
  push(commands: readonly InputCommand[]): void {
    this.queue.push(commands);
  }
  step(push?: (t: { x: number; z: number }) => void): void {
    this.gate.tick();
    while (this.queue.length > 0 && this.gate.take()) {
      const c = this.queue.next()!;
      const intent = intentFromCommand(c);
      stepCharacter(this.transform, this.body, DEFAULT_MOTOR, intent, env, DT);
    }
    push?.(this.transform.position);
  }
  state(): AuthoritativeCharacter {
    const p = this.transform.position;
    const v = this.body.velocity;
    return { x: p.x, y: p.y, z: p.z, yaw: this.transform.yaw, vx: v.x, vy: v.y, vz: v.z, grounded: this.body.grounded, ack: this.queue.lastApplied };
  }
}

describe('protocol', () => {
  it('sanitizes commands: rejects malformed ones, clamps axes, wraps yaw', () => {
    expect(sanitizeCommand(null)).toBeNull();
    expect(sanitizeCommand({ seq: 0, moveX: 0, moveZ: 0, run: false, jump: false, yaw: 0 })).toBeNull();
    expect(sanitizeCommand({ seq: 1.5, moveX: 0, moveZ: 0, run: false, jump: false, yaw: 0 })).toBeNull();
    expect(sanitizeCommand({ seq: 1, moveX: Number.NaN, moveZ: 0, run: false, jump: false, yaw: 0 })).toBeNull();
    expect(sanitizeCommand({ seq: 1, moveX: 0, moveZ: 0, run: 'yes', jump: false, yaw: 0 })).toBeNull();
    const c = sanitizeCommand({ seq: 7, moveX: 5, moveZ: -3, run: true, jump: false, yaw: 3 * Math.PI, extra: 1 })!;
    expect(c).toMatchObject({ seq: 7, moveX: 1, moveZ: -1, run: true, jump: false });
    expect(Math.abs(Math.abs(c.yaw) - Math.PI)).toBeLessThan(1e-9);
    expect(Object.keys(c).sort()).toEqual(['jump', 'moveX', 'moveZ', 'run', 'seq', 'yaw']);
  });

  it('keeps only new, ascending commands of a batch, at most MAX_INPUT_BATCH', () => {
    const cmd = (seq: number) => ({ seq, moveX: 0, moveZ: 1, run: false, jump: false, yaw: 0 });
    expect(sanitizeBatch('nope', 0)).toEqual([]);
    expect(sanitizeBatch([cmd(3), cmd(4), cmd(4), cmd(2), { bad: 1 }, cmd(6)], 3).map((c) => c.seq)).toEqual([4, 6]);
    const many = Array.from({ length: 100 }, (_, i) => cmd(i + 1));
    expect(sanitizeBatch(many, 0)).toHaveLength(MAX_INPUT_BATCH);
  });
});

describe('InputGate and CommandQueue', () => {
  it('lets a player apply at most one command per step on average (no speed hack)', () => {
    const queue = new CommandQueue<{ seq: number }>(0, 10_000);
    const gate = new InputGate(30);
    // A cheating client sends 5 commands per step for 10 s.
    let applied = 0;
    let seq = 0;
    for (let step = 0; step < 600; step++) {
      queue.push(Array.from({ length: 5 }, () => ({ seq: ++seq })));
      gate.tick();
      while (queue.length > 0 && gate.take()) {
        queue.next();
        applied++;
      }
    }
    expect(applied).toBeLessThanOrEqual(600 + 30);
    expect(applied).toBeGreaterThanOrEqual(600);
  });

  it('catches up a backlog after a hiccup, up to the burst', () => {
    const queue = new CommandQueue<{ seq: number }>();
    const gate = new InputGate(30);
    queue.push(Array.from({ length: 20 }, (_, i) => ({ seq: i + 1 })));
    gate.tick();
    let applied = 0;
    while (queue.length > 0 && gate.take()) {
      queue.next();
      applied++;
    }
    expect(applied).toBe(20);
    expect(queue.lastApplied).toBe(20);
  });

  it('ignores duplicates and drops the oldest beyond capacity', () => {
    const queue = new CommandQueue<{ seq: number }>(5, 3);
    queue.push([{ seq: 4 }, { seq: 5 }, { seq: 6 }, { seq: 6 }, { seq: 7 }, { seq: 8 }, { seq: 9 }]);
    expect(queue.length).toBe(3);
    expect(queue.next()!.seq).toBe(7);
  });
});

describe('Predictor', () => {
  it('matches the server exactly when only the movement rules act (no correction)', () => {
    const server = new FakeServer();
    const transform = createTransform(0, 0, 0, 0);
    const b = body();
    const predictor = new Predictor(DEFAULT_MOTOR, env, DT);
    // 100 ms one way: commands reach the server 6 steps later, states come back 6 steps after that.
    const toServer: InputCommand[][] = [];
    const toClient: AuthoritativeCharacter[] = [];
    let maxCorrection = 0;
    for (let i = 0; i < 600; i++) {
      const intent = intentAt(i);
      toServer.push([predictor.record(intent)]);
      stepCharacter(transform, b, DEFAULT_MOTOR, intent, env, DT);
      if (toServer.length > 6) server.push(toServer.shift()!);
      server.step();
      if (i % 3 === 0) toClient.push(server.state()); // patches at 20 Hz
      if (toClient.length > 2) {
        const delta = predictor.reconcile(toClient.shift()!, transform, b);
        maxCorrection = Math.max(maxCorrection, Math.hypot(delta.x, delta.y, delta.z));
      }
    }
    expect(maxCorrection).toBeLessThan(1e-9);
    expect(predictor.pendingCount).toBeGreaterThan(5); // commands in flight were replayed
    expect(Math.hypot(transform.position.x, transform.position.z)).toBeGreaterThan(30); // it really moved (around the box)
  });

  it('corrects toward the server when the server pushed the character', () => {
    const server = new FakeServer();
    const transform = createTransform(0, 0, 0, 0);
    const b = body();
    const predictor = new Predictor(DEFAULT_MOTOR, env, DT);
    for (let i = 0; i < 60; i++) {
      const intent = intentAt(i);
      server.push([predictor.record(intent)]);
      stepCharacter(transform, b, DEFAULT_MOTOR, intent, env, DT);
      // Something only the server knows: a crowd pushes the character 1 cm per step along −X.
      server.step((p) => {
        p.x -= 0.01;
      });
    }
    const before = transform.position.x;
    const delta = predictor.reconcile(server.state(), transform, b);
    expect(predictor.pendingCount).toBe(0);
    expect(delta.x).toBeCloseTo(-0.6, 6);
    expect(transform.position.x).toBeCloseTo(before - 0.6, 6);
  });

  it('continues numbering after the acknowledged seq (reconnect after reload)', () => {
    const predictor = new Predictor(DEFAULT_MOTOR, env, DT);
    const state: AuthoritativeCharacter = { x: 1, y: 0, z: 1, yaw: 0, vx: 0, vy: 0, vz: 0, grounded: true, ack: 812 };
    predictor.reconcile(state, createTransform(0, 0, 0, 0), body());
    expect(predictor.record(intentAt(0)).seq).toBe(813);
  });
});

describe('CorrectionSmoother', () => {
  it('keeps the drawn position in place on a correction and glides to the new one', () => {
    const s = new CorrectionSmoother(0.08, 3);
    s.add(vec3(0.5, 0, 0));
    expect(s.offset.x).toBeCloseTo(-0.5);
    s.update(0.08);
    expect(s.offset.x).toBeCloseTo(-0.25);
    for (let i = 0; i < 60; i++) s.update(1 / 60);
    expect(s.offset.x).toBe(0);
    s.add(vec3(10, 0, 0)); // teleport: not hidden
    expect(s.offset.x).toBe(0);
  });
});

describe('SnapshotBuffer and ServerClock', () => {
  const sample = (x: number, yaw = 0): CharacterSample => ({ x, y: 0, z: 0, yaw, speed: x, vy: 0, grounded: true });

  it('interpolates between the two states around the time and holds outside', () => {
    const buf = new SnapshotBuffer(lerpCharacter);
    expect(buf.sample(1)).toBeUndefined();
    buf.push(1, sample(0));
    buf.push(1.05, sample(1));
    buf.push(1.05, sample(99)); // duplicate time: ignored
    buf.push(1.0, sample(99)); // out of order: ignored
    buf.push(1.1, sample(3));
    expect(buf.sample(0.5)!.x).toBe(0);
    expect(buf.sample(1.025)!.x).toBeCloseTo(0.5);
    expect(buf.sample(1.075)!.x).toBeCloseTo(2);
    expect(buf.sample(2)!.x).toBe(3);
  });

  it('turns along the shorter arc', () => {
    const a = sample(0, Math.PI - 0.1);
    const b = sample(0, -Math.PI + 0.1);
    const mid = lerpCharacter(a, b, 0.5).yaw;
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(1e-9);
  });

  it('drops old states but keeps two to interpolate', () => {
    const buf = new SnapshotBuffer(lerpCharacter, 1);
    for (let i = 0; i <= 100; i++) buf.push(i * 0.05, sample(i));
    expect(buf.size).toBeLessThanOrEqual(22);
    expect(buf.sample(4.975)!.x).toBeCloseTo(99.5);
  });

  it('estimates the server clock from the least delayed arrival', () => {
    const clock = new ServerClock();
    expect(clock.now(5)).toBeNaN();
    // Server time t, arrival at t + 100 + 40 ms latency + 0…30 ms jitter.
    for (let i = 0; i < 200; i++) {
      const t = i * 0.05;
      clock.observe(t, t + 100 + 0.04 + ((i * 7919) % 31) / 1000);
    }
    const local = 200 * 0.05 + 100;
    expect(clock.now(local)).toBeGreaterThan(200 * 0.05 - 0.075);
    expect(clock.now(local)).toBeLessThan(200 * 0.05 - 0.035);
  });
});
