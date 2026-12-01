// Mission catalogue. "Operation Mountain Strike" is the original campaign
// mission (mission.js); the others are adapted from "Stahlfalke": rescue
// with the hoist, convoy interdiction, rescue under fire, air-defence belt
// and the final assault on the fortress.
import * as THREE from 'three';
import { Mission } from './mission.js';
import { makeUnit } from './enemies.js';
import { SITES, ROAD, ROAD_BRANCH } from './terrainData.js';

export const MISSIONS = [
  {
    id: 'mountain', name: 'Operation Mountain Strike', title: 'OPERATION MOUNTAIN STRIKE', sub: 'Kampfeinsatz',
    brief: [
      'Von FOB Falke starten (Funk Kanal 1 TURM: Abflug anfordern).',
      'Über den Taleingang zum Adlerpass: Flak ZU-23 und MANPADS ausschalten.',
      'Den Nachschubkonvoi im Tal stoppen.',
      'JTAC Bravo (Kanal 3) einchecken, Ziele markieren lassen, Gehöft Hammer säubern.',
      'Zur FOB zurückkehren und landen. FARP Sattel: Betanken und Munition.',
    ],
  },
  {
    id: 'rescue', name: 'Bergung am Grat', title: 'BERGUNG AM GRAT', sub: 'Rettung',
    brief: [
      'Eine Lawine hat eine Seilschaft am Westgrat überrascht.',
      'Vier Bergsteiger warten mit grünem Rauch auf einer Wiese.',
      'Folge der Raute, schwebe tief (unter 25 m) und langsam über ihnen –',
      'die Winde holt einen nach dem anderen an Bord.',
      'Bring alle zur FOB und lande auf dem H.',
    ],
  },
  {
    id: 'convoy', name: 'Konvoi stoppen', title: 'KONVOI STOPPEN', sub: 'Angriff',
    brief: [
      'Ein Nachschubkonvoi verlässt das Depot beim Gehöft Hammer.',
      'Vier LKW mit Munition, begleitet von einem Panzer.',
      'Das Depot wird von Flak geschützt.',
      'Zerstöre alle LKW, bevor sie den Gebirgspass im Westen erreichen.',
      'Höchstens ein LKW darf entkommen. Tipp: Raketen gegen Fahrzeuge.',
    ],
  },
  {
    id: 'downed', name: 'Abgeschossen', title: 'ABGESCHOSSEN', sub: 'Rettung unter Feuer',
    brief: [
      'Ein Sanitätshubschrauber wurde im Osttal abgeschossen.',
      'Zwei Besatzungsmitglieder warten mit rotem Rauch an der Absturzstelle.',
      'Feindliche Flak und Panzer rücken auf die Stelle vor.',
      'Hol die Crew raus und bring sie zur FOB.',
      'Rechne mit einem feindlichen Kampfhubschrauber.',
    ],
  },
  {
    id: 'flak', name: 'Flak-Gürtel', title: 'FLAK-GÜRTEL', sub: 'Angriff',
    brief: [
      'Die Radarstation im Nordwesten koordiniert die feindliche Luftabwehr.',
      'Sie wird von zwei SAM-Werfern und Flak geschützt,',
      'zwei Kampfhubschrauber patrouillieren.',
      'Zerstöre die Radarstation und beide SAM-Werfer.',
      'Bei Raketenwarnung: FLARES und Deckung hinter Bergen!',
    ],
  },
  {
    id: 'fortress', name: 'Operation Sturmvogel', title: 'OPERATION STURMVOGEL', sub: 'Finale',
    brief: [
      'Der Feind hält sechs Geiseln in seiner Festung im Nordosten.',
      'Schalte die drei Bunker und die Luftabwehr aus,',
      'dann hol die Gefangenen mit der Winde aus dem Hof.',
      'Rechne mit mehreren Wellen feindlicher Kampfhubschrauber.',
      'Bring alle Geiseln zur FOB. Viel Glück, Rotor 1.',
    ],
  },
];

