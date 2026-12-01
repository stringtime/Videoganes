// Online co-op: up to two Apaches with a pilot and a gunner each.
//
// Transport: the artifact "room" capability (presence only -- every viewer
// may set presence, and presence always carries absolute state, so lost
// updates heal themselves). Inside a named room per mission code.
//
// Authority
//   pilot of each Apache  -> flight model of that Apache (pos, attitude,
//                            stores, damage), publishes it ~20x per second
//   gunner                -> mirrors the Apache from its pilot, aims and fires;
//                            reports ammunition used, the pilot books it
//   pilot of Apache 1     -> host: enemies, mission, radio, enemy fire;
//                            everyone reports hits on enemies to the host
// Every device simulates its own shots for hit detection; other devices
// replay them as effects only.
import * as THREE from 'three';

export const SEATS = ['a1p', 'a1g', 'a2p', 'a2g'];
export const SEAT_LABEL = { a1p: 'Apache 1 · Pilot', a1g: 'Apache 1 · Schütze', a2p: 'Apache 2 · Pilot', a2g: 'Apache 2 · Schütze' };
const GUNNER_EYE = { x: 0, y: 0.55, z: -2.95 };
const SEND_HZ = 20;
const INTERP_DELAY = 120; // ms
const R1 = (v) => Math.round(v * 10) / 10;
const R2 = (v) => Math.round(v * 100) / 100;
const R3 = (v) => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------------ transports
async function roomTransport(code) {
  const room = await window.claude?.use?.('room');
  if (!room) return null;
  let ch = room;
  try { ch = await room.join(`hs-${code}`); } catch { ch = room; }
  return {
    kind: 'room',
    presence: (p) => ch.presence(p).catch(() => {}),
    peers: () => ch.peers().filter((p) => p.kind === 'viewer'),
    connected: () => ch.connected(),
    leave: async () => { try { if (ch !== room) await ch.leave(); else await ch.presence({ hs: null }); } catch { /* gone */ } },
  };
}

// Local test transport (?netmock=1): tabs of one browser talk through BroadcastChannel
function mockTransport(code) {
  const bc = new BroadcastChannel(`hs-mock-${code}`);
  const me = Math.random().toString(36).slice(2, 10);
  let mine = {}; const others = new Map();
  let snap = [];
  const rebuild = () => {
    const now = Date.now();
    for (const [k, v] of others) if (now - v.seen > 4000) others.delete(k);
    snap = [{ peer: me, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: mine, updatedAt: now },
      ...[...others.entries()].map(([peer, v]) => ({ peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: v.presence, updatedAt: v.seen }))];
  };
  bc.onmessage = (e) => {
    const { peer, presence, bye } = e.data || {};
    if (!peer || peer === me) return;
    if (bye) others.delete(peer);
    else { const o = others.get(peer); others.set(peer, { presence: o && JSON.stringify(o.presence) === JSON.stringify(presence) ? o.presence : Object.freeze(presence), seen: Date.now() }); }
    rebuild();
  };
  const send = () => bc.postMessage({ peer: me, presence: mine });
  const iv = setInterval(() => { send(); rebuild(); }, 700);
  rebuild();
  return {
    kind: 'mock',
    presence: async (p) => { mine = Object.freeze({ ...mine, ...p }); for (const k of Object.keys(p)) if (p[k] === null) { const c = { ...mine }; delete c[k]; mine = Object.freeze(c); } rebuild(); send(); },
    peers: () => snap,
    connected: () => true,
    leave: async () => { clearInterval(iv); bc.postMessage({ peer: me, bye: true }); bc.close(); },
  };
}

