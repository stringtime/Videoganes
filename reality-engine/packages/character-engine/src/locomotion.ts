/**
 * Locomotion animation state machine. Input is what the movement simulation
 * already knows (horizontal speed, vertical speed, grounded); output is a set
 * of blend weights over the animation states and a gait phase.
 *
 * - On the ground, idle / walk / run form a blend tree driven by speed, so
 *   speeding up and slowing down never pops.
 * - Leaving the ground upward starts `jump`; falling for longer than
 *   `fallDelay` (not every small step) is `fall`; touching down after that
 *   plays `land` briefly. All changes cross-fade over `blendTime`.
 * - The gait phase advances with the distance travelled divided by the stride
 *   length, so the feet keep pace with the ground at any speed.
 */
export const LOCOMOTION_STATES = ['idle', 'walk', 'run', 'jump', 'fall', 'land'] as const;
export type LocomotionState = (typeof LOCOMOTION_STATES)[number];

export interface LocomotionInput {
  /** Horizontal speed in m/s. */
  speed: number;
  /** Vertical velocity in m/s (positive = up). */
  verticalSpeed: number;
  grounded: boolean;
}

export interface LocomotionOptions {
  walkSpeed: number;
  runSpeed: number;
  /** Distance covered by one full gait cycle (two steps) when walking / running. */
  walkStride: number;
  runStride: number;
  /** Cross-fade duration in seconds. */
  blendTime: number;
  /** How long `land` is held after a fall. */
  landTime: number;
  /** Airborne time before a drop counts as falling (ignores small steps). */
  fallDelay: number;
}

export function defaultLocomotionOptions(legLength: number): LocomotionOptions {
  return {
    walkSpeed: 4.5,
    runSpeed: 8,
    walkStride: legLength * 2.6,
    runStride: legLength * 3.8,
    blendTime: 0.15,
    landTime: 0.22,
    fallDelay: 0.12,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const STATE_INDEX: Readonly<Record<LocomotionState, number>> = { idle: 0, walk: 1, run: 2, jump: 3, fall: 4, land: 5 };

export class Locomotion {
  /** Current blend weight per state (sum 1), indexed like `LOCOMOTION_STATES`. */
  readonly weights = new Float32Array(LOCOMOTION_STATES.length);
  /** Gait phase in cycles, 0..1. */
  phase = 0;
  /** Seconds since the start, for idle breathing and the like. */
  time = 0;
  private airTime = 0;
  private airborneState: 'jump' | 'fall' | null = null;
  private landTimer = 0;
  private readonly target = new Float32Array(LOCOMOTION_STATES.length);

  constructor(readonly options: LocomotionOptions) {
    this.weights[STATE_INDEX.idle] = 1;
  }

  /** State with the largest weight. */
  get state(): LocomotionState {
    let best = 0;
    for (let i = 1; i < this.weights.length; i++) if (this.weights[i]! > this.weights[best]!) best = i;
    return LOCOMOTION_STATES[best]!;
  }

  weight(state: LocomotionState): number {
    return this.weights[STATE_INDEX[state]]!;
  }

  /** Combined weight of the airborne states (no foot grounding while in the air). */
  get airWeight(): number {
    return this.weights[STATE_INDEX.jump]! + this.weights[STATE_INDEX.fall]!;
  }

  update(input: LocomotionInput, dt: number): void {
    if (!(dt > 0)) return;
    const o = this.options;
    this.time += dt;
    this.target.fill(0);

    if (!input.grounded) {
      this.airTime += dt;
      this.landTimer = 0;
      if (input.verticalSpeed > 1) this.airborneState = 'jump';
      else if (this.airborneState === 'jump' && input.verticalSpeed < -1) this.airborneState = 'fall';
      else if (this.airborneState === null && this.airTime > o.fallDelay) this.airborneState = 'fall';
    } else {
      if (this.airborneState !== null) this.landTimer = this.airborneState === 'fall' || this.airTime > 0.3 ? o.landTime : 0;
      this.airborneState = null;
      this.airTime = 0;
      this.landTimer = Math.max(0, this.landTimer - dt);
    }

    if (this.airborneState) {
      this.target[STATE_INDEX[this.airborneState]] = 1;
    } else {
      const moving = smoothstep(0.15, Math.min(1.5, o.walkSpeed * 0.5), input.speed);
      const running = smoothstep(o.walkSpeed, o.runSpeed, input.speed);
      // A landing is cut short when the character keeps moving.
      const land = this.landTimer > 0 ? 1 - 0.6 * moving : 0;
      const ground = 1 - land;
      this.target[STATE_INDEX.idle] = ground * (1 - moving);
      this.target[STATE_INDEX.walk] = ground * moving * (1 - running);
      this.target[STATE_INDEX.run] = ground * moving * running;
      this.target[STATE_INDEX.land] = land;
      const stride = o.walkStride + (o.runStride - o.walkStride) * running;
      this.phase = (this.phase + (input.speed * dt) / stride) % 1;
    }

    // Move every weight toward its target at the cross-fade rate, then renormalize.
    const step = dt / o.blendTime;
    let sum = 0;
    for (let i = 0; i < this.weights.length; i++) {
      const w = this.weights[i]!;
      const t = this.target[i]!;
      const next = w < t ? Math.min(t, w + step) : Math.max(t, w - step);
      this.weights[i] = next;
      sum += next;
    }
    if (sum > 0) for (let i = 0; i < this.weights.length; i++) this.weights[i] = this.weights[i]! / sum;
  }
}
