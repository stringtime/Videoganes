export interface WorldClockOptions {
  /** Time of day at start, in hours [0, 24). Default 10. */
  startHours?: number;
  /** Real (simulated) seconds for one full day at time scale 1. Default 1440 (1 game hour = 1 minute). */
  dayLengthSeconds?: number;
}

const HOURS_PER_DAY = 24;

/**
 * In-game time of day, advanced by the fixed simulation step – deterministic
 * for a tick count, so a server can own it and clients can follow. `timeScale`
 * speeds it up (fast-forward) or stops it (0).
 */
export class WorldClock {
  readonly dayLengthSeconds: number;
  timeScale = 1;
  private totalHours: number;

  constructor(options: WorldClockOptions = {}) {
    const start = options.startHours ?? 10;
    if (!Number.isFinite(start)) throw new RangeError(`startHours must be finite, got ${start}`);
    this.dayLengthSeconds = options.dayLengthSeconds ?? 1440;
    if (!(this.dayLengthSeconds > 0)) throw new RangeError(`dayLengthSeconds must be > 0, got ${this.dayLengthSeconds}`);
    this.totalHours = ((start % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY;
  }

  /** Advance by simulated seconds (× timeScale). */
  advance(seconds: number): void {
    if (!(seconds >= 0)) return;
    this.totalHours += (seconds * this.timeScale * HOURS_PER_DAY) / this.dayLengthSeconds;
  }

  /** Time of day in hours [0, 24). */
  get hours(): number {
    return this.totalHours % HOURS_PER_DAY;
  }

  /** Days completed since the start of day 0. */
  get day(): number {
    return Math.floor(this.totalHours / HOURS_PER_DAY);
  }

  /** Jump to a time of day (keeps the day count). */
  setHours(hours: number): void {
    if (!Number.isFinite(hours)) return;
    this.totalHours = this.day * HOURS_PER_DAY + (((hours % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY);
  }

  /** "HH:MM". */
  format(): string {
    const minutes = Math.floor(this.hours * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
}
