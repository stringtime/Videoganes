import { MELODY, SCORES, chordNotes, melodyStep, noteFreq, scaleNote, stepIntensity, type MusicTheme } from './musicMath.js';

const LOOKAHEAD = 0.25;

interface Ambience {
  output: GainNode;
  stop(): void;
}

/**
 * Procedural, adaptive soundtrack (WebAudio synthesis, no audio files).
 *
 * Layers per theme: reverb-drenched pads and a bass drone that follow a slow
 * chord progression, an arpeggio and drums that fade in with combat
 * intensity, and a theme ambience bed (insects and birds in the jungle, hum
 * and metal clanks in the bunker, wind and crickets in the camp).
 * Notes are scheduled slightly ahead on the audio clock, so frame hitches
 * never make the beat stumble.
 */
export class Music {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private theme: MusicTheme = 'menu';
  private ambience: Ambience | null = null;
  private intensity = 0;
  private step = 0;
  private nextTime = 0;
  private enabledFlag = true;
  /** Current degree of the lead melody's random walk, and steps until the next note may start. */
  private melodyIndex = 3;
  private leadBusy = 0;

  constructor(private readonly context: () => AudioContext | null) {}

  get enabled(): boolean {
    return this.enabledFlag;
  }

  /** Current smoothed combat intensity (0..1), exposed for tests and HUD. */
  get level(): number {
    return this.intensity;
  }

  get currentTheme(): MusicTheme {
    return this.theme;
  }

