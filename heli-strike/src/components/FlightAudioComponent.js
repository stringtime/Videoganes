// FlightAudioComponent
// Procedural WebAudio sound.
//  - Main rotor: a pre-synthesised loop of 8 revolutions (4 blades each) with
//    per-blade variation. One buffer holds the low pressure "thump", one the
//    brighter blade slap, one the tail-rotor buzz. They play in sync and are
//    pitched with rotor RPM, so spool-up and droop sound natural.
//  - Turbines: broadband filtered noise (roar + hiss), no pure tones. A faint,
//    wobbling compressor whine is only heard from outside (the helmet blocks it).
//  - Wind, rain, weapons, impacts.
//  - Warnings: soft sine tones; the caution chime sounds twice and then stays
//    quiet while the light keeps flashing.
const MAIN_HZ = 4.82;   // main rotor revolutions per second at 100 % NR
const REVS = 8;         // revolutions in the loop
const TAIL_PASSES = 155; // tail-rotor blade passes in the loop (~93 Hz at 100 %)

export class FlightAudioComponent {
  constructor() {
    this.ctx = null; this.enabled = false;
    this.vol = { master: 0.8, engine: 0.8, effects: 0.9, warnings: 0.8, radio: 0.8 };
    this.interior = true;
    this.tones = {};
  }

  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.out = c.createGain(); this.out.gain.value = this.vol.master;
    // gentle limiter so explosions over the rotor don't clip
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.out.connect(comp).connect(c.destination);
    // interior: helmet + cabin take away the highs
    this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 1300; this.cabin.Q.value = 0.5;
    this.cabin.connect(this.out);
    this.engBus = c.createGain(); this.engBus.gain.value = this.vol.engine; this.engBus.connect(this.cabin);
    this.fxBus = c.createGain(); this.fxBus.gain.value = this.vol.effects; this.fxBus.connect(this.cabin);
    this.warnBus = c.createGain(); this.warnBus.gain.value = this.vol.warnings; this.warnBus.connect(this.out);
    this.radioBus = c.createGain(); this.radioBus.gain.value = this.vol.radio; this.radioBus.connect(this.out);