export function createMission(game, id) {
  const def = SCENARIOS[id];
  return def ? new ScenarioMission(game, id, def) : new Mission(game);
}

// ---------------------------------------------------------------- people
const VEST = { green: 0xff7a10, red: 0x44aa33, yellow: 0xdad0c0 };
function makePerson(vest) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: vest, roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d2a, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb08260, roughness: 0.8 });
  const add = (geo, mat, x, y, z, p = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; p.add(m); return m; };
  add(new THREE.CapsuleGeometry(0.2, 0.55, 4, 8), cloth, 0, 1.05, 0);
  add(new THREE.SphereGeometry(0.13, 10, 8), skin, 0, 1.6, 0);
  for (const sd of [-1, 1]) add(new THREE.CapsuleGeometry(0.09, 0.6, 4, 6), dark, sd * 0.11, 0.38, 0);
  const arm = new THREE.Group(); arm.position.set(0.24, 1.35, 0); g.add(arm);
  add(new THREE.CapsuleGeometry(0.07, 0.55, 4, 6), cloth, 0, 0.32, 0, arm);
  const arm2 = new THREE.Group(); arm2.position.set(-0.24, 1.35, 0); g.add(arm2);
  add(new THREE.CapsuleGeometry(0.07, 0.55, 4, 6), cloth, 0, 0.32, 0, arm2);
  g.userData = { arm, arm2, phase: Math.random() * 6 };
  return g;
}

function makeWreck() {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0x2c2b27, roughness: 0.9, metalness: 0.2 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.3, 6, 6, 12), paint); body.rotation.x = Math.PI / 2; body.scale.set(1, 1, 1.1); g.add(body);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 6, 8), paint); tail.rotation.x = Math.PI / 2 + 0.3; tail.position.set(0, 0.6, 6.2); g.add(tail);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 7), paint); b.position.set(Math.cos(i * 2.1) * 2.5, 1.8 - i * 0.6, Math.sin(i * 2.1) * 2.5); b.rotation.set(0.3 * i, i * 1.3, 0.5); g.add(b); }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// A group of people to be hoisted aboard. Picked counts live in mission.st
// so the host can share them with the co-op partners.
class RescueSite {
  constructor(m, key, x, z, n, { smoke = 0x55ee77, vest = VEST.green, active = true, label = 'BERGUNG' } = {}) {
    const g = m.g;
    this.m = m; this.key = key; this.label = label;
    this.pos = new THREE.Vector3(x, g.terrain.height(x, z), z);
    this.total = n; this.smokeColor = smoke; this.smokeAcc = 0; this.progress = 0;
    m.st.picked[key] = 0;
    m.st.active[key] = active ? 1 : 0;
    this.people = [];
    for (let i = 0; i < n; i++) {
      const p = makePerson(vest), a = i / n * Math.PI * 2, r = 3 + Math.random() * 3;
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      p.position.set(px, g.terrain.height(px, pz), pz); p.rotation.y = Math.random() * 6;
      g.scene.add(p); g.missionObjects.push(p); this.people.push(p);
    }
  }

  get picked() { return this.m.st.picked[this.key] || 0; }
  get done() { return this.picked >= this.total; }
  get active() { return !!this.m.st.active[this.key]; }

