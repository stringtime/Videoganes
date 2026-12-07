import { World } from './ecs/World.js';
import { EventBus } from './events/EventBus.js';
import { FixedStepClock, type FixedStepOptions } from './loop/FixedStepClock.js';

/** Context handed to systems on every invocation. */
export interface StepContext {
  readonly world: World;
  /** Seconds per step for fixed systems, real frame seconds for frame systems. */
  readonly dt: number;
  /** Fixed simulation tick counter. */
  readonly tick: number;
  /** Interpolation factor between previous and current simulation state (frame systems only). */
  readonly alpha: number;
}

export interface System {
  readonly name: string;
  update(ctx: StepContext): void;
}

export interface CoreEvents extends Record<string, unknown> {
  'frame:dropped-time': { seconds: number };
}

export interface CoreEngineOptions extends FixedStepOptions {
  world?: World;
}

/**
 * The renderer-independent heart of REALITY ENGINE.
 *
 * - `fixed` systems run in deterministic simulation steps (gameplay, movement).
 *   The same systems can later run on the authoritative game server.
 * - `frame` systems run once per rendered frame (render sync, camera, UI) and
 *   receive the interpolation factor.
 *
 * Any host (browser render loop, Node server tick, unit test) drives the core
 * by calling `advance(seconds)`.
 */
export class CoreEngine {
  readonly world: World;
  readonly events = new EventBus<CoreEvents>();
  readonly clock: FixedStepClock;
  private readonly fixedSystems: System[] = [];
  private readonly frameSystems: System[] = [];

  constructor(options: CoreEngineOptions = {}) {
    this.world = options.world ?? new World();
    this.clock = new FixedStepClock(options);
  }

  addFixedSystem(system: System): this {
    this.fixedSystems.push(system);
    return this;
  }

  addFrameSystem(system: System): this {
    this.frameSystems.push(system);
    return this;
  }

  get systemNames(): { fixed: string[]; frame: string[] } {
    return {
      fixed: this.fixedSystems.map((s) => s.name),
      frame: this.frameSystems.map((s) => s.name),
    };
  }

  /** Advance by real elapsed time. Returns the number of fixed steps executed. */
  advance(frameSeconds: number): number {
    const { steps, alpha, droppedSeconds } = this.clock.advance(frameSeconds);
    if (droppedSeconds > 0) this.events.emit('frame:dropped-time', { seconds: droppedSeconds });

    const dt = this.clock.stepSeconds;
    const firstTick = this.clock.tick - steps;
    for (let i = 0; i < steps; i++) {
      const ctx: StepContext = { world: this.world, dt, tick: firstTick + i + 1, alpha: 0 };
      for (const system of this.fixedSystems) system.update(ctx);
    }

    const frameCtx: StepContext = {
      world: this.world,
      dt: Number.isFinite(frameSeconds) && frameSeconds > 0 ? frameSeconds : 0,
      tick: this.clock.tick,
      alpha,
    };
    for (const system of this.frameSystems) system.update(frameCtx);
    return steps;
  }
}
