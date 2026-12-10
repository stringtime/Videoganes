import { lerpAngle } from '@reality/engine-core';

/**
 * Timestamped states of one remote object (server time in seconds), read
 * back at any time in between: remote characters are drawn a little in
 * the past, between two states the server really sent, so they move
 * smoothly although patches arrive only 20 times a second and unevenly.
 * Before the first and after the last state the nearest one is held (no
 * extrapolation).
 */
export class SnapshotBuffer<T> {
  private readonly times: number[] = [];
  private readonly values: T[] = [];

  constructor(
    private readonly lerp: (a: T, b: T, t: number) => T,
    /** States older than this (s) behind the newest one are dropped. */
    private readonly keepSeconds = 1,
  ) {}

  get size(): number {
    return this.times.length;
  }

  get newestTime(): number | undefined {
    return this.times[this.times.length - 1];
  }

  /** Add a state; ignored unless newer than the newest one. */
  push(time: number, value: T): void {
    const newest = this.newestTime;
    if (newest !== undefined && !(time > newest)) return;
    this.times.push(time);
    this.values.push(value);
    while (this.times.length > 2 && this.times[1]! < time - this.keepSeconds) {
      this.times.shift();
      this.values.shift();
    }
  }

  sample(time: number): T | undefined {
    const n = this.times.length;
    if (n === 0) return undefined;
    if (!(time > this.times[0]!)) return this.values[0];
    if (time >= this.times[n - 1]!) return this.values[n - 1];
    let i = n - 1;
    while (this.times[i - 1]! > time) i--;
    const t0 = this.times[i - 1]!;
    const t1 = this.times[i]!;
    return this.lerp(this.values[i - 1]!, this.values[i]!, (time - t0) / (t1 - t0));
  }
}

/** A remote character's drawn state. */
export interface CharacterSample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Horizontal speed (m/s), vertical speed (m/s) and ground contact: drive the animation. */
  speed: number;
  vy: number;
  grounded: boolean;
}

export function lerpCharacter(a: CharacterSample, b: CharacterSample, t: number): CharacterSample {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: lerpAngle(a.yaw, b.yaw, t),
    speed: a.speed + (b.speed - a.speed) * t,
    vy: a.vy + (b.vy - a.vy) * t,
    grounded: t < 0.5 ? a.grounded : b.grounded,
  };
}

/**
 * Estimate of the server's clock from state arrivals: each patch carries
 * the server time it was taken at. The smallest seen (arrival − server
 * time) is the offset with the least network delay; later arrivals do not
 * pull the estimate back, slowly rising samples (clock drift) do.
 */
export class ServerClock {
  private offset: number | null = null;

  constructor(private readonly drift = 0.02) {}

  observe(serverTime: number, localTime: number): void {
    const sample = localTime - serverTime;
    if (this.offset === null || sample < this.offset) this.offset = sample;
    else this.offset += (sample - this.offset) * this.drift;
  }

  get synced(): boolean {
    return this.offset !== null;
  }

  /** Estimated server time at `localTime` (NaN before the first observation). */
  now(localTime: number): number {
    return this.offset === null ? Number.NaN : localTime - this.offset;
  }
}
