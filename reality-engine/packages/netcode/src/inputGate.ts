/**
 * Server-side limit on how fast a player's commands are applied: each
 * simulation step earns one credit (up to `burst`), each applied command
 * costs one. A client therefore cannot move faster than real time by
 * sending more commands (speed hack); after a network hiccup it may catch
 * up a backlog of up to `burst` steps at once.
 */
export class InputGate {
  private credit: number;

  constructor(readonly burst = 30) {
    if (!(burst >= 1)) throw new RangeError(`burst must be ≥ 1, got ${burst}`);
    this.credit = burst;
  }

  /** One simulation step has passed. */
  tick(): void {
    this.credit = Math.min(this.burst, this.credit + 1);
  }

  /** Spend one credit if there is one. */
  take(): boolean {
    if (this.credit < 1) return false;
    this.credit -= 1;
    return true;
  }

  get available(): number {
    return this.credit;
  }
}

/**
 * Queue of a player's pending commands on the server. Commands arrive in
 * batches; each step the server applies as many as the gate allows.
 */
export class CommandQueue<T extends { seq: number }> {
  private readonly items: T[] = [];
  /** Seq of the newest command accepted into the queue. */
  lastQueued: number;
  /** Seq of the newest command applied (what the server acknowledges). */
  lastApplied: number;

  constructor(
    startSeq = 0,
    readonly capacity = 120,
  ) {
    this.lastQueued = startSeq;
    this.lastApplied = startSeq;
  }

  /** Accept commands with seq above everything queued so far; drops the oldest beyond capacity. */
  push(commands: readonly T[]): void {
    for (const c of commands) {
      if (c.seq <= this.lastQueued) continue;
      this.items.push(c);
      this.lastQueued = c.seq;
    }
    while (this.items.length > this.capacity) this.items.shift();
  }

  /** Next command to apply (marks it applied), or undefined. */
  next(): T | undefined {
    const c = this.items.shift();
    if (c) this.lastApplied = c.seq;
    return c;
  }

  get length(): number {
    return this.items.length;
  }
}
