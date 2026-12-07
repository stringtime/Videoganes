/**
 * A laser shot, built in layers so it hits like a real weapon:
 * a distorted downward pitch sweep with FM buzz (the "laser"), a low body
 * thump, a noise crack for the muzzle report and an echo tail.
 */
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
  /** Low thump under the shot (0..1.5): weight and punch. */
  body: number;
  /** Noise crack of the report (0..1.5). */
  crack: number;
  /** Overdrive of the sweep (0 = clean, 1 = heavy). */
  drive: number;
}

export type LaserKind = 'player' | 'kessel' | 'funke' | 'nadel' | 'trooper' | 'turret' | 'brute';

export const LASERS: Readonly<Record<LaserKind, LaserProfile>> = {
  // Heavy, punchy assault rifle.
  player: { type: 'sawtooth', from: 1600, to: 140, duration: 0.17, volume: 0.075, fmRatio: 2.01, fmDepth: 420, layers: 2, cutoff: 5200, body: 1.2, crack: 1, drive: 0.7 },
  kessel: { type: 'sawtooth', from: 1300, to: 120, duration: 0.18, volume: 0.05, fmRatio: 1.5, fmDepth: 340, layers: 2, cutoff: 4200, body: 1.1, crack: 0.9, drive: 0.7 },
  funke: { type: 'square', from: 2000, to: 240, duration: 0.13, volume: 0.04, fmRatio: 3, fmDepth: 280, layers: 1, cutoff: 5000, body: 0.8, crack: 0.8, drive: 0.5 },
  // Sniper: a thunderclap with a long, deep tail.
  nadel: { type: 'sawtooth', from: 2800, to: 55, duration: 0.5, volume: 0.075, fmRatio: 0.5, fmDepth: 650, layers: 2, cutoff: 6500, body: 1.5, crack: 1.5, drive: 0.9 },
  // Enemies: lower and nastier, easy to tell apart from friendly fire.
  trooper: { type: 'square', from: 760, to: 90, duration: 0.2, volume: 0.045, fmRatio: 1.41, fmDepth: 240, layers: 1, cutoff: 2400, body: 1, crack: 0.8, drive: 0.8 },
  turret: { type: 'square', from: 1100, to: 220, duration: 0.08, volume: 0.035, fmRatio: 2.5, fmDepth: 200, layers: 1, cutoff: 3000, body: 0.9, crack: 0.9, drive: 0.6 },
  brute: { type: 'sawtooth', from: 520, to: 45, duration: 0.35, volume: 0.06, fmRatio: 0.7, fmDepth: 280, layers: 3, cutoff: 1700, body: 1.5, crack: 1.3, drive: 1 },
};

/**
 * Tiny synthesized sound effects (WebAudio, no assets). The context is
 * created on the first user gesture; everything is silent before that.
 * Volume falls off with distance to the listener; at most a few voices
 * start per frame so heavy fire fights do not clip.
 */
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
    const out = this.weaponBus(ctx);
    // Far shots lose their highs and crack, like real gunfire over distance.
    const near = x === undefined || z === undefined ? 1 : Math.max(0.2, 1 - Math.hypot(x - this.listenerX, z - this.listenerZ) / 45);
    const t = ctx.currentTime;
    const end = t + p.duration;

    // 1) The laser sweep, overdriven for grit.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(p.cutoff * (0.4 + near * 0.6), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(200, p.cutoff * 0.2), end);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.driveCurve(p.drive);
    shaper.oversample = '2x';
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(v, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(v * 0.35, t + p.duration * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    shaper.connect(filter).connect(gain).connect(out);
    for (let layer = 0; layer < p.layers; layer++) {
      const detune = 1 + (layer - (p.layers - 1) / 2) * 0.04 + (Math.random() - 0.5) * 0.02;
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
      osc.connect(shaper);
      osc.start(t);
      osc.stop(end + 0.02);
    }

    // 2) Body: a low sine thump that gives the shot weight.
    if (p.body > 0) {
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(150, t);
      thump.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      const g = ctx.createGain();
      g.gain.setValueAtTime(v * 1.6 * p.body, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      thump.connect(g).connect(out);
      thump.start(t);
      thump.stop(t + 0.22);
    }

    // 3) Crack: the bright noise report of the discharge.
    if (p.crack > 0) {
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer(ctx, 0.12);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1400 + near * 1800;
      band.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(v * 1.4 * p.crack * (0.4 + near * 0.6), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      source.connect(band).connect(g).connect(out);
      source.start(t);
    }
  }

  private weapons: { input: GainNode; context: AudioContext } | null = null;
  private readonly curves = new Map<number, Float32Array<ArrayBuffer>>();

  /**
   * Shared output for weapon fire: a gentle compressor glues rapid fire together
   * and a short filtered echo gives every shot a battlefield tail.
   */
  private weaponBus(ctx: AudioContext): GainNode {
    if (this.weapons?.context === ctx) return this.weapons.input;
    const input = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    input.connect(comp).connect(ctx.destination);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.14;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1300;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    input.connect(delay);
    delay.connect(tone).connect(feedback).connect(delay);
    tone.connect(wet).connect(comp);
    this.weapons = { input, context: ctx };
    return input;
  }

  private driveCurve(drive: number): Float32Array<ArrayBuffer> {
    const key = Math.round(drive * 10);
    let curve = this.curves.get(key);
    if (!curve) {
      const k = 1 + key * 4;
      curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(k * x) / Math.tanh(k);
      }
      this.curves.set(key, curve);
    }
    return curve;
  }

  private noiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
    const key = Math.round(duration * 20);
    let buffer = this.noiseBuffers.get(key);
    if (!buffer) {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
      this.noiseBuffers.set(key, buffer);
    }
    return buffer;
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