  setEnabled(on: boolean): void {
    this.enabledFlag = on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? 0.55 : 0, t, 0.3);
  }

  setTheme(theme: MusicTheme): void {
    if (theme === this.theme && (this.ambience || !this.ctx)) return;
    this.theme = theme;
    this.step = 0;
    if (!this.ctx) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.ambience?.stop();
    this.ambience = this.startAmbience(theme);
  }

  /** Call every frame with the target combat intensity (0..1). */
  update(dt: number, targetIntensity: number): void {
    if (!this.ctx) this.init();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.intensity = stepIntensity(this.intensity, targetIntensity, dt);
    if (!this.ambience) this.ambience = this.startAmbience(this.theme);
    this.ambientEvents(dt);
    const score = SCORES[this.theme];
    const stepDur = 60 / score.tempo / 4;
    // After a long stall (hidden tab), restart the pattern instead of catching up.
    if (this.nextTime < ctx.currentTime - 0.3) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.step++;
      this.nextTime += stepDur;
    }
  }

  private init(): void {
    const ctx = this.context();
    if (!ctx) return;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabledFlag ? 0.55 : 0;
    this.master.connect(ctx.destination);
    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 3.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverb.connect(wet).connect(this.master);
    const length = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.nextTime = ctx.currentTime + 0.1;
  }

  // ------------------------------------------------------------ score

  private playStep(step: number, t: number, stepDur: number): void {
    const score = SCORES[this.theme];
    const chordIndex = Math.floor(step / 32) % score.chords.length;
    const [root, quality] = score.chords[chordIndex]!;
    const notes = chordNotes(root, quality);
    const inBar = step % 16;
    const fight = score.combat ? this.intensity : 0;
    this.leadBusy--;

    // Harmony bed: pads and bass drone change every two bars.
    if (step % 32 === 0) {
      const length = stepDur * 32;
      const padLevel = this.theme === 'metal' ? 0.6 : 1;
      for (const n of notes) this.pad(noteFreq(n), t, length + 1.2, score.pad, score.cutoff + fight * 1600, padLevel);
      this.pad(noteFreq(notes[0] + 12), t, length + 1.2, 'triangle', score.cutoff * 2, 0.5);
      this.bass(noteFreq(root - 12), t, length);
    }

    switch (this.theme) {
      case 'jungle':
        this.jungle(step, inBar, t, stepDur, notes, fight);
        break;
      case 'metal':
        this.bunker(step, inBar, t, stepDur, notes, root, fight);
        break;
      case 'camp':
        this.camp(step, inBar, t, stepDur, notes, root, fight);
        break;
      default:
        // Menu and ending: sparse bells over the pads.
        if (inBar % 4 === 0 && Math.random() < 0.22) this.lead('bell', t, stepDur, 0.03);
    }
  }

  /** Jungle: marimba patterns, a breathy flute, hand drums and shakers when it gets hot. */
  private jungle(step: number, inBar: number, t: number, stepDur: number, notes: readonly number[], fight: number): void {
    const arp = fight > 0.35 ? [0, 2, 3, 6, 8, 10, 11, 14] : [0, 3, 6, 10];
    if (arp.includes(inBar)) {
      const n = notes[(step >> 1) % 3]! + 12 + (inBar > 8 ? 12 : 0);
      this.marimba(noteFreq(n), t, 0.03 + fight * 0.02);
    }
    if (fight < 0.6 && inBar % 4 === 0 && this.leadBusy <= 0 && Math.random() < 0.5) this.lead('flute', t, stepDur, 0.022 * (1 - fight));
    if (step % 2 === 1) this.shaker(t, 0.006 + fight * 0.02);
    if (fight > 0.3) {
      const amount = Math.min(1, (fight - 0.3) / 0.5);
      if (inBar === 0 || inBar === 8) this.kick(t, 0.26 * amount);
      const congas: Record<number, number> = { 3: 220, 6: 180, 7: 180, 11: 240, 14: 200, 15: 160 };
      const pitch = congas[inBar];
      if (pitch) this.tom(t, pitch, 0.13 * amount);
    }
  }

  /** Bunker: cold pulse bass, glassy bells, metallic hits; four-on-the-floor in a fight. */
  private bunker(step: number, inBar: number, t: number, stepDur: number, notes: readonly number[], root: number, fight: number): void {
    const pulse = fight > 0.4 ? 1 : 2;
    if (step % pulse === 0) {
      const octave = inBar % 8 === 6 ? 0 : -12;
      this.pluck(noteFreq(root + octave), t, stepDur * 1.8, 0.035 + fight * 0.025, 'square', 260 + fight * 500);
    }
    if (fight < 0.6 && inBar % 8 === 0 && this.leadBusy <= 0 && Math.random() < 0.4) this.lead('bell', t, stepDur, 0.022);
    if (inBar === 14 && Math.random() < 0.35 + fight * 0.4) this.clang(t, 0.05 + fight * 0.04);
    if (fight > 0.35) {
      const amount = Math.min(1, (fight - 0.35) / 0.45);
      if (inBar % 4 === 0) this.kick(t, 0.3 * amount);
      if (inBar === 4 || inBar === 12) this.clap(t, 0.11 * amount);
      if (step % 2 === 1) this.hat(t, 0.03 * amount);
      if (inBar === 6) this.clang(t, 0.05 * amount);
      // Rising arpeggio on top in the heat of the fight.
      if (fight > 0.6 && step % 2 === 0) {
        const n = notes[(step >> 1) % 3]! + 24;
        this.pluck(noteFreq(n), t, stepDur * 1.2, 0.014 * amount, 'square', 2400);
      }
    }
  }

  /** Camp at dusk: slow plucked arpeggios, a lonely horn, march snare and timpani in a fight. */
  private camp(step: number, inBar: number, t: number, stepDur: number, notes: readonly number[], root: number, fight: number): void {
    const every = fight > 0.35 ? 2 : 4;
    if (inBar % every === 0) {
      const order = [0, 1, 2, 1, 2, 0, 1, 2];
      const n = notes[order[(inBar / every) % order.length]!]! + 12;
      this.pluck(noteFreq(n), t, stepDur * 5, 0.03, 'triangle', 1300);
    }
    if (fight < 0.55 && (inBar === 0 || inBar === 8) && this.leadBusy <= 0 && Math.random() < 0.55) this.lead('horn', t, stepDur, 0.03 * (1 - fight * 0.6));
    if (step % 32 === 0 || (fight > 0.4 && inBar === 8)) this.timpani(t, noteFreq(root - 12), 0.2 + fight * 0.15);
    if (fight > 0.35) {
      const amount = Math.min(1, (fight - 0.35) / 0.45);
      const march: Record<number, number> = { 0: 1, 4: 1, 6: 0.4, 7: 0.5, 8: 1, 12: 1, 14: 0.4, 15: 0.6 };
      const accent = march[inBar];
      if (accent) this.snare(t, 0.1 * amount * accent);
      if (inBar === 0 || inBar === 10) this.kick(t, 0.24 * amount);
    }
  }

  /** Lead voice: the next note of the theme's melody random walk. */
  private lead(instrument: 'flute' | 'horn' | 'bell', t: number, stepDur: number, volume: number): void {
    const { root, scale } = MELODY[this.theme];
    this.melodyIndex = melodyStep(this.melodyIndex, scale.length, Math.random());
    const freq = noteFreq(scaleNote(root, scale, this.melodyIndex));
    const steps = instrument === 'horn' ? 8 : instrument === 'flute' ? 2 + Math.floor(Math.random() * 3) * 2 : 4;
    this.leadBusy = steps;
    const length = stepDur * steps;
    if (instrument === 'bell') this.bell(freq, t, volume);
    else if (instrument === 'flute') this.flute(freq, t, length, volume);
    else this.horn(freq, t, length, volume);
  }

  private flute(freq: number, t: number, length: number, volume: number): void {
    const ctx = this.ctx!;
    const osc = this.voice('sine', freq, t);
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 5.2;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(freq * 0.012, t + Math.min(0.4, length));
    vibrato.connect(depth).connect(osc.frequency);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.07);
    gain.gain.setValueAtTime(volume, t + length * 0.7);
    gain.gain.linearRampToValueAtTime(0, t + length + 0.15);
    osc.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    // Breath noise at the attack.
    this.noiseHit(t, volume * 0.6, 0.12, 'bandpass', freq * 2, 2);
    for (const node of [osc, vibrato]) {
      node.start(t);
      node.stop(t + length + 0.2);
    }
  }

  private horn(freq: number, t: number, length: number, volume: number): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(400, t);
    filter.frequency.linearRampToValueAtTime(1400, t + 0.35);
    filter.frequency.linearRampToValueAtTime(800, t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.3);
    gain.gain.setValueAtTime(volume, t + length * 0.75);
    gain.gain.linearRampToValueAtTime(0, t + length + 0.4);
    filter.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    for (const cents of [-5, 5]) {
      const osc = this.voice('sawtooth', freq, t);
      osc.detune.value = cents;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + length + 0.45);
    }
  }

  private marimba(freq: number, t: number, volume: number): void {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    for (const [ratio, level] of [[1, 1], [4, 0.25]] as const) {
      const osc = this.voice('sine', freq * ratio, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(level, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (ratio > 1 ? 0.08 : 0.45));
      osc.connect(g).connect(gain);
      osc.start(t);
      osc.stop(t + 0.5);
    }
  }

  private timpani(t: number, freq: number, volume: number): void {
    const ctx = this.ctx!;
    const osc = this.voice('sine', freq * 1.5, t);
    osc.frequency.exponentialRampToValueAtTime(freq, t + 0.15);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    osc.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    osc.start(t);
    osc.stop(t + 1.7);
    this.noiseHit(t, volume * 0.25, 0.08, 'lowpass', 600, 1);
  }

  private clang(t: number, volume: number): void {
    this.noiseHit(t, volume, 0.7, 'bandpass', 900 + Math.random() * 700, 18);
    this.noiseHit(t, volume * 0.7, 0.5, 'bandpass', 2700 + Math.random() * 600, 24);
  }

  private clap(t: number, volume: number): void {
    for (let k = 0; k < 3; k++) this.noiseHit(t + k * 0.012, volume, 0.12, 'bandpass', 1300, 1.2, k === 2);
  }

  private shaker(t: number, volume: number): void {
    this.noiseHit(t, volume, 0.06, 'highpass', 5500, 0.8, false);
  }

  private voice(type: OscillatorType, freq: number, t: number): OscillatorNode {
    const osc = this.ctx!.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    return osc;
  }

  private pad(freq: number, t: number, length: number, type: OscillatorType, cutoff: number, level = 1): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    const peak = 0.028 * level;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + 1.4);
    gain.gain.setValueAtTime(peak, t + length - 1.4);
    gain.gain.linearRampToValueAtTime(0, t + length);
    filter.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    for (const cents of [-7, 7]) {
      const osc = this.voice(type, freq, t);
      osc.detune.value = cents;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + length + 0.05);
    }
  }

  private bass(freq: number, t: number, length: number): void {
    const ctx = this.ctx!;
    const osc = this.voice('triangle', freq, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.07, t + 0.8);
    gain.gain.setValueAtTime(0.07, t + length - 0.6);
    gain.gain.linearRampToValueAtTime(0, t + length + 0.4);
    osc.connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + length + 0.5);
  }

  private bell(freq: number, t: number, volume: number): void {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    gain.connect(this.reverb);
    gain.connect(this.bus);
    for (const [ratio, level] of [[1, 1], [2.76, 0.3]] as const) {
      const osc = this.voice('sine', freq * ratio, t);
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(gain);
      osc.start(t);
      osc.stop(t + 2.5);
    }
  }

  private pluck(freq: number, t: number, length: number, volume: number, type: OscillatorType, cutoff = 1800): void {
    const ctx = this.ctx!;
    const osc = this.voice(type, freq, t);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff * 2, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.4), t + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(filter).connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  private kick(t: number, volume: number): void {
    const ctx = this.ctx!;
    const osc = this.voice('sine', 120, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(this.bus);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private tom(t: number, freq: number, volume: number): void {
    const ctx = this.ctx!;
    const osc = this.voice('sine', freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(gain);
    gain.connect(this.bus);
    gain.connect(this.reverb);
    osc.start(t);
    osc.stop(t + 0.27);
  }

  private noiseHit(t: number, volume: number, length: number, type: BiquadFilterType, freq: number, q = 1, reverb = true): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    source.connect(filter).connect(gain);
    gain.connect(this.bus);
    if (reverb) gain.connect(this.reverb);
    source.start(t, Math.random() * 1.5);
    source.stop(t + length + 0.02);
  }

  private snare(t: number, volume: number): void {
    this.noiseHit(t, volume, 0.18, 'bandpass', this.theme === 'metal' ? 2600 : 1800, 0.8);
  }

  private hat(t: number, volume: number): void {
    this.noiseHit(t, volume, 0.05, 'highpass', 7000, 0.7, false);
  }

  // ------------------------------------------------------------ ambience

  private loopNoise(filterType: BiquadFilterType, freq: number, q: number, level: number): { source: AudioBufferSourceNode; gain: GainNode } {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(filter).connect(gain);
    source.start();
    return { source, gain };
  }

  private lfo(target: AudioParam, rate: number, depth: number): OscillatorNode {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.value = rate;
    const amount = ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount).connect(target);
    osc.start();
    return osc;
  }

  private startAmbience(theme: MusicTheme): Ambience | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const output = ctx.createGain();
    output.gain.setValueAtTime(0, ctx.currentTime);
    output.gain.linearRampToValueAtTime(1, ctx.currentTime + 2);
    output.connect(this.master);
    const sources: AudioScheduledSourceNode[] = [];
    if (theme === 'jungle') {
      const insects = this.loopNoise('bandpass', 5200, 6, 0.05);
      sources.push(insects.source, this.lfo(insects.gain.gain, 0.23, 0.03));
      insects.gain.connect(output);
      const leaves = this.loopNoise('lowpass', 900, 0.5, 0.025);
      leaves.gain.connect(output);
      sources.push(leaves.source);
    } else if (theme === 'metal') {
      for (const [f, level] of [[55, 0.05], [110, 0.018], [165, 0.008]] as const) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = level;
        osc.connect(g).connect(output);
        osc.start();
        sources.push(osc);
      }
      const air = this.loopNoise('lowpass', 300, 0.7, 0.035);
      air.gain.connect(output);
      sources.push(air.source);
    } else {
      const wind = this.loopNoise('lowpass', theme === 'camp' ? 500 : 380, 0.8, 0.05);
      sources.push(wind.source, this.lfo(wind.gain.gain, 0.09, 0.035));
      wind.gain.connect(output);
    }
    return {
      output,
      stop: () => {
        const t = ctx.currentTime;
        output.gain.cancelScheduledValues(t);
        output.gain.setValueAtTime(output.gain.value, t);
        output.gain.linearRampToValueAtTime(0, t + 1.5);
        for (const s of sources) s.stop(t + 1.6);
        setTimeout(() => output.disconnect(), 1800);
      },
    };
  }

  /** Random one-shots on top of the ambience bed. */
  private ambientEvents(dt: number): void {
    const ctx = this.ctx!;
    const out = this.ambience?.output;
    if (!out) return;
    const t = ctx.currentTime + 0.05;
    if (this.theme === 'jungle' && Math.random() < dt * 0.35) {
      // Bird: two or three quick upward chirps.
      const base = 1800 + Math.random() * 1400;
      const n = 2 + Math.floor(Math.random() * 2);
      for (let k = 0; k < n; k++) {
        const s = t + k * 0.13;
        const osc = this.voice('sine', base, s);
        osc.frequency.exponentialRampToValueAtTime(base * 1.6, s + 0.08);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(0.025, s + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.1);
        osc.connect(g);
        g.connect(out);
        g.connect(this.reverb);
        osc.start(s);
        osc.stop(s + 0.12);
      }
    } else if (this.theme === 'metal' && Math.random() < dt * 0.1) {
      // Distant metallic clank echoing through the corridors.
      this.noiseHit(t, 0.08, 0.5, 'bandpass', 600 + Math.random() * 900, 12);
    } else if (this.theme === 'camp' && Math.random() < dt * 0.6) {
      // Cricket: a short burst of pulses.
      for (let k = 0; k < 4; k++) {
        const s = t + k * 0.035;
        const osc = this.voice('sine', 4400 + Math.random() * 200, s);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.008, s);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.025);
        osc.connect(g).connect(out);
        osc.start(s);
        osc.stop(s + 0.03);
      }
    }
  }

  dispose(): void {
    this.ambience?.stop();
    this.ambience = null;
  }
}

/** Synthetic room impulse: decaying stereo noise. */
function impulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}
