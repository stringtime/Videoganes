'use strict';
/* Komplett synthetischer Sound (WebAudio): Schüsse, Pfiff, Publikum, Jubel und ein eigener Street-Beat. */
(function (SF) {
  const A = SF.Audio = {};
  let ctx = null, master, sfx, music, crowdG, noise, crowdFilter, crowdSrc;
  let musicOn = true, sfxOn = true, seqTimer = null, step = 0, nextT = 0;

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.connect(master);
    sfx = ctx.createGain(); sfx.gain.value = sfxOn ? 0.9 : 0; sfx.connect(comp);
    music = ctx.createGain(); music.gain.value = musicOn ? 0.32 : 0; music.connect(comp);
    crowdG = ctx.createGain(); crowdG.gain.value = 0; crowdG.connect(sfx);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Publikum: gefiltertes Rauschen in Schleife
    crowdSrc = ctx.createBufferSource(); crowdSrc.buffer = noise; crowdSrc.loop = true;
    crowdFilter = ctx.createBiquadFilter(); crowdFilter.type = 'bandpass'; crowdFilter.frequency.value = 700; crowdFilter.Q.value = 0.6;
    crowdSrc.connect(crowdFilter); crowdFilter.connect(crowdG); crowdSrc.start();
  };
  A.setMusic = function (on) { musicOn = on; if (music) music.gain.setTargetAtTime(on ? 0.32 : 0, ctx.currentTime, 0.1); };
  A.setSfx = function (on) { sfxOn = on; if (sfx) sfx.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.05); };
  A.crowd = function (level) { if (!ctx) return; crowdG.gain.setTargetAtTime(0.05 + level * 0.35, ctx.currentTime, 0.4); crowdFilter.frequency.setTargetAtTime(600 + level * 900, ctx.currentTime, 0.4); };

  function env(g, t, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy); }
  function noiseHit(t, freq, q, peak, dcy, type = 'bandpass', dest = sfx) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, 0.003, peak, dcy);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dcy + 0.05);
    return { s, f, g };
  }
  function tone(t, type, f0, f1, peak, dcy, dest = sfx, a = 0.004) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dcy);
    const g = ctx.createGain(); env(g, t, a, peak, dcy);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + a + dcy + 0.05);
    return o;
  }
  const ok = () => ctx && ctx.state === 'running';

  A.kick = function (power = 0.6) {
    if (!ok()) return; const t = ctx.currentTime;
    tone(t, 'sine', 140 + power * 40, 45, 0.5 + power * 0.5, 0.12);
    noiseHit(t, 2500, 0.8, 0.15 + power * 0.25, 0.05, 'highpass');
  };
  A.bounce = function (v = 0.5) { if (!ok()) return; const t = ctx.currentTime; tone(t, 'sine', 110, 60, Math.min(0.5, 0.1 + v * 0.05), 0.08); };
  A.wall = function (v = 0.5) {
    if (!ok()) return; const t = ctx.currentTime;
    noiseHit(t, 900, 1.5, Math.min(0.6, 0.12 + v * 0.03), 0.18);
    tone(t, 'triangle', 220, 160, Math.min(0.25, v * 0.02), 0.15);
  };
  A.post = function () {
    if (!ok()) return; const t = ctx.currentTime;
    [520, 1310, 2110, 3020].forEach((f, i) => tone(t, 'sine', f, f * 0.995, 0.25 / (i + 1), 0.9 - i * 0.15));
  };
  A.whistle = function (long = false) {
    if (!ok()) return; const t = ctx.currentTime; const d = long ? 0.9 : 0.35;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2650;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 38; const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg); lg.connect(o.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.setValueAtTime(0.25, t + d - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(sfx); o.start(t); lfo.start(t); o.stop(t + d + 0.05); lfo.stop(t + d + 0.05);
  };
  A.swoosh = function (pitch = 1) {
    if (!ok()) return; const t = ctx.currentTime;
    const n = noiseHit(t, 600 * pitch, 2, 0.25, 0.25);
    n.f.frequency.exponentialRampToValueAtTime(3000 * pitch, t + 0.22);
  };
  A.trick = function (level = 1) {
    if (!ok()) return; const t = ctx.currentTime;
    const base = 660 * Math.pow(1.122, Math.min(8, level));
    tone(t, 'triangle', base, base, 0.18, 0.12); tone(t + 0.07, 'triangle', base * 1.5, base * 1.5, 0.15, 0.18);
  };
  A.cheer = function (strength = 1) {
    if (!ok()) return; const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * strength, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
    s.connect(f); f.connect(g); g.connect(sfx); s.start(t); s.stop(t + 3.6);
    for (let i = 0; i < 6; i++) { const ft = t + Math.random() * 0.8; tone(ft, 'sawtooth', 300 + Math.random() * 300, 500 + Math.random() * 400, 0.025 * strength, 0.6 + Math.random() * 0.5, sfx, 0.08); }
  };
  A.ooh = function () {
    if (!ok()) return; const t = ctx.currentTime;
    const n = noiseHit(t, 500, 1.2, 0.3, 1.2); n.f.frequency.exponentialRampToValueAtTime(300, t + 1.1);
  };
  A.fever = function () {
    if (!ok()) return; const t = ctx.currentTime;
    [0, 4, 7, 12, 16].forEach((st, i) => tone(t + i * 0.07, 'square', 330 * Math.pow(2, st / 12), 330 * Math.pow(2, st / 12), 0.08, 0.25));
    const n = noiseHit(t, 400, 1, 0.3, 0.8); n.f.frequency.exponentialRampToValueAtTime(5000, t + 0.8);
  };
  A.lost = function () { if (!ok()) return; const t = ctx.currentTime; tone(t, 'square', 330, 110, 0.08, 0.35); };
  A.ui = function () { if (!ok()) return; const t = ctx.currentTime; tone(t, 'triangle', 880, 1320, 0.12, 0.07); };
  A.tackle = function () { if (!ok()) return; const t = ctx.currentTime; noiseHit(t, 400, 1, 0.35, 0.12); tone(t, 'sine', 90, 50, 0.3, 0.1); };
  A.count = function (hi) { if (!ok()) return; const t = ctx.currentTime; tone(t, 'square', hi ? 1046 : 523, hi ? 1046 : 523, 0.1, hi ? 0.4 : 0.15); };

  // ---------- Eigener Beat: 94 BPM, a-Moll, Boom-Bap ----------
  const BPM = 94, SPB = 60 / BPM / 4; // Sechzehntel
  const KICK = [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0];
  const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1];
  const HAT = [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1];
  const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
  const BASS = [[45, 0], [45, 3], [52, 6], [45, 10], [43, 12]];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function schedule() {
    while (nextT < ctx.currentTime + 0.12) {
      const s = step % 16, bar = Math.floor(step / 16) % 4, t = nextT + (s % 2 ? SPB * 0.12 : 0);
      if (KICK[s]) { tone(t, 'sine', 120, 40, 0.8, 0.22, music); }
      if (SNARE[s]) { noiseHit(t, 1800, 0.7, 0.45, 0.14, 'bandpass', music); tone(t, 'triangle', 200, 160, 0.2, 0.08, music); }
      if (HAT[s]) noiseHit(t, 8000, 1, s % 4 === 2 ? 0.14 : 0.07, 0.03, 'highpass', music);
      const root = CHORDS[bar][0] - 12;
      BASS.forEach(([n, at]) => { if (at === s) { const shift = root - 45; tone(t, 'triangle', mtof(n + shift), mtof(n + shift), 0.35, SPB * 2.5, music, 0.01); } });
      if (s === 0 || s === 7 || s === 10) CHORDS[bar].forEach((n) => { const o = tone(t, 'sawtooth', mtof(n + 12), mtof(n + 12), 0.03, SPB * 2.2, music, 0.01); o.detune.value = (Math.random() - 0.5) * 12; });
      if (bar === 3 && s === 14) { [76, 74, 72].forEach((n, i) => tone(t + i * SPB * 0.5, 'square', mtof(n), mtof(n), 0.035, SPB * 0.5, music)); }
      nextT += SPB; step++;
    }
  }
  A.startMusic = function () {
    if (!ctx || seqTimer) return;
    nextT = ctx.currentTime + 0.05; step = 0;
    seqTimer = setInterval(schedule, 30);
  };
  A.stopMusic = function () { clearInterval(seqTimer); seqTimer = null; };
})(window.SF);