  // every device: smoke, waving, remove the people already aboard
  visual(dt) {
    const g = this.m.g, t = this.m.time;
    while (this.people.length > this.total - this.picked) { const p = this.people.pop(); g.scene.remove(p); }
    for (const p of this.people) {
      const d = g.playerPos.distanceTo(p.position);
      p.rotation.y = Math.atan2(g.playerPos.x - p.position.x, g.playerPos.z - p.position.z);
      const w = d < 700 ? Math.sin(t * 8 + p.userData.phase) * 0.6 : 0;
      p.userData.arm.rotation.z = Math.PI - 0.4 + w; p.userData.arm2.rotation.z = -Math.PI + 0.4 - w * 0.6;
    }
    if (this.done) return;
    this.smokeAcc += dt;
    while (this.smokeAcc > 0.08) {
      this.smokeAcc -= 0.08;
      g.effects.spawn(this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2)), new THREE.Vector3((Math.random() - 0.5) * 1.5, 4 + Math.random() * 2, (Math.random() - 0.5) * 1.5),
        { color: this.smokeColor, size: 3.5, grow: 9, life: 9, opacity: 0.75, drag: 0.25, lift: 0.8 });
    }
  }

  // authority only: hoist for any Apache hovering low and slow above the site
  update(dt, helis) {
    const m = this.m, g = m.g;
    if (this.done || !this.active) return;
    for (const h of helis) {
      const r = Math.hypot(h.pos.x - this.pos.x, h.pos.z - this.pos.z);
      const sp = Math.hypot(h.vel.x, h.vel.z);
      const agl = h.pos.y - g.terrain.height(h.pos.x, h.pos.z) - 1.6;
      const pax = m.st.pax[h.id] || 0;
      if (r < 30 && agl < 25 && sp < 8 && pax < 8) {
        this.progress += dt / (agl < 1.5 ? 1 : 2.2);
        m.st.hoist[h.id] = Math.min(1, this.progress);
        if (this.progress >= 1) {
          this.progress = 0;
          m.st.picked[this.key] = this.picked + 1; m.st.pax[h.id] = pax + 1;
          g.audio.beep(1200, 0.1, 0.1); g.audio.beep(1600, 0.1, 0.08);
          m.say('WINDE', `${this.label}: Person an Bord (${this.picked}/${this.total}).`, 2.5);
        }
        return;
      }
      if (r < 140 && !this.warned) { this.warned = true; g.hudMessage(pax >= 8 ? 'KABINE VOLL – ZUR FOB' : 'TIEF (< 25 M) UND LANGSAM SCHWEBEN: WINDE', 3); }
      if (r > 250) this.warned = false;
    }
    this.progress = Math.max(0, this.progress - dt * 0.2);
  }
}

// ---------------------------------------------------------------- scenarios
const dead = (list) => list.filter((u) => !u.alive).length;
const alive = (list) => list.filter((u) => u.alive).length;
const P = (x, z) => [x, z];

