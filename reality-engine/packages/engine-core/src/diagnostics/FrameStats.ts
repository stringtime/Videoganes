/** Rolling frame-time statistics over a fixed window of samples. */
export class FrameStats {
  private readonly samples: Float64Array;
  private count = 0;
  private cursor = 0;

  constructor(readonly capacity = 120) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`capacity must be an integer >= 1, got ${capacity}`);
    }
    this.samples = new Float64Array(capacity);
  }

  get sampleCount(): number {
    return this.count;
  }

  /** Record one frame duration in milliseconds. Invalid values are ignored. */
  push(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs < 0) return;
    this.samples[this.cursor] = frameMs;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  averageMs(): number {
    if (this.count === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.samples[i]!;
    return sum / this.count;
  }

  /** Percentile (0..100) of recorded frame times, nearest-rank method. */
  percentileMs(percentile: number): number {
    if (this.count === 0) return 0;
    const sorted = Array.from(this.samples.subarray(0, this.count)).sort((a, b) => a - b);
    const rank = Math.ceil((Math.min(Math.max(percentile, 0), 100) / 100) * sorted.length);
    return sorted[Math.max(0, rank - 1)]!;
  }

  fps(): number {
    const avg = this.averageMs();
    return avg > 0 ? 1000 / avg : 0;
  }

  reset(): void {
    this.count = 0;
    this.cursor = 0;
  }
}
