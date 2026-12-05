'use strict';
/* Street Football – Kern: Namespace, Hilfsfunktionen, Spielfeld-Maße, Crews, Modi, Arenen. */
window.SF = window.SF || {};
(function (SF) {
  const U = SF.U = {
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    damp: (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt)),
    rand: (a = 0, b = 1) => a + Math.random() * (b - a),
    randi: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
    angDiff: (a, b) => {
      let d = b - a;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    },
    smooth: (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); },
    bump: (t) => Math.sin(Math.PI * (t < 0 ? 0 : t > 1 ? 1 : t)),
    hyp: (x, z) => Math.sqrt(x * x + z * z),
    seeded(seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    hash(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; },
  };

  // Spielfeld (Meter). x = Länge (Tore bei ±HL), z = Breite, y = oben.
  SF.F = { HL: 19, HW: 11.5, GW: 4.4, GH: 2.2, GD: 1.4, BOARD: 1.05, FENCE: 6.5, CEIL: 9 };
  SF.BALL_R = 0.17;
  SF.G = 17; // etwas mehr als echte Schwerkraft – arcadiger, knackiger Ball
  SF.METER_MAX = 2000;

  // ---------- Crews (frei erfunden) ----------
  const FIRST = ['Kalle', 'Momo', 'Jojo', 'Deniz', 'Rico', 'Bilal', 'Lenny', 'Tayo', 'Mats', 'Yusuf', 'Nuri', 'Enzo', 'Ilyas', 'Jonte', 'Malik', 'Pepe',
    'Timo', 'Arda', 'Sami', 'Kofi', 'Luca', 'Bo', 'Femi', 'Nico', 'Emre', 'Jules', 'Vito', 'Okan', 'Theo', 'Ravi', 'Kemal', 'Milo'];
  const NICK = ['Flitzer', 'Zauberfuß', 'Mauer', 'Kralle', 'Wirbel', 'Turbo', 'Gummi', 'Kobra', 'Blitz', 'Professor', 'Hacke', 'Kanone', 'Krake',
    'Lupfer', 'Tänzer', 'Panther', 'Brecher', 'Zicke-Zacke', 'Schlange', 'Raketen', 'Fuchs', 'Puma', 'Bügeleisen', 'Seide'];
  const SKINS = ['#f2d0b1', '#e8b48f', '#c98e62', '#a86b45', '#7a4a2c', '#5a3520', '#f5dcc4', '#d9a273'];
  const HAIRC = ['#1b1410', '#2e1f14', '#5b3a1e', '#a0662c', '#d9b25f', '#e8e2d0', '#b23a1e', '#26324a', '#111111'];
  const HAIRS = ['buzz', 'afro', 'mohawk', 'ponytail', 'cap', 'bald', 'dreads', 'bun', 'buzz', 'curly', 'band'];

  SF.CREWS = [
    { id: 'kings', name: 'Hinterhof Kings', short: 'HHK', c1: '#e63946', c2: '#1c1c22', c3: '#ffd166', pace: 0.7, skill: 0.75, shot: 0.7, def: 0.65, motto: 'Die Könige vom Asphalt.' },
    { id: 'kobras', name: 'Kanal Kobras', short: 'KAK', c1: '#2bb58f', c2: '#f1f7ea', c3: '#13241f', pace: 0.8, skill: 0.7, shot: 0.6, def: 0.7, motto: 'Schnell, giftig, unberechenbar.' },
    { id: 'neon', name: 'Neon Wölfe', short: 'NEW', c1: '#9b5de5', c2: '#16131f', c3: '#00f5d4', pace: 0.7, skill: 0.9, shot: 0.65, def: 0.55, motto: 'Tricks bis die Lichter ausgehen.' },
    { id: 'haie', name: 'Hafen Haie', short: 'HAH', c1: '#2563eb', c2: '#f8fafc', c3: '#f97316', pace: 0.65, skill: 0.6, shot: 0.85, def: 0.75, motto: 'Ein Schuss, ein Biss.' },
    { id: 'bullen', name: 'Beton Bullen', short: 'BEB', c1: '#f4a261', c2: '#24343b', c3: '#ffffff', pace: 0.6, skill: 0.55, shot: 0.75, def: 0.9, motto: 'Hier kommt keiner durch.' },
    { id: 'katzen', name: 'Dachkatzen', short: 'DAK', c1: '#facc15', c2: '#15803d', c3: '#111111', pace: 0.85, skill: 0.8, shot: 0.6, def: 0.6, motto: 'Landen immer auf den Füßen.' },
  ];

  SF.CREWS.forEach((crew) => {
    const r = U.seeded(U.hash(crew.id));
    const pk = (a) => a[Math.floor(r() * a.length)];
    const usedNums = new Set(), usedNames = new Set(), usedNicks = new Set();
    const uniq = (arr, used) => { let v; do { v = pk(arr); } while (used.has(v)); used.add(v); return v; };
    crew.players = [];
    for (let i = 0; i < 4; i++) {
      let num; do { num = i === 0 ? 1 : 2 + Math.floor(r() * 22); } while (usedNums.has(num)); usedNums.add(num);
      const v = (b) => U.clamp(b + (r() - 0.5) * 0.3, 0.3, 1);
      crew.players.push({
        name: uniq(FIRST, usedNames), nick: uniq(NICK, usedNicks), num,
        look: {
          skin: pk(SKINS), hair: pk(HAIRS), hairColor: pk(HAIRC), height: 0.93 + r() * 0.14, build: 0.9 + r() * 0.25,
          headband: r() < 0.25, beard: r() < 0.25, sleeves: r() < 0.5 ? 'short' : 'none',
        },
        pace: v(crew.pace), skill: v(crew.skill), shot: v(crew.shot), def: v(crew.def),
      });
    }
  });

  SF.MODES = {
    klassik: { name: 'Klassik', desc: 'Wer zuerst 5 Tore schießt – oder bei Abpfiff vorne liegt. Unentschieden? Golden Goal!', target: 5, clock: true },
    panna: { name: 'Panna-Regeln', desc: 'Jeder Panna (Tunnel) zählt einen Punkt, jedes Tor auch. Wer zuerst 7 Punkte hat, gewinnt.', target: 7, clock: true },
    trick: { name: 'Trick-Battle', desc: 'Nur Style zählt! Tore sichern deinen Combo-Pot doppelt. Höchster Style-Score bei Abpfiff gewinnt.', target: 0, clock: true },
    training: { name: 'Freestyle-Training', desc: 'Kein Druck, keine Uhr. Ein Sparringspartner zum Austanzen und ein Torwart. Lerne alle Tricks.', target: 0, clock: false },
  };

  SF.VENUES = {
    hof: { name: 'Hinterhof-Käfig', desc: 'Backstein, Graffiti und Abendsonne.' },
    dach: { name: 'Dach bei Nacht', desc: 'Flutlicht über den Dächern der Stadt.' },
    hafen: { name: 'Hafen-Docks', desc: 'Container, Kräne und Sonnenuntergang.' },
  };

  SF.DIFF = {
    leicht: { name: 'Leicht', react: 0.42, tackle: 0.35, trick: 0.15, acc: 0.55, keeper: 0.55, speed: 0.92 },
    normal: { name: 'Normal', react: 0.3, tackle: 0.55, trick: 0.3, acc: 0.72, keeper: 0.72, speed: 1.0 },
    schwer: { name: 'Schwer', react: 0.2, tackle: 0.75, trick: 0.45, acc: 0.85, keeper: 0.84, speed: 1.05 },
    legende: { name: 'Legende', react: 0.12, tackle: 0.9, trick: 0.6, acc: 0.95, keeper: 0.92, speed: 1.1 },
  };

  // Tricks: dur = Dauer (s), pts = Style-Punkte, evade = Fenster, in dem Tacklings ins Leere gehen.
  SF.TRICKS = {
    stepover: { name: 'Übersteiger', dur: 0.55, pts: 100, evade: [0.0, 0.5] },
    dragback: { name: 'Zurückzieher', dur: 0.5, pts: 120, evade: [0.1, 0.45] },
    roulette: { name: 'Roulette', dur: 0.7, pts: 200, evade: [0.05, 0.65] },
    elastico: { name: 'Elastico', dur: 0.45, pts: 220, evade: [0.0, 0.42] },
    rainbow: { name: 'Regenbogen', dur: 0.9, pts: 300, evade: [0.1, 0.8] },
    panna: { name: 'PANNA!', dur: 0.75, pts: 500, evade: [0.0, 0.72] },
    flickup: { name: 'Ball hoch', dur: 0.4, pts: 50, evade: [0, 0] },
    atw: { name: 'Um die Welt', dur: 0.7, pts: 350, evade: [0.0, 0.7] },
    bicycle: { name: 'Fallrückzieher', dur: 1.0, pts: 400, evade: [0, 0] },
    volley: { name: 'Volley', dur: 0.45, pts: 150, evade: [0, 0] },
  };
})(window.SF);