const SCENARIOS = {
  rescue: {
    objectives: [{ id: 'pick' }, { id: 'deliver', rtb: true }],
    setup(m) { const s = SITES.hikers; this.site = m.addSite('hikers', s.x, s.z, 4, { label: 'BERGSTEIGER' }); },
    status(m) {
      return [
        { text: `Bergsteiger bergen (${this.site.picked}/4)`, done: this.site.done },
        { text: `Zur FOB bringen und landen (${m.st.rescued}/4)`, done: m.st.rescued >= 4 },
      ];
    },
    nav(m) { return this.site.done && !m.anyPax() ? null : !this.site.done && !m.localPax() ? [this.site.label, this.site.pos] : ['FOB FALKE', SITES.fob]; },
    update(m) { if (m.st.rescued >= 4) return 'success'; return null; },
    start: 'Turm Falke: Rotor 1, Seilschaft am Westgrat, grüner Rauch. Tief und langsam anfliegen, Winde klar.',
  },

  convoy: {
    objectives: [{ id: 'trucks', combat: true }, { id: 'escaped', optional: true }],
    setup(m) {
      const d = SITES.compound;
      const path = [P(d.x, d.z), ...ROAD_BRANCH.slice().reverse().slice(1), ...ROAD.slice(ROAD.findIndex((p) => p[0] === 300))];
      this.trucks = [];
      for (let i = 0; i < 4; i++) {
        const u = m.U('truck', d.x + 12 + i * 14, d.z - 10 - i * 10, { group: 'convoy', path, pathT: 0.002 + i * 0.004, speed: 0 });
        u.startDelay = 8 + i * 3.5; this.trucks.push(u);
      }
      this.tank = m.U('tank', d.x - 10, d.z + 10, { group: 'convoy', path, pathT: 0.02, speed: 0 }); this.tank.startDelay = 5;
      this.movers = [...this.trucks, this.tank];
      m.ring('zu23', d, 2, 70, 0.5);
      m.U('fueltank', d.x + 30, d.z + 40); m.U('fueltank', d.x + 40, d.z + 28);
      m.U('tent', d.x - 30, d.z - 40); m.U('tent', d.x - 45, d.z - 25);
      m.st.esc = 0;
    },
    status(m) {
      return [
        { text: `LKW zerstören (${dead(this.trucks)}/4)`, done: dead(this.trucks) === 4 },
        { text: `Entkommen: ${m.st.esc} (max. 1)`, done: false, warn: m.st.esc > 0 },
      ];
    },
    nav() { const t = this.trucks.find((u) => u.alive); return t ? ['KONVOI', t.pos] : null; },
    update(m, dt) {
      for (const u of this.movers) {
        if (u.startDelay > 0) { u.startDelay -= dt; if (u.startDelay <= 0 && u.alive) u.speed = u.type === 'tank' ? 6.5 : 7.5; }
      }
      for (const u of this.trucks) if (u.alive && u.arrived && !u.counted) { u.counted = true; u.alive = false; u.root.visible = false; m.st.esc++; m.g.hudMessage('EIN LKW IST ENTKOMMEN!', 2.5); }
      if (m.st.esc > 1) return 'fail:Zu viele LKW entkommen';
      if (this.trucks.every((u) => !u.alive)) return m.st.esc ? 'success' : 'success';
      return null;
    },
    start: 'Magic: Rotor 1, Konvoi verlässt das Depot beim Gehöft Hammer, vier LKW und ein Panzer. Abfangen!',
  },

  downed: {
    objectives: [{ id: 'pick' }, { id: 'deliver', rtb: true }, { id: 'enemies', optional: true, combat: true }],
    setup(m) {
      const c = SITES.crash, g = m.g;
      this.site = m.addSite('crew', c.x, c.z, 2, { smoke: 0xff4433, vest: VEST.red, label: 'CREW' });
      const w = makeWreck(); const wx = c.x + 22, wz = c.z + 10;
      w.position.set(wx, g.terrain.height(wx, wz) + 1, wz); w.rotation.set(0.15, 2.2, 1.0); g.scene.add(w); g.missionObjects.push(w);
      g.effects.addBurning(w.position.clone(), 99999);
      this.defenders = [m.U('zu23', c.x + 300, c.z - 140), m.U('zu23', c.x - 280, c.z + 120)];
      const t1 = m.U('tank', c.x + 480, c.z + 240, { path: [P(c.x + 480, c.z + 240), P(c.x + 70, c.z + 50)], pathT: 0.001, speed: 4 });
      const t2 = m.U('tank', c.x - 420, c.z - 300, { path: [P(c.x - 420, c.z - 300), P(c.x - 60, c.z - 40)], pathT: 0.001, speed: 4 });
      this.defenders.push(t1, t2);
      m.st.wave = 0;
    },
    spawnWave(m, k) { if (k === 1) { const c = SITES.crash; this.defenders.push(m.U('hind', c.x + 1100, c.z - 900, { alt: 120 })); m.g.hudMessage('FEINDLICHER HUBSCHRAUBER IM ANFLUG!', 3); } },
    status(m) {
      return [
        { text: `Crew bergen (${this.site.picked}/2)`, done: this.site.done },
        { text: `Zur FOB bringen und landen (${m.st.rescued}/2)`, done: m.st.rescued >= 2 },
        { text: `Optional: Feinde (${dead(this.defenders)}/${this.defenders.length})`, done: alive(this.defenders) === 0 },
      ];
    },
    nav(m) { return !this.site.done && !m.localPax() ? ['CREW', this.site.pos] : ['FOB FALKE', SITES.fob]; },
    update(m) {
      if (this.site.picked > 0 && m.st.wave < 1) m.nextWave();
      if (m.st.rescued >= 2) return 'success';
      return null;
    },
    start: 'Magic: Rotor 1, Absturzstelle im Osttal, roter Rauch. Feindliche Panzer rücken an, beeilen Sie sich.',
  },

  flak: {
    objectives: [{ id: 'radar', combat: true }, { id: 'sams', combat: true }, { id: 'helis', optional: true }],
    setup(m) {
      const r = SITES.radar;
      this.radar = m.U('radar', r.x, r.z, { name: 'RADARSTATION' });
      this.radar.maxHp = this.radar.hp = 260;
      this.sams = [m.U('sam', r.x + 45, r.z - 35), m.U('sam', r.x - 50, r.z + 30)];
      for (const s of this.sams) s.range = 3600;
      m.ring('zu23', r, 3, 80, 0.3);
      m.U('bunker', r.x + 25, r.z + 40);
      this.helis = [
        m.U('hind', r.x + 300, r.z + 300, { alt: 100, patrol: { x: r.x, z: r.z }, aggro: 1400 }),
        m.U('hind', r.x + 900, r.z + 1400, { alt: 90, patrol: { x: -1200, z: -2400 }, aggro: 1400 }),
      ];
    },
    status() {
      return [
        { text: 'Radarstation zerstören', done: !this.radar.alive },
        { text: `SAM-Werfer zerstören (${dead(this.sams)}/2)`, done: alive(this.sams) === 0 },
        { text: `Optional: Kampfhubschrauber (${dead(this.helis)}/2)`, done: alive(this.helis) === 0 },
      ];
    },
    nav() { const t = this.radar.alive ? this.radar : this.sams.find((u) => u.alive); return t ? [t.name, t.pos] : null; },
    update() { if (!this.radar.alive && alive(this.sams) === 0) return 'success'; return null; },
    start: 'Magic: Rotor 1, SAM-Aktivität im Nordwesten. Tief fliegen, Deckung im Gelände nutzen.',
  },

  fortress: {
    objectives: [{ id: 'bunkers', combat: true }, { id: 'pick' }, { id: 'deliver', rtb: true }],
    setup(m) {
      const f = SITES.fortress;
      this.bunkers = [0, 1, 2].map((i) => { const a = 0.4 + i / 3 * Math.PI * 2; return m.U('bunker', f.x + Math.cos(a) * 70, f.z + Math.sin(a) * 70, { heading: -a }); });
      for (const b of this.bunkers) { b.maxHp = b.hp = 360; }
      this.sams = [m.U('sam', f.x + 115, f.z + 20), m.U('sam', f.x - 105, f.z - 50)];
      for (const s of this.sams) s.range = 3200;
      m.ring('zu23', f, 4, 110, 1);
      m.U('tank', f.x + 40, f.z - 80);
      for (let i = 0; i < 4; i++) m.U('tent', f.x - 30 + i * 15, f.z + 45);
      this.site = m.addSite('hostages', f.x, f.z, 6, { smoke: 0xffd34a, vest: VEST.yellow, active: false, label: 'GEISELN' });
      m.st.wave = 0; m.st.waveT = 30;
    },
    spawnWave(m, k) {
      const f = SITES.fortress;
      for (let i = 0; i < Math.min(k, 2); i++) {
        const a = k * 1.7 + i * 2.4;
        m.U('hind', f.x + Math.cos(a) * 1400, f.z + Math.sin(a) * 1400, { alt: 120, aggro: 3000 });
      }
      m.g.hudMessage(`WELLE ${k}: FEINDLICHE HUBSCHRAUBER!`, 3);
    },
    status(m) {
      return [
        { text: `Bunker zerstören (${dead(this.bunkers)}/3)`, done: alive(this.bunkers) === 0 },
        { text: `Geiseln befreien (${this.site.picked}/6)`, done: this.site.done },
        { text: `Zur FOB bringen und landen (${m.st.rescued}/6)`, done: m.st.rescued >= 6 },
      ];
    },
    nav(m) {
      if (alive(this.bunkers)) { const b = this.bunkers.find((u) => u.alive); return ['BUNKER', b.pos]; }
      return !this.site.done && m.localPax() < 8 ? ['GEISELN', this.site.pos] : ['FOB FALKE', SITES.fob];
    },
    update(m, dt) {
      if (!this.site.active && alive(this.bunkers) === 0) { m.st.active.hostages = 1; m.say('MAGIC', 'Magic: Bunker ausgeschaltet – Geiseln im Hof bergen!', 4); }
      m.st.waveT -= dt;
      if (m.st.waveT <= 0 && m.st.wave < 3) { m.st.waveT = 70; m.nextWave(); }
      if (m.st.rescued >= 6) return 'success';
      return null;
    },
    start: 'Magic: Rotor 1, Festung im Nordosten. Erst die Bunker, dann die Geiseln. Viel Glück.',
  },
};