    const sr = c.sampleRate;
    // white noise (2 s)
    const buf = c.createBuffer(1, sr * 2, sr); const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // brown-ish noise for rumble / roar (softer top end than white)
    const bbuf = c.createBuffer(1, sr * 2, sr); const bd = bbuf.getChannelData(0);
    let last = 0; for (let i = 0; i < bd.length; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) * 0.985; bd[i] = last * 6; }
    const noiseSrc = (b = buf) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.start(0, Math.random() * 1.9); return s; };

    // ---- main + tail rotor loop ----
    const R = this.makeRotorBuffers(c);
    this.rotorSrc = [];
    const play = (b, dest) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = 0.05; s.connect(dest); this.rotorSrc.push(s); return s; };
    this.thumpGain = c.createGain(); this.thumpGain.gain.value = 0;
    const thumpLP = c.createBiquadFilter(); thumpLP.type = 'lowpass'; thumpLP.frequency.value = 260; thumpLP.Q.value = 0.6;
    thumpLP.connect(this.thumpGain).connect(this.engBus);
    this.slapGain = c.createGain(); this.slapGain.gain.value = 0;
    this.slapF = c.createBiquadFilter(); this.slapF.type = 'bandpass'; this.slapF.frequency.value = 650; this.slapF.Q.value = 0.6;
    this.slapF.connect(this.slapGain).connect(this.engBus);
    this.tailGain = c.createGain(); this.tailGain.gain.value = 0;
    const tailF = c.createBiquadFilter(); tailF.type = 'lowpass'; tailF.frequency.value = 700;
    tailF.connect(this.tailGain).connect(this.engBus);
    play(R.thump, thumpLP); play(R.slap, this.slapF); play(R.tail, tailF);
    const t0 = c.currentTime + 0.05; for (const s of this.rotorSrc) s.start(t0);

    // ---- turbines: roar + hiss from noise, faint whine only outside ----
    this.turb = [0, 1].map((i) => {
      const roarF = c.createBiquadFilter(); roarF.type = 'bandpass'; roarF.Q.value = 0.7; roarF.frequency.value = 300;
      const roar = c.createGain(); roar.gain.value = 0;
      noiseSrc(bbuf).connect(roarF).connect(roar).connect(this.engBus);
      const hissF = c.createBiquadFilter(); hissF.type = 'bandpass'; hissF.Q.value = 0.9; hissF.frequency.value = 1500;
      const hiss = c.createGain(); hiss.gain.value = 0;
      noiseSrc().connect(hissF).connect(hiss).connect(this.engBus);
      // whine: sine with slow random wobble so it never sits as a steady pure tone
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 800;
      const wob = c.createOscillator(); wob.frequency.value = 0.37 + i * 0.21; const wobD = c.createGain(); wobD.gain.value = 18;
      wob.connect(wobD).connect(o.frequency); wob.start();
      const whine = c.createGain(); whine.gain.value = 0;
      o.connect(whine).connect(this.engBus); o.start();
      return { roarF, roar, hissF, hiss, o, whine };
    });
    // ---- wind ----
    this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 500; this.windF.Q.value = 0.5;
    this.windG = c.createGain(); this.windG.gain.value = 0;
    noiseSrc(bbuf).connect(this.windF).connect(this.windG).connect(this.engBus);
    // ---- rain ----
    this.rainF = c.createBiquadFilter(); this.rainF.type = 'highpass'; this.rainF.frequency.value = 2500;
    this.rainG = c.createGain(); this.rainG.gain.value = 0;
    noiseSrc().connect(this.rainF).connect(this.rainG).connect(this.fxBus);
    this.enabled = true;
  }

  // 8 revolutions of the main rotor as three synchronous loop buffers
  makeRotorBuffers(c) {
    const sr = c.sampleRate, L = Math.round(sr * REVS / MAIN_HZ);
    const thump = c.createBuffer(1, L, sr), slap = c.createBuffer(1, L, sr), tail = c.createBuffer(1, L, sr);
    const T = thump.getChannelData(0), S = slap.getChannelData(0), Q = tail.getChannelData(0);
    const passes = REVS * 4, step = L / passes;
    const blade = [1, 0.9, 0.97, 0.86]; // blade-to-blade tracking differences
    // Ricker wavelet: smooth pressure pulse without DC offset
    const ricker = (t, fc) => { const a = (Math.PI * fc * t) ** 2; return (1 - 2 * a) * Math.exp(-a); };
    const wrap = (i) => ((i % L) + L) % L;
    for (let k = 0; k < passes; k++) {
      const amp = blade[k % 4] * (0.92 + Math.random() * 0.16);
      const c0 = k * step + (Math.random() - 0.5) * step * 0.012;
      // thump: two lobes, centred on the pass
      const half = Math.round(0.03 * sr);
      for (let j = -half; j <= half; j++) {
        const t = j / sr;
        T[wrap(Math.round(c0) + j)] += amp * (ricker(t, 38) + 0.35 * ricker(t - 0.004, 75));
      }
      // slap: short noisy crack with fast attack and ~12 ms decay
      const n = Math.round(0.06 * sr), sAmp = amp * (0.85 + Math.random() * 0.3);
      for (let j = 0; j < n; j++) {
        const t = j / sr, env = (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / 0.012);
        S[wrap(Math.round(c0) + j)] += sAmp * env * (Math.random() * 2 - 1);
      }
    }
    // blade "swish" between the slaps keeps the sound continuous
    for (let i = 0; i < L; i++) {
      const ph = (i % step) / step, sw = 0.12 + 0.1 * Math.cos(ph * Math.PI * 2);
      S[i] += sw * (Math.random() * 2 - 1);
    }
    // tail rotor buzz
    const tstep = L / TAIL_PASSES;
    for (let k = 0; k < TAIL_PASSES; k++) {
      const c0 = Math.round(k * tstep), amp = 0.8 + Math.random() * 0.4, half = Math.round(0.008 * sr);
      for (let j = -half; j <= half; j++) Q[wrap(c0 + j)] += amp * ricker(j / sr, 160);
    }
    for (const a of [T, S, Q]) { let m = 0; for (let i = 0; i < L; i++) m = Math.max(m, Math.abs(a[i])); for (let i = 0; i < L; i++) a[i] /= m; }
    return { thump, slap, tail };
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    if (!this.ctx) return;
    this.out.gain.value = this.vol.master; this.engBus.gain.value = this.vol.engine; this.fxBus.gain.value = this.vol.effects;
    this.warnBus.gain.value = this.vol.warnings; this.radioBus.gain.value = this.vol.radio;
  }

  update(dt, s) {
    if (!this.enabled) return;
    if (!Number.isFinite(s.nr) || !Number.isFinite(s.airspeed) || !Number.isFinite(s.torque)) return;
    const c = this.ctx, t = c.currentTime;
    const nr = Math.max(0, s.nr), inside = !!s.interior;
    const rate = Math.max(0.05, nr);
    for (const src of this.rotorSrc) src.playbackRate.setTargetAtTime(rate, t, 0.12);
    const load = Math.min(1.2, Math.max(0, s.torque || 0));
    const spin = Math.min(1, nr * nr);
    // blade-vortex interaction: slow descent at low speed makes the blades crack
    const bvi = Math.min(1, Math.max(0, (-(s.vs || 0) - 1.5) / 4)) * Math.max(0, 1 - (s.airspeed || 0) / 45);
    this.thumpGain.gain.setTargetAtTime(spin * (inside ? 0.55 : 0.42) * (0.55 + 0.45 * load), t, 0.1);
    this.slapGain.gain.setTargetAtTime(spin * (inside ? 0.18 : 0.42) * (0.35 + 0.5 * load + 0.9 * bvi), t, 0.1);
    this.slapF.frequency.setTargetAtTime(500 + 500 * load + 600 * bvi, t, 0.2);
    this.tailGain.gain.setTargetAtTime(spin * (inside ? 0.05 : 0.22), t, 0.1);
    s.engines.forEach((e, i) => {
      const tb = this.turb[i], ng = Math.max(0, e.ng), on = ng > 0.02;
      tb.roarF.frequency.setTargetAtTime(160 + ng * 260, t, 0.2);
      tb.roar.gain.setTargetAtTime(on ? ng * (inside ? 0.11 : 0.16) : 0, t, 0.25);
      tb.hissF.frequency.setTargetAtTime(700 + ng * 1600, t, 0.2);
      tb.hiss.gain.setTargetAtTime(on ? ng * (inside ? 0.025 : 0.06) : 0, t, 0.25);
      // the whine is mostly a spool-up / outside sound; near-silent in the cockpit
      tb.o.frequency.setTargetAtTime(300 + ng * 1100 + i * 7, t, 0.2);
      tb.whine.gain.setTargetAtTime(on ? (inside ? 0.0015 : 0.008) * Math.min(1, ng * 1.5) : 0, t, 0.25);
    });
    const w = Math.min(1, (s.airspeed || 0) / 80);
    this.windG.gain.setTargetAtTime(w * w * (inside ? 0.12 : 0.35), t, 0.2);
    this.windF.frequency.setTargetAtTime(300 + w * 700, t, 0.2);
    this.rainG.gain.setTargetAtTime((s.rain || 0) * 0.1, t, 0.5);
    if (this.interior !== inside) { this.interior = inside; this.cabin.frequency.setTargetAtTime(inside ? 1300 : 12000, t, 0.1); }
    // warning tones
    this.setTone('warning', s.masterWarning);
    this.setTone('missile', s.missile);
    this.setTone('lowNr', s.lowNr);
    this.setTone('caution', s.masterCaution && !s.masterWarning);
  }

  // Soft sine tones with smooth envelopes (no clicks, no square-wave harshness).
  setTone(id, on) {
    const c = this.ctx;
    let tn = this.tones[id];
    if (on && !tn) {
      const P = {
        warning: { f: [880, 660], period: 0.32, gain: 0.05, type: 'sine' },
        missile: { f: [1000, 1000], period: 0.1, gain: 0.03, type: 'triangle', gate: true },
        lowNr: { f: [440, 440], period: 0.6, gain: 0.045, type: 'sine', gate: true },
        caution: { f: [740, 587], period: 0.3, gain: 0.04, type: 'sine', chimes: 2 },
      }[id];
      const o = c.createOscillator(); o.type = P.type; o.frequency.value = P.f[0];
      const g = c.createGain(); g.gain.value = 0;
      o.connect(g).connect(this.warnBus); o.start();
      tn = this.tones[id] = { o, g, n: 0 };
      const tick = () => {
        const now = c.currentTime, k = tn.n++;
        if (P.chimes) {
          // ding-dong, pause, ding-dong, then silence until the caution clears
          const cyc = k % 6, rep = Math.floor(k / 6);
          if (rep >= P.chimes || cyc > 1) { g.gain.setTargetAtTime(0, now, 0.05); return; }
          o.frequency.setValueAtTime(P.f[cyc], now);
          g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(P.gain, now, 0.008); g.gain.setTargetAtTime(0, now + 0.12, 0.08);
          return;
        }
        o.frequency.setTargetAtTime(P.f[k & 1], now, 0.004);
        if (P.gate) g.gain.setTargetAtTime(k & 1 ? 0 : P.gain, now, 0.006);
        else g.gain.setTargetAtTime(P.gain, now, 0.01);
      };
      tick();
      tn.timer = setInterval(tick, P.period * 1000);
    } else if (!on && tn) {
      clearInterval(tn.timer); tn.g.gain.setTargetAtTime(0, c.currentTime, 0.02); tn.o.stop(c.currentTime + 0.2);
      delete this.tones[id];
    }
  }

  burst(type, vol = 1, dist = 0) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const att = 1 / (1 + dist / 250);
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); const g = c.createGain();
    const P = {
      gun: [700, 'bandpass', 0.11, 0.7], rocket: [1400, 'bandpass', 0.6, 0.6], missile: [600, 'lowpass', 1.4, 0.7],
      explosion: [300, 'lowpass', 1.6, 1.0], impact: [1200, 'bandpass', 0.15, 0.6], flare: [2000, 'highpass', 0.4, 0.3],
      click: [2500, 'bandpass', 0.025, 0.2], thud: [140, 'lowpass', 0.3, 0.8],
    }[type] || [1000, 'bandpass', 0.2, 0.5];
    f.type = P[1]; f.frequency.value = P[0];
    g.gain.setValueAtTime(P[3] * vol * att, t); g.gain.exponentialRampToValueAtTime(0.001, t + P[2]);
    src.connect(f).connect(g).connect(type === 'click' ? this.out : this.fxBus);
    src.start(t, Math.random()); src.stop(t + P[2] + 0.05);
  }

  beep(freq = 1000, dur = 0.08, vol = 0.05) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.warnBus); o.start(t); o.stop(t + dur + 0.02);
  }

  radio(on = true) {
    if (!this.enabled) return;
    // squelch tail
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.5;
    const g = c.createGain(); g.gain.setValueAtTime(on ? 0.06 : 0.04, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f).connect(g).connect(this.radioBus); src.start(t, Math.random()); src.stop(t + 0.3);
    this.beep(on ? 1200 : 900, 0.06, 0.03);
  }
}
