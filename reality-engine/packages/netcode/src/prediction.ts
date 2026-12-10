import { vec3, type Transform, type Vec3 } from '@reality/engine-core';
import { stepCharacter, type CharacterBody, type CharacterMotor, type MovementEnvironment, type MoveIntent } from '@reality/shared-game-logic';
import { commandFromIntent, intentFromCommand, type InputCommand } from './protocol.js';

/** The server's word on a player's character after the command `ack`. */
export interface AuthoritativeCharacter {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  /** Seq of the last command the server applied. */
  ack: number;
}

/** Unacknowledged commands kept for replay at most (4 s at 60 Hz); older ones are dropped. */
const MAX_PENDING = 240;

/**
 * Client-side prediction of the local player: every fixed step the client
 * applies its own input at once (no waiting for the server) and keeps the
 * numbered command. When the server's state arrives, the character is set
 * to it and the commands the server has not applied yet are applied again
 * (reconciliation). With the same movement rules on both sides the result
 * equals the previous prediction, unless something only the server knows
 * (another character pushing) changed the outcome.
 */
export class Predictor {
  private pending: InputCommand[] = [];
  private seq: number;

  constructor(
    private readonly motor: Readonly<CharacterMotor>,
    private readonly env: Readonly<MovementEnvironment>,
    private readonly dt: number,
    startSeq = 0,
  ) {
    this.seq = startSeq;
  }

  /** Seq of the newest recorded command. */
  get lastSeq(): number {
    return this.seq;
  }

  /** Commands sent but not yet acknowledged. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /** Number this step's intent and keep it until the server acknowledges it. */
  record(intent: Readonly<MoveIntent>): InputCommand {
    const command = commandFromIntent(++this.seq, intent);
    this.pending.push(command);
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    return command;
  }

  /**
   * Set `transform` and `body` to the server's state and replay the
   * commands after `server.ack`. Returns how far the predicted position
   * moved (new − old): zero when the prediction was right.
   */
  reconcile(server: Readonly<AuthoritativeCharacter>, transform: Transform, body: CharacterBody): Vec3 {
    while (this.pending.length > 0 && this.pending[0]!.seq <= server.ack) this.pending.shift();
    if (server.ack > this.seq) this.seq = server.ack; // e.g. after a reconnect
    const p = transform.position;
    const before = vec3(p.x, p.y, p.z);
    p.x = server.x;
    p.y = server.y;
    p.z = server.z;
    transform.yaw = server.yaw;
    body.velocity.x = server.vx;
    body.velocity.y = server.vy;
    body.velocity.z = server.vz;
    body.grounded = server.grounded;
    for (const command of this.pending) stepCharacter(transform, body, this.motor, intentFromCommand(command), this.env, this.dt);
    return vec3(p.x - before.x, p.y - before.y, p.z - before.z);
  }
}

/**
 * Hides corrections of the predicted position: the drawn character keeps
 * its place when the prediction jumps and glides to the new one over a
 * short time. Jumps longer than `snapDistance` (a teleport) are not hidden.
 */
export class CorrectionSmoother {
  readonly offset: Vec3 = vec3();

  constructor(
    private readonly halfLife = 0.08,
    private readonly snapDistance = 3,
  ) {}

  /** The prediction moved by `delta`. */
  add(delta: Readonly<Vec3>): void {
    this.offset.x -= delta.x;
    this.offset.y -= delta.y;
    this.offset.z -= delta.z;
    if (Math.hypot(this.offset.x, this.offset.y, this.offset.z) > this.snapDistance) this.reset();
  }

  /** Let the offset decay over `dt` seconds. */
  update(dt: number): void {
    const k = Math.pow(0.5, Math.max(0, dt) / this.halfLife);
    this.offset.x *= k;
    this.offset.y *= k;
    this.offset.z *= k;
    if (Math.hypot(this.offset.x, this.offset.y, this.offset.z) < 1e-4) this.reset();
  }

  reset(): void {
    this.offset.x = 0;
    this.offset.y = 0;
    this.offset.z = 0;
  }
}