// ---------------------------------------------------------------- mission
export class ScenarioMission extends Mission {
  constructor(game, id, def) {
    super(game);
    this.id = id;
    this.def = Object.create(def); // per-run state lives on this copy
    this.meta = MISSIONS.find((x) => x.id === id);
    this.clearance = true; // no tower step in these missions
    this.st = { picked: {}, active: {}, pax: {}, hoist: {}, rescued: 0, wave: 0 };
    this.sites = [];
    this.waypoints = [{ name: 'ZIEL', x: SITES.fob.x, z: SITES.fob.z }];
    this.current = 0;
  }

  // helpers used by the scenario setups
  U(type, x, z, o = {}) { const g = this.g; const u = makeUnit(g.scene, g.terrain, type, x, z, o); u.nid = g.units.length; g.units.push(u); return u; }
  ring(type, c, n, r, a0 = 0) { const out = []; for (let i = 0; i < n; i++) { const a = a0 + i / n * Math.PI * 2; out.push(this.U(type, c.x + Math.cos(a) * r, c.z + Math.sin(a) * r)); } return out; }
  addSite(key, x, z, n, o) { const s = new RescueSite(this, key, x, z, n, o); this.sites.push(s); return s; }
  nextWave() { this.st.wave++; this.def.spawnWave?.(this, this.st.wave); this.wavesSpawned = this.st.wave; }