// ------------------------------------------------------------------ snapshot buffer
class Track {
  constructor() { this.buf = []; this.last = null; }
  push(state) {
    if (state === this.last) return;
    this.last = state;
    this.buf.push({ t: performance.now(), s: state });
    if (this.buf.length > 12) this.buf.shift();
  }
  // interpolated heli state at render time
  sample(out) {
    const b = this.buf; if (!b.length) return null;
    const t = performance.now() - INTERP_DELAY;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > t) i--;
    const A = b[Math.max(0, i - 1)], B = b[i];
    const a = A.s, c = B.s;
    let f = B.t === A.t ? 1 : (t - A.t) / (B.t - A.t);
    if (f > 1) { // extrapolate a little with velocity
      const dt = Math.min(0.25, (t - B.t) / 1000);
      out.pos.set(c[0] + c[7] * dt, c[1] + c[8] * dt, c[2] + c[9] * dt);
      out.q.set(c[3], c[4], c[5], c[6]);
    } else {
      f = Math.max(0, f);
      out.pos.set(a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, a[2] + (c[2] - a[2]) * f);
      out.q.set(a[3], a[4], a[5], a[6]).slerp(out._q.set(c[3], c[4], c[5], c[6]), f);
    }
    out.vel.set(c[7], c[8], c[9]); out.nr = c[10]; out.flags = c[11];
    return out;
  }
}
const heliSample = () => ({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), _q: new THREE.Quaternion(), vel: new THREE.Vector3(), nr: 0, flags: 0 });

// ------------------------------------------------------------------ co-op session
export class Coop {
  constructor(game) {
    this.g = game;
    this.active = false; // a session is joined
    this.code = null; this.seat = null; this.seatT = 0;
    this.status = 'offline';
    this.tracks = {}; // heliId -> Track
    this.remote = {}; // heliId -> { model, label, sample }
    this.seq = 0; this.shots = []; this.hits = []; this.radioReq = null; this.radioOut = [];
    this.used = [0, 0, 0, 0]; // gunner: rounds, rockets, missiles, flare requests
    this.seenUsed = {}; // pilot: last gunner counters applied, per peer
    this.seen = {}; // per peer: last processed seq of shots / hits / radio / enemy hits
    this.enemyShots = []; this.enemyHits = []; this.flareCount = 0; this.remoteFlares = {};
    this.lastSend = 0; this.epoch = 0; this.myEpoch = 0;
    this.listeners = new Set();
  }

  get heliId() { return this.seat ? this.seat.slice(0, 2) : null; }
  get role() { return this.seat?.endsWith('g') ? 'gunner' : 'pilot'; }
  get isHost() { return this.active && this.seat === 'a1p'; }
  get isGunner() { return this.active && this.inGame && this.role === 'gunner'; }
  get eyeLocal() { return this.isGunner ? GUNNER_EYE : null; }
  onChange(fn) { this.listeners.add(fn); }
  emitChange() { for (const f of this.listeners) f(this); }

