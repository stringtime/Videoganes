/**
 * Tiny synthesized sound effects (WebAudio, no assets). The context is
 * created on the first user gesture; everything is silent before that.
 * Volume falls off with distance to the listener; at most a few voices
 * start per frame so heavy fire fights do not clip.
 */
/** A laser shot: a fast downward pitch sweep with FM "zap" and a short click. */
export interface LaserProfile {
  type: OscillatorType;
  /** Start and end frequency of the sweep in Hz. */
  from: number;
  to: number;
  duration: number;
  volume: number;
  /** Frequency-modulation ratio and depth (0 = off) for the electric buzz. */
  fmRatio: number;
  fmDepth: number;
  /** Extra detuned layers (shotgun-like weapons). */
  layers: number;
  /** Low-pass cutoff; darker for enemy weapons. */
  cutoff: number;
}

export type LaserKind = 'player' | 'kessel' | 'funke' | 'nadel' | 'trooper' | 'turret' | 'brute';

export const LASERS: Readonly<Record<LaserKind, LaserProfile>> = {
  // Bright, snappy rifle "pew".
  player: { type: 'sawtooth', from: 1900, to: 210, duration: 0.13, volume: 0.05, fmRatio: 2.01, fmDepth: 380, layers: 1, cutoff: 6000 },
  kessel: { type: 'sawtooth', from: 1500, to: 170, duration: 0.14, volume: 0.035, fmRatio: 1.5, fmDepth: 300, layers: 1, cutoff: 4500 },
  funke: { type: 'square', from: 2300, to: 320, duration: 0.1, volume: 0.03, fmRatio: 3, fmDepth: 250, layers: 1, cutoff: 5500 },
  // Sniper: long, deep "tshoooom".
  nadel: { type: 'sawtooth', from: 3200, to: 70, duration: 0.42, volume: 0.06, fmRatio: 0.5, fmDepth: 600, layers: 2, cutoff: 7000 },
  // Enemies: lower and nastier, easy to tell apart from friendly fire.
  trooper: { type: 'square', from: 820, to: 110, duration: 0.16, volume: 0.035, fmRatio: 1.41, fmDepth: 220, layers: 1, cutoff: 2600 },
  turret: { type: 'square', from: 1200, to: 300, duration: 0.06, volume: 0.025, fmRatio: 2.5, fmDepth: 180, layers: 1, cutoff: 3200 },
  brute: { type: 'sawtooth', from: 600, to: 60, duration: 0.3, volume: 0.05, fmRatio: 0.7, fmDepth: 260, layers: 3, cutoff: 1800 },
};

export class Sfx {
  private context: AudioContext | null = null;
  private readonly noiseBuffers = new Map<number, AudioBuffer>();
  private voicesThisFrame = 0;
  listenerX = 0;
  listenerZ = 0;
  muted = false;

  /** Call from a user gesture (click/keydown). */
  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext();
    } catch {
      this.context = null;
    }
  }

  /** The shared context (null until the first user gesture); music plays through it too. */
  get audioContext(): AudioContext | null {
    return this.context;
  }

  beginFrame(): void {
    this.voicesThisFrame = 0;
  }

  private gainAt(volume: number, x?: number, z?: number): number {
    if (x === undefined || z === undefined) return volume;
    const d = Math.hypot(x - this.listenerX, z - this.listenerZ);
    return volume * Math.max(0, Math.min(1, 1 - d / 45));
  }

  tone(frequency: number, duration: number, type: OscillatorType, volume = 0.035, x?: number, z?: number): void {
    const ctx = this.context;
    if (!ctx || this.muted || this.voicesThisFrame > 5) return;
    const v = this.gainAt(volume, x, z);
    if (v < 0.002) return;
    this.voicesThisFrame++;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, frequency * 0.5), t + duration);
    gain.gain.setValueAtTime(v, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  laser(kind: LaserKind, x?: number, z?: number): void {
    const ctx = this.context;
    if (!ctx || this.muted || this.voicesThisFrame > 6) return;
    const p = LASERS[kind];
    const v = this.gainAt(p.volume, x, z);
    if (v < 0.002) return;
    this.voicesThisFrame++;
    const t = ctx.currentTime;
    const end = t + p.duration;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(p.cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(200, p.cutoff * 0.25), end);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(v, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    filter.connect(gain).connect(ctx.destination);
    for (let layer = 0; layer < p.layers; layer++) {
      const detune = 1 + (layer - (p.layers - 1) / 2) * 0.035 + (Math.random() - 0.5) * 0.02;
      const osc = ctx.createOscillator();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.from * detune, t);
      osc.frequency.exponentialRampToValueAtTime(p.to * detune, end);
      if (p.fmDepth > 0) {
        const mod = ctx.createOscillator();
        const depth = ctx.createGain();
        mod.frequency.setValueAtTime(p.from * p.fmRatio, t);
        mod.frequency.exponentialRampToValueAtTime(Math.max(20, p.to * p.fmRatio), end);
        depth.gain.setValueAtTime(p.fmDepth, t);
        depth.gain.exponentialRampToValueAtTime(1, end);
        mod.connect(depth).connect(osc.frequency);
        mod.start(t);
        mod.stop(end + 0.02);
      }
      osc.connect(filter);
      osc.start(t);
      osc.stop(end + 0.02);
    }
    // Short noise click for the discharge.
    this.noise(0.03, v * 0.5, x, z);
  }

  noise(duration: number, volume: number, x?: number, z?: number): void {
    const ctx = this.context;
    if (!ctx || this.muted) return;
    const v = this.gainAt(volume, x, z);
    if (v < 0.002) return;
    const key = Math.round(duration * 20);
    let buffer = this.noiseBuffers.get(key);
    if (!buffer) {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
      this.noiseBuffers.set(key, buffer);
    }
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = v;
    source.connect(gain).connect(ctx.destination);
    source.start();
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
  }
}