  localId() { const C = this.g.coop; return C?.inGame ? C.heliId : 'a1'; }
  localPax() { return this.st.pax[this.localId()] || 0; }
  anyPax() { return Object.values(this.st.pax).some((n) => n > 0); }

  spawn() {
    this.def.setup(this);
    this.objectives = this.def.objectives.map((o) => ({ ...o, text: '', done: false }));
    this.refresh();
    this.wavesSpawned = this.st.wave || 0;
    const C = this.g.coop;
    if (!C?.inGame || C.isHost) setTimeout(() => { if (this.g.mission === this && !this.result) this.say(this.def.start.startsWith('Turm') ? 'TURM' : 'MAGIC', this.def.start, 6); }, 2500);
  }

  get activeObjective() { return this.objectives.find((o) => !o.done && !o.optional); }

  helis() {
    const g = this.g, C = g.coop;
    if (C?.inGame) return C.helis();
    return g.player.dead ? [] : [{ id: 'a1', pos: g.playerPos, vel: g.heliVel, local: true }];
  }

  refresh() {
    const s = this.def.status(this);
    s.forEach((x, i) => {
      const o = this.objectives[i]; if (!o) return;
      o.text = x.text; o.warn = !!x.warn;
      if (x.done && !o.done && !o.optional) this.complete(o.id);
      else if (x.done && !o.done) { o.done = true; }
    });
    const nv = this.def.nav(this);
    if (nv) { this.waypoints[0] = { name: nv[0], x: nv[1].x, z: nv[1].z }; this.current = 0; } else this.current = 1;
  }