  async join(code) {
    code = String(code || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
    if (!code) throw new Error('Bitte einen Einsatz-Code eingeben.');
    if (this.active) await this.leave();
    const mock = new URLSearchParams(location.search).get('netmock');
    this.t = mock ? mockTransport(code) : await roomTransport(code);
    if (!this.t) { this.status = 'unavailable'; this.emitChange(); throw new Error('Online-Verbindung ist in dieser Ansicht nicht verfügbar (nur in claude.ai mit Zugriff auf dieses Artefakt).'); }
    this.code = code; this.active = true; this.seat = null; this.inGame = false; this.status = 'lobby';
    this.publish(true);
    this.emitChange();
    try { this.user = await window.claude?.use?.('user'); } catch { this.user = null; }
  }

  async leave() {
    if (!this.active) return;
    this.active = false; this.inGame = false; this.seat = null; this.status = 'offline';
    for (const id of Object.keys(this.remote)) this.dropRemote(id);
    await this.t?.leave(); this.t = null;
    this.emitChange();
  }

  peers() { return this.t ? this.t.peers().filter((p) => p.presence?.hs?.c === this.code) : []; }
  others() { return this.peers().filter((p) => !p.sameTab); }

  // who sits where (earliest claim wins a contested seat)
  seating() {
    const map = {};
    for (const p of this.peers()) {
      const h = p.presence.hs; if (!h || !SEATS.includes(h.seat)) continue;
      const cur = map[h.seat];
      if (!cur || h.st < cur.presence.hs.st || (h.st === cur.presence.hs.st && p.peer < cur.peer)) map[h.seat] = p;
    }
    return map;
  }

  takeSeat(seat) {
    if (!this.active || this.inGame) return;
    const occ = this.seating()[seat];
    if (occ && !occ.sameTab) return;
    this.seat = seat === this.seat ? null : seat; this.seatT = Date.now();
    this.publish(true); this.emitChange();
  }

  hostPeer() { return this.seating().a1p || null; }

  async names(peers) {
    const ids = peers.map((p) => p.by).filter(Boolean);
    if (!this.user || !ids.length) return {};
    try { return await this.user.profiles(ids); } catch { return {}; }
  }

  // host starts (or restarts) the mission for everyone
  hostStart(opts) { this.epoch = Date.now(); this.hostOpts = { ...opts, helis: this.seating().a2p ? 2 : 1 }; this.publish(true); return this.hostOpts; }

  // ------------------------------------------------------------ per frame
  update(dt) {
    if (!this.active || !this.t) return;
    const g = this.g;
    const seats = this.seating();
    // lost a contested seat
    if (this.seat && seats[this.seat] && !seats[this.seat].sameTab) { this.seat = null; this.emitChange(); g.hudMessage('PLATZ WAR SCHON BESETZT', 2.5); }
    const host = seats.a1p;
    const hg = host?.presence.hs?.game;
    // follow the host into a mission
    if (!this.isHost && this.seat && hg && hg.ep !== this.myEpoch) { this.myEpoch = hg.ep; g.startCoopMission(hg.o); }
    if (this.isHost) this.myEpoch = this.epoch;
    // tracks of both Apaches
    for (const id of ['a1', 'a2']) {
      const pp = seats[`${id}p`];
      const st = pp?.presence.hs?.h;
      if (!pp || pp.sameTab || !st) { if (this.tracks[id] && !pp) { delete this.tracks[id]; this.dropRemote(id); } continue; }
      (this.tracks[id] ||= new Track()).push(st);
    }
    if (this.inGame && g.state === 'play') {
      this.applyRemoteHelis(seats);
      if (this.isGunner) this.mirrorOwnHeli(seats);
      else this.applyCrew(seats);
      this.applyShots();
      if (this.isHost) { this.applyClientReports(); this.hostRemoteFlares(seats); }
      else this.applyHostWorld(host);
    }
    const now = performance.now();
    if (now - this.lastSend > 1000 / SEND_HZ) { this.lastSend = now; this.publish(); }
    this.statusLine(seats);
  }

  statusLine(seats) {
    const el = document.getElementById('coopBar'); if (!el) return;
    const show = this.active && this.inGame && this.g.state === 'play';
    el.hidden = !show; if (!show) return;
    const crew = SEATS.filter((s) => seats[s]).map((s) => (s === this.seat ? `<b>${SEAT_LABEL[s]} (du)</b>` : SEAT_LABEL[s])).join(' · ');
    const txt = `KOOP ${this.code.toUpperCase()} · ${this.t.connected() ? '' : 'VERBINDUNG UNTERBROCHEN · '}${crew}`;
    if (txt !== this.lastBar) { this.lastBar = txt; el.innerHTML = txt; }
  }

  // ------------------------------------------------------------ publish
  publish(force = false) {
    if (!this.t) return;
    const g = this.g;
    const hs = { c: this.code, seat: this.seat, st: this.seatT, v: 1, ep: this.myEpoch };
    if (this.isHost && this.epoch) hs.game = { ep: this.epoch, o: this.hostOpts };
    if (this.inGame && g.state === 'play') {
      const ph = g.sim.phys;
      if (this.role === 'pilot') {
        const p = ph.pos, q = ph.q, v = ph.vel;
        hs.h = [R2(p.x), R2(p.y), R2(p.z), R3(q.x), R3(q.y), R3(q.z), R3(q.w), R1(v.x), R1(v.y), R1(v.z), R2(ph.out.nr || 0),
          (g.sim.sys.antiCollision ? 1 : 0) | (g.sim.sys.landingLight ? 2 : 0) | (g.player.dead ? 4 : 0)];
        hs.s = ph.stations.map((s) => (s.jettisoned ? -1 : s.count));
        hs.g = ph.gunRounds; hs.f = ph.flares; hs.fl = this.flareCount;
        hs.ack = this.ackFor || null;
        hs.dmg = Math.round(g.sim.damage.overall() * 100);
      } else hs.used = this.used;
      if (this.shots.length) hs.sh = this.shots;
      if (!this.isHost && this.hits.length) hs.hit = this.hits;
      if (this.radioReq) hs.rr = this.radioReq;
      if (this.isHost) hs.w = this.worldState();
    }
    const json = JSON.stringify(hs);
    if (!force && json === this.lastJson) return;
    this.lastJson = json;
    this.t.presence({ hs });
  }

  // ------------------------------------------------------------ shots (effects for others)
  recordShot(kind, pos, vel, target) {
    if (!this.active || !this.inGame) return;
    this.shots.push([++this.seq, kind, R1(pos.x), R1(pos.y), R1(pos.z), Math.round(vel.x), Math.round(vel.y), Math.round(vel.z), target?.nid ?? -1]);
    if (this.shots.length > 10) this.shots.shift();
  }

  applyShots() {
    const w = this.g.weapons;
    for (const p of this.others()) {
      const sh = p.presence.hs?.sh; if (!Array.isArray(sh)) continue;
      const key = `sh:${p.peer}`; const last = this.seen[key] ?? -1;
      let max = last;
      for (const s of sh) {
        if (!Array.isArray(s) || s[0] <= last) continue;
        max = Math.max(max, s[0]);
        if (last < 0) continue; // first sight of this peer: don't replay history
        w.spawnFx(s[1], new THREE.Vector3(s[2], s[3], s[4]), new THREE.Vector3(s[5], s[6], s[7]), this.g.units[s[8]] || null);
      }
      this.seen[key] = max;
    }
  }

  // ------------------------------------------------------------ hits on enemies (clients -> host)
  reportHit(unit, dmg) {
    this.hits.push([++this.seq, unit.nid, Math.round(dmg)]);
    if (this.hits.length > 24) this.hits.shift();
  }

  applyClientReports() {
    const g = this.g;
    for (const p of this.others()) {
      const h = p.presence.hs; if (!h || h.ep !== this.epoch) continue;
      const key = `hit:${p.peer}`; const last = this.seen[key] ?? 0;
      let max = last;
      for (const x of Array.isArray(h.hit) ? h.hit : []) {
        if (!Array.isArray(x) || x[0] <= last) continue;
        max = Math.max(max, x[0]);
        const u = g.units[x[1]];
        if (u && u.alive) u.damage(Math.min(1000, Math.max(0, Number(x[2]) || 0)), g, true);
      }
      this.seen[key] = max;
      // radio requests
      if (Array.isArray(h.rr) && h.rr[0] !== this.seen[`rr:${p.peer}`]) {
        const first = this.seen[`rr:${p.peer}`] === undefined;
        this.seen[`rr:${p.peer}`] = h.rr[0];
        if (!first && typeof h.rr[1] === 'string' && g.mission.radioOptions().some((o) => o[1] === h.rr[1])) g.mission.transmit(h.rr[1]);
      }
    }
  }

  requestRadio(action) { this.radioReq = [++this.seq, action]; }

  // ------------------------------------------------------------ crew: pilot side
  applyCrew(seats) {
    const g = this.g;
    const gun = seats[`${this.heliId}g`];
    if (!gun || gun.sameTab) return;
    const u = gun.presence.hs?.used; if (!Array.isArray(u)) return;
    const key = gun.peer;
    const prev = this.seenUsed[key];
    if (!prev) { this.seenUsed[key] = u.slice(); this.ackFor = u.slice(); return; }
    const ph = g.sim.phys;
    const d = u.map((v, i) => Math.max(0, (Number(v) || 0) - prev[i]));
    if (d[0]) ph.gunRounds = Math.max(0, ph.gunRounds - d[0]);
    for (let k = 0; k < d[1]; k++) g.weapons.take('rockets');
    for (let k = 0; k < d[2]; k++) g.weapons.take('missiles');
    if (d[3]) g.weapons.dropFlares();
    this.seenUsed[key] = u.slice(); this.ackFor = u.slice();
  }

  // ------------------------------------------------------------ crew: gunner side
  mirrorOwnHeli(seats) {
    const g = this.g, ph = g.sim.phys;
    const pilot = seats[`${this.heliId}p`];
    const tr = this.tracks[this.heliId];
    const s = tr && tr.sample(this.own || (this.own = heliSample()));
    if (!pilot || !s) { g.player.dead = false; return; }
    ph.pos.x = s.pos.x; ph.pos.y = s.pos.y; ph.pos.z = s.pos.z;
    ph.q.x = s.q.x; ph.q.y = s.q.y; ph.q.z = s.q.z; ph.q.w = s.q.w;
    ph.vel.x = s.vel.x; ph.vel.y = s.vel.y; ph.vel.z = s.vel.z;
    ph.omegaR = s.nr * g.sim.def.rotor.omega;
    for (const e of ph.engines) { e.ng = Math.max(e.ng || 0, s.nr * 0.97); e.running = s.nr > 0.5; if (s.nr > 0.9) e.lever = 'FLY'; }
    g.sim.sys.antiCollision = !!(s.flags & 1); g.sim.sys.landingLight = !!(s.flags & 2);
    g.player.dead = !!(s.flags & 4);
    // stores = pilot's count minus what the pilot has not booked yet
    const h = pilot.presence.hs;
    const ack = Array.isArray(h.ack) ? h.ack : this.used;
    const out = this.used.map((v, i) => Math.max(0, v - (Number(ack[i]) || 0)));
    if (Array.isArray(h.s)) {
      const pend = { rockets: out[1], missiles: out[2] };
      ph.stations.forEach((st, i) => {
        const c = Number(h.s[i]);
        st.jettisoned = c < 0; st.count = Math.max(0, c);
      });
      for (const type of ['rockets', 'missiles']) {
        let n = pend[type];
        for (const st of ph.stations) { while (n > 0 && st.type === type && st.count > 0) { st.count--; n--; } }
      }
    }
    if (typeof h.g === 'number') ph.gunRounds = Math.max(0, h.g - out[0]);
    if (typeof h.f === 'number') ph.flares = h.f;
    ph.computeOutputs(g.atm, null);
  }

  // gunner books ammunition use for the pilot
  use(kind, n = 1) { if (this.isGunner) this.used[kind] += n; }

  // ------------------------------------------------------------ other Apache(s)
  applyRemoteHelis(seats) {
    for (const id of ['a1', 'a2']) {
      if (id === this.heliId) { this.dropRemote(id); continue; }
      const tr = this.tracks[id];
      if (!tr) { this.dropRemote(id); continue; }
      const r = this.remote[id] || this.makeRemote(id);
      const s = tr.sample(r.sample);
      if (!s) continue;
      r.model.group.position.copy(s.pos); r.model.group.quaternion.copy(s.q);
      r.angle += s.nr * this.g.sim.def.rotor.omega * this.g.lastDt;
      r.model.update({ nr: s.nr, angle: r.angle, cockpit: false });
      r.model.antiCol.visible = (s.flags & 1) && Math.floor(performance.now() / 600) % 2 === 0;
      r.dead = !!(s.flags & 4);
      r.label.position.set(s.pos.x, s.pos.y + 4, s.pos.z);
      const pp = seats[`${id}p`]; const st = pp?.presence.hs?.s;
      if (Array.isArray(st) && JSON.stringify(st) !== r.storesKey) {
        r.storesKey = JSON.stringify(st);
        r.model.setStores(this.g.sim.phys.stations.map((s0, i) => ({ ...s0, store: st[i] < 0 ? 'empty' : s0.store, jettisoned: st[i] < 0 })));
      }
    }
  }

  makeRemote(id) {
    const g = this.g;
    const model = g.makeApache();
    model.setCockpitView(false);
    g.scene.add(model.group);
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
    x.font = 'bold 34px "Share Tech Mono", monospace'; x.textAlign = 'center'; x.fillStyle = '#7cff8e'; x.strokeStyle = 'rgba(0,0,0,.8)'; x.lineWidth = 6;
    const t = id === 'a1' ? 'APACHE 1' : 'APACHE 2'; x.strokeText(t, 128, 44); x.fillText(t, 128, 44);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true, fog: false }));
    label.scale.set(0.12, 0.03, 1); label.renderOrder = 20; g.scene.add(label);
    return (this.remote[id] = { model, label, sample: heliSample(), angle: Math.random() * 6 });
  }

  dropRemote(id) {
    const r = this.remote[id]; if (!r) return;
    this.g.scene.remove(r.model.group); this.g.scene.remove(r.label);
    delete this.remote[id];
  }

  // Apache positions for the enemy AI (host): local one plus remote pilots
  helis() {
    const g = this.g, list = [];
    if (this.role === 'pilot' && !g.player.dead) list.push({ id: this.heliId, pos: g.playerPos, vel: g.heliVel, local: true, q: g.heli.quaternion });
    for (const [id, r] of Object.entries(this.remote)) if (!r.dead) list.push({ id, pos: r.sample.pos, vel: r.sample.vel, local: false, q: r.sample.q });
    return list;
  }

  nearestHeli(p) {
    let best = null, bd = Infinity;
    for (const h of this.helis()) { const d = h.pos.distanceTo(p); if (d < bd) { bd = d; best = h; } }
    return best;
  }

  anyOtherHeliAlive() { return Object.values(this.remote).some((r) => !r.dead); }

  // ------------------------------------------------------------ host world state
  enemyShot(from, vel, heliId, red) {
    this.enemyShots.push([++this.seq, R1(from.x), R1(from.y), R1(from.z), Math.round(vel.x), Math.round(vel.y), Math.round(vel.z), red ? 1 : 0]);
    if (this.enemyShots.length > 10) this.enemyShots.shift();
  }

  enemyHitRemote(heliId, local, dmg, cause) {
    this.enemyHits.push([++this.seq, heliId, R2(local.x), R2(local.y), R2(local.z), Math.round(dmg), cause === 'Rakete' ? 1 : 0]);
    if (this.enemyHits.length > 12) this.enemyHits.shift();
  }

  pushRadio(from, text, dur) { this.radioOut = [++this.seq, String(from).slice(0, 12), String(text).slice(0, 220), dur]; }

  worldState() {
    const g = this.g, m = g.mission;
    const units = g.units.map((u) => {
      const code = Math.max(0, Math.min(100, Math.round((u.hp / u.maxHp) * 100))) | (u.known ? 128 : 0) | (u.engaged ? 256 : 0);
      if (u.air) return [code, R1(u.pos.x), R1(u.pos.z), R2(u.heading), R1(u.pos.y), R2(u.hpitch), R2(u.hroll)];
      return u.path ? [code, R1(u.pos.x), R1(u.pos.z), R2(u.root.rotation.y)] : code;
    });
    return {
      u: units,
      es: this.enemyShots,
      em: g.weapons.missiles.filter((x) => x.owner === 'enemy').slice(0, 4).map((x) => [x.nid, R1(x.pos.x), R1(x.pos.y), R1(x.pos.z), Math.round(x.vel.x), Math.round(x.vel.y), Math.round(x.vel.z), x.tgtHeli || 'a1']),
      eh: this.enemyHits,
      ob: m.objectives.map((o) => (o.done ? (o.partial ? 2 : 1) : 0)),
      cur: m.current, cl: m.clearance ? 1 : 0,
      ms: m.netState ? m.netState() : null,
      res: m.result ? [m.result.success ? 1 : 0, m.result.cause || '', Math.round(m.result.time)] : null,
      rm: this.radioOut.length ? this.radioOut : null,
    };
  }

  applyHostWorld(host) {
    const g = this.g, w = host?.presence.hs?.w;
    if (!w) return;
    // units
    if (Array.isArray(w.u)) w.u.forEach((e, i) => {
      const u = g.units[i]; if (!u) return;
      const code = Array.isArray(e) ? e[0] : e;
      const hp = (code & 127) / 100 * u.maxHp;
      u.known = u.known || !!(code & 128); u.engaged = !!(code & 256);
      if (Array.isArray(e) && u.alive && u.air && e.length > 4) { u.pos.set(e[1], e[4], e[2]); u.heading = e[3]; u.hpitch = e[5] || 0; u.hroll = e[6] || 0; }
      else if (Array.isArray(e) && u.alive) { u.pos.set(e[1], g.terrain.height(e[1], e[2]), e[2]); u.root.position.copy(u.pos); u.root.rotation.y = e[3]; }
      if (u.alive && hp <= 0) u.die(g, !this.worldSeen);
      else if (u.alive) u.hp = hp;
    });
    this.worldSeen = true;
    // enemy fire (effects) and hits on my Apache
    const key = `es:${host.peer}`; const last = this.seen[key] ?? -1; let max = last;
    for (const s of Array.isArray(w.es) ? w.es : []) {
      if (s[0] <= last) continue; max = Math.max(max, s[0]);
      if (last >= 0) g.weapons.spawnFx(3, new THREE.Vector3(s[1], s[2], s[3]), new THREE.Vector3(s[4], s[5], s[6]), null, !!s[7]);
    }
    this.seen[key] = max;
    const hk = `eh:${host.peer}`; const lastH = this.seen[hk] ?? -1; let maxH = lastH;
    for (const h of Array.isArray(w.eh) ? w.eh : []) {
      if (h[0] <= lastH) continue; maxH = Math.max(maxH, h[0]);
      if (lastH >= 0 && h[1] === this.heliId && this.role === 'pilot') g.playerHit(new THREE.Vector3(h[2], h[3], h[4]), h[5], h[6] ? 'Rakete' : 'Beschuss');
    }
    this.seen[hk] = maxH;
    g.weapons.syncEnemyMissiles(Array.isArray(w.em) ? w.em : [], this.heliId);
    // mission
    const m = g.mission;
    if (Array.isArray(w.ob)) w.ob.forEach((v, i) => { const o = m.objectives[i]; if (o && v && !o.done) { o.done = true; o.partial = v === 2; g.audio.beep(1200, 0.15, 0.06); } });
    if (typeof w.cur === 'number') m.current = w.cur;
    if (w.ms && typeof w.ms === 'object' && m.applyNetState) m.applyNetState(w.ms);
    m.clearance = !!w.cl;
    if (Array.isArray(w.rm)) {
      const rk = `rm:${host.peer}`;
      if (this.seen[rk] !== undefined && w.rm[0] !== this.seen[rk]) g.radioMessage(w.rm[1], w.rm[2], w.rm[3] || 5, true);
      this.seen[rk] = w.rm[0];
    }
    if (Array.isArray(w.res) && !m.result) { m.result = { success: !!w.res[0], cause: w.res[1] || null, time: w.res[2] }; g.onMissionEnd(m.result); }
  }

  // pilot of a remote Apache dropped flares: the host spawns them for the IR missiles
  hostRemoteFlares(seats) {
    for (const id of ['a2']) {
      const pp = seats[`${id}p`]; const n = pp?.presence.hs?.fl;
      if (typeof n !== 'number') continue;
      const prev = this.remoteFlares[id];
      this.remoteFlares[id] = n;
      const r = this.remote[id];
      if (prev !== undefined && n > prev && r) this.g.weapons.spawnFlaresAt(r.sample.pos, r.sample.q, r.sample.vel);
    }
  }

  // reset per mission
  beginMission() {
    this.inGame = true; this.shots = []; this.hits = []; this.enemyShots = []; this.enemyHits = []; this.radioOut = [];
    this.used = [0, 0, 0, 0]; this.seenUsed = {}; this.ackFor = null; this.seen = {}; this.flareCount = 0; this.remoteFlares = {}; this.worldSeen = false;
  }
}
