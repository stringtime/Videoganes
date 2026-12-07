/**
 * Fixed-timestep accumulator ("Fix Your Timestep").
 *
 * The simulation always advances in identical steps, independent of the
 * display refresh rate. This keeps game logic deterministic and identical
 * between browser client and (future) authoritative server.
 */

export interface FixedStepOptions {
  /** Duration of one simulation step in seconds. Default: 1/60. */
  stepSeconds?: number;
  /** Upper bound of steps per advance() call to avoid a spiral of death. Default: 5. */
  maxStepsPerAdvance?: number;
}

export interface FixedStepResult {
  /** Number of simulation steps to run now. */
  steps: number;
  /** Interpolation factor in [0, 1) between the previous and current step. */
  alpha: number;
  /** Seconds of real time that were discarded because the frame was too long. */
  droppedSeconds: number;
}

export class FixedStepClock {
  readonly stepSeconds: number;
  readonly maxStepsPerAdvance: number;
  private accumulator = 0;
  private totalSteps = 0;

  constructor(options: FixedStepOptions = {}) {
    const step = options.stepSeconds ?? 1 / 60;
    const maxSteps = options.maxStepsPerAdvance ?? 5;
    if (!(step > 0) || !Number.isFinite(step)) {
      throw new RangeError(`stepSeconds must be a positive finite number, got ${step}`);
    }
    if (!Number.isInteger(maxSteps) || maxSteps < 1) {
      throw new RangeError(`maxStepsPerAdvance must be an integer >= 1, got ${maxSteps}`);
    }
    this.stepSeconds = step;
    this.maxStepsPerAdvance = maxSteps;
  }

  /** Total number of steps produced since creation (the simulation tick). */
  get tick(): number {
    return this.totalSteps;
  }

  advance(deltaSeconds: number): FixedStepResult {
    const delta = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
    this.accumulator += delta;

    let steps = Math.floor(this.accumulator / this.stepSeconds + 1e-9);
    let droppedSeconds = 0;
    if (steps > this.maxStepsPerAdvance) {
      droppedSeconds = (steps - this.maxStepsPerAdvance) * this.stepSeconds;
      steps = this.maxStepsPerAdvance;
    }
    this.accumulator = Math.max(0, this.accumulator - steps * this.stepSeconds - droppedSeconds);
    this.totalSteps += steps;

    const alpha = Math.min(this.accumulator / this.stepSeconds, 1 - Number.EPSILON);
    return { steps, alpha, droppedSeconds };
  }

  reset(): void {
    this.accumulator = 0;
  }
}