  // every device (co-op clients too)
  visual(dt) {
    for (const s of this.sites) s.visual(dt);
    const id = this.localId();
    this.hoistLocal = this.st.hoist[id] || 0;
    this.st.hoist[id] = Math.max(0, (this.st.hoist[id] || 0) - dt * 0.6);
  }

  update(dt) {
    const g = this.g, o = g.sim.phys.out;
    this.time += dt;
    if (this.radio.txT > 0) { this.radio.txT -= dt; if (this.radio.txT <= 0) this.radio.tx = false; }
    this.visual(dt);
    if (this.result) return;
    if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) {
      for (const u of g.units) if (!u.known && u.alive && u.pos.distanceTo(g.playerPos) < 2500 && g.terrain.lineOfSight(g.playerPos, u.center(new THREE.Vector3()), 1)) u.known = true;
    }
    const helis = this.helis();
    for (const s of this.sites) s.update(dt, helis);
    // unloading at the FOB: landed and slow on the base
    this.unloadAcc = (this.unloadAcc || 0) + dt;
    if (this.unloadAcc > 0.5) {
      this.unloadAcc = 0;
      for (const h of helis) {
        const pax = this.st.pax[h.id] || 0; if (!pax) continue;
        const agl = h.pos.y - g.terrain.height(h.pos.x, h.pos.z) - 1.6;
        if (Math.hypot(h.pos.x - SITES.fob.x, h.pos.z - SITES.fob.z) < 70 && agl < 1.2 && Math.hypot(h.vel.x, h.vel.z) < 1.5) {
          this.st.pax[h.id] = pax - 1; this.st.rescued++; g.audio.beep(900, 0.08, 0.1);
          if (this.st.pax[h.id] === 0) this.say('TURM', `Turm Falke: Gerettete übernommen, insgesamt ${this.st.rescued}.`, 3);
        }
      }
    }
    const r = this.def.update(this, dt);
    this.refresh();
    // FOB / FARP service as in the main campaign
    const pos = o.pos;
    const atFarp = Math.hypot(pos.x - SITES.farp.x, pos.z - SITES.farp.z) < 45;
    const atFob = Math.hypot(pos.x - SITES.fob.x, pos.z - SITES.fob.z) < 70;
    this.servicing = false;
    if (!o.weightOnWheels && o.agl > 10) this.hasFlown = true;
    if (this.hasFlown && (atFarp || atFob) && o.weightOnWheels && o.groundSpeed < 0.5) this.service(dt, atFob);
    if (r === 'success') { for (const ob of this.objectives) if (!ob.optional) this.complete(ob.id); this.finish(true); return; }
    if (r && r.startsWith('fail')) { this.finish(false, r.split(':')[1] || null); return; }
    if (g.sim.damage.destroyed && !(g.coop?.active && g.coop.anyOtherHeliAlive())) this.finish(false, g.sim.damage.destroyCause);
  }

  // co-op: the host shares the mission state, clients replay unit spawns
  netState() { return { ...this.st, hoist: { ...this.st.hoist } }; }
  applyNetState(ms) {
    const keep = this.st.hoist;
    for (const k of ['picked', 'active', 'pax']) if (ms[k] && typeof ms[k] === 'object') this.st[k] = { ...ms[k] };
    for (const k of ['rescued', 'wave', 'esc', 'waveT']) if (typeof ms[k] === 'number') this.st[k] = ms[k];
    this.st.hoist = { ...keep, ...(ms.hoist || {}) };
    while ((this.wavesSpawned || 0) < this.st.wave) { this.wavesSpawned = (this.wavesSpawned || 0) + 1; this.def.spawnWave?.(this, this.wavesSpawned); }
    this.refresh();
  }
}
