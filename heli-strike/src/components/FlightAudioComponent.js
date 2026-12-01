// FlightAudioComponent
// Procedural WebAudio sound: rotor blade slap at the real blade-passage
// frequency, turbine whine following Ng, wind noise with airspeed, cockpit
// (muffled) vs. external mix, weapons, impacts and warning tones with
// distinct patterns (master warning, caution, missile, low rotor RPM).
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
    this.out = c.createGain(); this.out.gain.value = this.vol.master; this.out.connect(c.destination);
    // interior low-pass (helmet + cabin)
    this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 1800;
    this.cabin.connect(this.out);
    this.engBus = c.createGain(); this.engBus.gain.value = this.vol.engine; this.engBus.connect(this.cabin);
    this.fxBus = c.createGain(); this.fxBus.gain.value = this.vol.effects; this.fxBus.connect(this.cabin);
    this.warnBus = c.createGain(); this.warnBus.gain.value = this.vol.warnings; this.warnBus.connect(this.out);
    this.radioBus = c.createGain(); this.radioBus.gain.value = this.vol.radio; this.radioBus.connect(this.out);
    // noise buffer
    const len = c.sampleRate * 2;
    const buf = c.createBuffer(1, len, c.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    const noiseSrc = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    // rotor: band-passed noise, amplitude modulated at blade passage frequency
    this.rotorFilter = c.createBiquadFilter(); this.rotorFilter.type = 'lowpass'; this.rotorFilter.frequency.value = 420;
    this.rotorAmp = c.createGain(); this.rotorAmp.gain.value = 0;
    this.rotorMod = c.createOscillator(); this.rotorMod.type = 'sawtooth'; this.rotorMod.frequency.value = 19;
    const modDepth = c.createGain(); modDepth.gain.value = 0.5;
    this.rotorMod.connect(modDepth).connect(this.rotorAmp.gain);
    this.rotorMod.start();
    noiseSrc().connect(this.rotorFilter).connect(this.rotorAmp);
    this.rotorGain = c.createGain(); this.rotorGain.gain.value = 0; this.rotorAmp.connect(this.rotorGain).connect(this.engBus);
    // thump (low sine at blade passage)
    this.thump = c.createOscillator(); this.thump.frequency.value = 19; this.thumpGain = c.createGain(); this.thumpGain.gain.value = 0;
    this.thump.connect(this.thumpGain).connect(this.engBus); this.thump.start();
    // turbines
    this.turb = [0, 1].map(() => {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 400;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6; f.frequency.value = 2400;
      const g = c.createGain(); g.gain.value = 0;
      o.connect(f).connect(g).connect(this.engBus); o.start();
      return { o, f, g };
    });
    // wind
    this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 700; this.windF.Q.value = 0.6;
    this.windG = c.createGain(); this.windG.gain.value = 0;
    noiseSrc().connect(this.windF).connect(this.windG).connect(this.engBus);
    // rain
    this.rainF = c.createBiquadFilter(); this.rainF.type = 'highpass'; this.rainF.frequency.value = 3000;
    this.rainG = c.createGain(); this.rainG.gain.value = 0;
    noiseSrc().connect(this.rainF).connect(this.rainG).connect(this.fxBus);
    this.enabled = true;
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    if (!this.ctx) return;
    this.out.gain.value = this.vol.master; this.engBus.gain.value = this.vol.engine; this.fxBus.gain.value = this.vol.effects;
    this.warnBus.gain.value = this.vol.warnings; this.radioBus.gain.value = this.vol.radio;
  }

  update(dt, s) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const nr = s.nr;
    const bpf = 4.82 * 4 * Math.max(0.02, nr); // blade passage frequency (Hz)
    this.rotorMod.frequency.setTargetAtTime(bpf, t, 0.1);
    this.thump.frequency.setTargetAtTime(bpf, t, 0.1);
    const load = 0.4 + Math.min(1, s.torque) * 0.6;
    this.rotorGain.gain.setTargetAtTime(Math.min(1, nr * nr) * 0.55 * load, t, 0.1);
    this.thumpGain.gain.setTargetAtTime(Math.min(1, nr) * (s.interior ? 0.35 : 0.2) * load, t, 0.1);
    s.engines.forEach((e, i) => {
      const tb = this.turb[i];
      tb.o.frequency.setTargetAtTime(120 + e.ng * 520, t, 0.15);
      tb.f.frequency.setTargetAtTime(900 + e.ng * 3200, t, 0.15);
      tb.g.gain.setTargetAtTime(e.ng > 0.02 ? 0.05 + e.ng * 0.09 : 0, t, 0.2);
    });
    const w = Math.min(1, s.airspeed / 80);
    this.windG.gain.setTargetAtTime(w * w * (s.interior ? 0.18 : 0.4), t, 0.2);
    this.windF.frequency.setTargetAtTime(400 + w * 900, t, 0.2);
    this.rainG.gain.setTargetAtTime(s.rain * 0.12, t, 0.5);
    if (this.interior !== s.interior) { this.interior = s.interior; this.cabin.frequency.setTargetAtTime(s.interior ? 1800 : 9000, t, 0.1); }
    // continuous warning tones
    this.setTone('warning', s.masterWarning, [880, 660], 0.32);
    this.setTone('missile', s.missile, [1300, 1300], 0.09);
    this.setTone('lowNr', s.lowNr, [440, 440], 0.6);
    this.setTone('caution', s.masterCaution && !s.masterWarning, [740, 740], 1.2);
  }

  setTone(id, on, [f1, f2], period) {
    const c = this.ctx;
    let tn = this.tones[id];
    if (on && !tn) {
      const o = c.createOscillator(); o.type = 'square'; const g = c.createGain(); g.gain.value = 0;
      o.connect(g).connect(this.warnBus); o.start();
      tn = this.tones[id] = { o, g, t: 0 };
      tn.timer = setInterval(() => {
        const now = c.currentTime; tn.t ^= 1;
        o.frequency.setValueAtTime(tn.t ? f1 : f2, now);
        g.gain.setValueAtTime(id === 'caution' ? (tn.t ? 0.05 : 0) : 0.05, now);
      }, period * 500);
    } else if (!on && tn) {
      clearInterval(tn.timer); tn.g.gain.setTargetAtTime(0, c.currentTime, 0.02); tn.o.stop(c.currentTime + 0.1);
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
      gun: [900, 'bandpass', 0.11, 0.7], rocket: [1800, 'bandpass', 0.6, 0.6], missile: [600, 'lowpass', 1.4, 0.7],
      explosion: [300, 'lowpass', 1.6, 1.0], impact: [1400, 'bandpass', 0.15, 0.6], flare: [2400, 'highpass', 0.4, 0.4],
      click: [3000, 'bandpass', 0.025, 0.25], thud: [140, 'lowpass', 0.3, 0.8],
    }[type] || [1000, 'bandpass', 0.2, 0.5];
    f.type = P[1]; f.frequency.value = P[0];
    g.gain.setValueAtTime(P[3] * vol * att, t); g.gain.exponentialRampToValueAtTime(0.001, t + P[2]);
    src.connect(f).connect(g).connect(type === 'click' ? this.out : this.fxBus);
    src.start(t, Math.random()); src.stop(t + P[2] + 0.05);
  }

  beep(freq = 1000, dur = 0.08, vol = 0.06) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.warnBus); o.start(t); o.stop(t + dur + 0.02);
  }

  radio(on = true) {
    if (!this.enabled) return;
    // squelch tail
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.5;
    const g = c.createGain(); g.gain.setValueAtTime(on ? 0.07 : 0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f).connect(g).connect(this.radioBus); src.start(t, Math.random()); src.stop(t + 0.3);
    this.beep(on ? 1450 : 1050, 0.06, 0.04);
  }
}
