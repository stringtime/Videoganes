import type { AbstractEngine } from './babylon.js';

/** The parts of Babylon's query extensions used here (WebGPU timestamp queries, WebGL timer queries). */
interface TimerQueryEngine {
  getCaps(): { timerQuery?: unknown };
  captureGPUFrameTime?(value: boolean): void;
  getGPUFrameTimeCounter?(): { lastSecAverage: number };
}

/**
 * GPU time per frame, measured by the GPU itself. Unlike the time between
 * frames it is not rounded up to the display refresh (16.7 ms at 60 Hz), so it
 * shows how far a tier is above or below budget. Needs WebGPU "timestamp-query"
 * or WebGL EXT_disjoint_timer_query_webgl2; otherwise `averageMs` is null.
 */
export class GpuTimer {
  private constructor(private readonly engine: TimerQueryEngine | null) {}

  static attach(engine: AbstractEngine): GpuTimer {
    const e = engine as unknown as TimerQueryEngine;
    if (!e.getCaps().timerQuery || !e.captureGPUFrameTime || !e.getGPUFrameTimeCounter) return new GpuTimer(null);
    e.captureGPUFrameTime(true);
    return new GpuTimer(e);
  }

  get supported(): boolean {
    return this.engine !== null;
  }

  /** Average GPU time per frame over the last full second, in ms; null if unsupported or not measured yet. */
  get averageMs(): number | null {
    const ns = this.engine?.getGPUFrameTimeCounter?.().lastSecAverage ?? 0;
    return ns > 0 ? ns / 1e6 : null;
  }
}
