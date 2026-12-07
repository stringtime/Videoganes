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
