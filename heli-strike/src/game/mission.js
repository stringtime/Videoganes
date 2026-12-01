// Operation Mountain Strike: phases, objectives, waypoints, radio
// communication with real effects, FARP rearm/refuel, debriefing data.
import * as THREE from 'three';
import { SITES, ROAD, ROAD_BRANCH } from './terrainData.js';
import { makeUnit } from './enemies.js';
import { wrap360, DEG } from '../core/math.js';

export const RADIO_PRESETS = [
  { id: 'tower', name: 'TURM FALKE', freq: '251.000' },
  { id: 'awacs', name: 'MAGIC (AWACS)', freq: '305.500' },
  { id: 'jtac', name: 'JTAC BRAVO', freq: '138.750' },
  { id: 'farp', name: 'FARP SATTEL', freq: '241.250' },
];

export class Mission {
  constructor(game) {
    this.g = game;
    this.time = 0;
    this.phase = 0;
    this.radio = { preset: 0, tx: false, txT: 0 };
    this.clearance = false;
    this.awacsPicture = false;
    this.jtacChecked = false;
    this.marked = false;
    this.result = null;
    this.log = [];
    const S = SITES;
    this.waypoints = [
      { name: 'WP1 TALEINGANG', x: 700, z: -1300 },
      { name: 'WP2 ADLERPASS', x: S.pass.x + 900, z: S.pass.z + 900 },
      { name: 'WP3 STRASSE', x: 1500, z: -2900 },
      { name: 'WP4 JTAC BRAVO', x: S.jtac.x, z: S.jtac.z + 300 },
      { name: 'FOB FALKE', x: S.fob.x, z: S.fob.z },
    ];
    this.current = 0;
  }

  spawn() {
    const g = this.g, T = g.terrain, sc = g.scene, S = SITES;
    const U = (type, x, z, o = {}) => { const u = makeUnit(sc, T, type, x, z, o); u.nid = g.units.length; g.units.push(u); return u; };
    // pass AAA site
    U('zu23', S.pass.x - 25, S.pass.z, { group: 'pass' });
    U('zu23', S.pass.x + 30, S.pass.z + 15, { group: 'pass' });
    U('manpads', S.pass.x + 5, S.pass.z - 30, { group: 'pass' });
    U('radar', S.radar.x, S.radar.z, { group: 'radar' });
    // convoy: starts after phase 2 begins
    this.convoy = [];
    const cpath = ROAD.slice(3).concat(ROAD_BRANCH.slice(1));
    for (let i = 0; i < 5; i++) {
      const u = U(i === 2 ? 'btr' : 'truck', cpath[0][0], cpath[0][1], { group: 'convoy', path: cpath, pathT: 0.01 + i * 0.012, speed: 0 });
      this.convoy.push(u);
    }
    // compound
    const c = S.compound;
    U('technical', c.x - 30, c.z + 20, { group: 'compound' });
    U('technical', c.x + 25, c.z - 30, { group: 'compound' });
    U('bunker', c.x, c.z, { group: 'compound', name: 'BUNKER' });
    U('manpads', c.x + 45, c.z + 35, { group: 'compound' });
    U('btr', c.x - 50, c.z - 25, { group: 'compound' });
    U('house', c.x + 60, c.z - 5, { group: 'decor' }).threat = false;
    // co-op with two Apaches: more resistance (identical on every device)
    if (g.opts?.helis === 2) {
      U('zu23', S.pass.x + 10, S.pass.z - 60, { group: 'pass' });
      U('manpads', S.pass.x - 70, S.pass.z + 25, { group: 'pass' });
      U('technical', c.x + 10, c.z + 55, { group: 'compound' });
      U('zu23', c.x - 70, c.z + 30, { group: 'compound' });
      U('manpads', c.x - 20, c.z - 60, { group: 'compound' });
    }
    // friendly JTAC
    this.jtac = U('jtac', S.jtac.x, S.jtac.z, { known: true });
    this.objectives = [
      { id: 'takeoff', text: 'Abflugfreigabe holen (Funk: TURM) und starten', done: false },
      { id: 'wp1', text: 'WP1 Taleingang anfliegen', done: false },
      { id: 'pass', text: 'Flakstellung am Adlerpass ausschalten', done: false },
      { id: 'convoy', text: 'Nachschubkonvoi stoppen (mind. 4 Fahrzeuge)', done: false },
      { id: 'compound', text: 'JTAC Bravo unterstützen: Gehöft Hammer säubern', done: false },
      { id: 'rtb', text: 'Rückkehr: auf FOB Falke landen', done: false },
    ];
  }

  get activeObjective() { return this.objectives.find((o) => !o.done); }

  groupAlive(gr, filter = (u) => u.threat) { return this.g.units.filter((u) => u.group === gr && u.alive && filter(u)).length; }

  update(dt) {
    const g = this.g, o = g.sim.phys.out;
    this.time += dt;
    if (this.radio.txT > 0) { this.radio.txT -= dt; if (this.radio.txT <= 0) this.radio.tx = false; }
    if (this.result) return;
    const obj = this.activeObjective;
    const pos = o.pos;
    // visual detection of enemies (within 2.5 km with line of sight)
    if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) {
      for (const u of g.units) if (!u.known && u.alive && u.pos.distanceTo(g.playerPos) < 2500 && g.terrain.lineOfSight(g.playerPos, u.center(new THREE.Vector3()), 1)) u.known = true;
    }
    switch (obj?.id) {
      case 'takeoff':
        if (!o.weightOnWheels && o.agl > 15) {
          if (!this.clearance) this.say('TURM', 'Turm Falke: Rotor 1, Start ohne Freigabe – wird gemeldet. Weiter zum Taleingang.', 5);
          this.complete('takeoff'); this.current = 0;
        }
        break;
      case 'wp1':
        if (this.distTo(this.waypoints[0], pos) < 400) {
          this.complete('wp1'); this.current = 1;
          this.say('AWACS', 'Magic: Rotor 1, Flakstellung ZU-23 und MANPADS am Adlerpass bestätigt. Ausschalten, Konvoi danach freigegeben.', 7);
          for (const u of g.units) if (u.group === 'pass') u.known = this.awacsPicture || u.known;
        }
        break;
      case 'pass':
        if (this.groupAlive('pass') === 0) {
          this.complete('pass'); this.current = 2;
          this.say('AWACS', 'Magic: Pass frei. Feindkonvoi, fünf Fahrzeuge, bewegt sich nach Süden ins Tal Richtung Gehöft Hammer. Stoppen!', 7);
          for (const u of this.convoy) u.speed = 7;
        }
        break;
      case 'convoy': {
        const dead = this.convoy.filter((u) => !u.alive).length;
        if (dead >= 4) {
          for (const u of this.convoy) u.stopped = true;
          this.complete('convoy'); this.current = 3;
          this.say('JTAC', 'Bravo: Rotor 1, hier JTAC Bravo, wir liegen unter Feuer vom Gehöft Hammer! Melden Sie sich auf unserer Frequenz.', 7);
        } else if (this.convoy.some((u) => u.alive && u.arrived) && !this.convoyEscaped) {
          this.convoyEscaped = true;
          this.say('AWACS', 'Magic: Teile des Konvois haben das Gehöft erreicht. Ziel trotzdem weiter bekämpfen.', 6);
          for (const u of this.convoy) if (u.alive && u.arrived) u.group = 'compound';
          if (this.convoy.filter((u) => !u.alive).length + this.convoy.filter((u) => u.arrived).length >= 5) { this.complete('convoy', true); this.current = 3; }
        }
        break;
      }
      case 'compound':
        if (this.groupAlive('compound', () => true) === 0) {
          this.complete('compound'); this.current = 4;
          this.say('JTAC', 'Bravo: Volltreffer, Gehöft gesäubert! Danke, Rotor 1. Kehren Sie zur FOB zurück.', 7);
        }
        break;
      case 'rtb':
        if (o.weightOnWheels && o.groundSpeed < 1 && Math.hypot(pos.x - SITES.fob.x, pos.z - SITES.fob.z) < 60) {
          this.complete('rtb');
          this.finish(true);
        }
        break;
      default: break;
    }
    // FARP / FOB service: landed, slow, park brake set
    const atFarp = Math.hypot(pos.x - SITES.farp.x, pos.z - SITES.farp.z) < 45;
    const atFob = Math.hypot(pos.x - SITES.fob.x, pos.z - SITES.fob.z) < 70;
    this.servicing = false;
    if (!o.weightOnWheels && o.agl > 10) this.hasFlown = true;
    if (this.hasFlown && (atFarp || atFob) && o.weightOnWheels && o.groundSpeed < 0.5 && g.sim.sys.parkBrake) {
      this.service(dt, atFob);
    }
    if (g.sim.damage.destroyed && !this.result && !(g.coop?.active && g.coop.anyOtherHeliAlive())) this.finish(false, g.sim.damage.destroyCause);
  }

  service(dt, full) {
    const p = this.g.sim.phys;
    this.servicing = true;
    this.serviceAcc = (this.serviceAcc || 0) + dt;
    if (this.serviceAcc < 0.5) return;
    this.serviceAcc = 0;
    let changed = false;
    for (const t of p.fuel) if (t.amount < t.capacity) { t.amount = Math.min(t.capacity, t.amount + 25); changed = true; }
    const W = p.def.weapons;
    if (p.gunRounds < W.gun.rounds) { p.gunRounds = Math.min(W.gun.rounds, p.gunRounds + 40); changed = true; }
    if (p.flares < W.flares.count) { p.flares = Math.min(W.flares.count, p.flares + 2); changed = true; }
    for (const s of p.stations) if (!s.jettisoned && s.type && s.type !== 'fuel' && s.count < s.capacity) { s.count++; changed = true; break; }
    if (full && this.g.sim.damage.overall() < 0.999) { this.g.sim.damage.repairAll(); changed = true; }
    p.updateMass();
    if (changed && !this.serviceAnnounced) { this.serviceAnnounced = true; this.say(full ? 'TURM' : 'FARP', full ? 'Bodenpersonal: Betanken, Aufmunitionieren und Instandsetzung läuft.' : 'FARP Sattel: Betankung und Munition läuft, Bremse gesetzt lassen.', 4); }
    if (!changed) this.serviceAnnounced = false;
  }

  complete(id, partial = false) {
    const o = this.objectives.find((x) => x.id === id);
    if (o && !o.done) { o.done = true; o.partial = partial; this.g.audio.beep(1200, 0.15, 0.06); this.log.push({ t: this.time, text: `Ziel erfüllt: ${o.text}` }); }
  }

  finish(success, cause = null) {
    this.result = { success, cause, time: this.time };
    this.g.onMissionEnd(this.result);
  }

  distTo(w, p) { return Math.hypot(w.x - p.x, w.z - p.z); }

  say(from, text, dur = 5) { this.g.radioMessage(from, text, dur); this.log.push({ t: this.time, text: `${from}: ${text}` }); }

  // ------------------------------------------------------------- radio
  radioOptions() {
    const p = RADIO_PRESETS[this.radio.preset].id;
    const obj = this.activeObjective?.id;
    const opts = [];
    if (p === 'tower') { opts.push(['Abflug anfordern', 'takeoffReq'], ['Landung anfordern', 'landReq'], ['Wetter / Wind anfragen', 'wx']); }
    if (p === 'awacs') { opts.push(['Lagebild anfordern', 'picture'], ['Bedrohungen melden', 'threats']); }
    if (p === 'jtac') { opts.push(['Einchecken', 'checkin'], ['Ziele markieren', 'mark'], ['Bekämpfung melden', 'bda']); }
    if (p === 'farp') { opts.push(['Munition und Kraftstoff anfordern', 'farpReq'], ['Position FARP', 'farpPos']); }
    void obj;
    return opts;
  }

  transmit(action) {
    const g = this.g;
    // co-op: the host runs the radio traffic, others send a request
    if (g.coop?.active && g.coop.inGame && !g.coop.isHost) { g.coop.requestRadio(action); this.radio.tx = true; this.radio.txT = 1.2; g.audio.radio(true); return; }
    this.radio.tx = true; this.radio.txT = 1.2;
    g.audio.radio(true);
    const o = g.sim.phys.out;
    const wx = g.atm.weather;
    switch (action) {
      case 'takeoffReq':
        if (this.activeObjective?.id === 'takeoff') {
          const ck = g.sim.checklist();
          if (!ck.ok) { this.say('TURM', `Turm Falke: Negativ, Checkliste nicht erfüllt: ${ck.items.filter(([, v]) => !v).map(([t]) => t).join(', ')}.`, 6); break; }
          this.clearance = true;
          this.say('TURM', `Turm Falke: Rotor 1, Start frei, Wind ${Math.round(wx.windDir)} Grad ${Math.round(wx.windSpeed * 1.944)} Knoten. Kurs Taleingang.`, 6);
        } else this.say('TURM', 'Turm Falke: Rotor 1, verstanden.', 3);
        break;
      case 'landReq': this.say('TURM', `Turm Falke: Rotor 1, Landung Platz 1 frei, Wind ${Math.round(wx.windDir)}/${Math.round(wx.windSpeed * 1.944)} KT.`, 5); break;
      case 'wx': this.say('TURM', `Turm Falke: Wind ${Math.round(wx.windDir)} Grad, ${Math.round(wx.windSpeed * 1.944)} Knoten, Böen ${Math.round((wx.windSpeed + wx.gust) * 1.944)}. Temperatur ${wx.temp} Grad, Dichtehöhe ${Math.round(o.densityAlt)} Meter.`, 7); break;
      case 'picture':
        this.awacsPicture = true;
        for (const u of g.units) if (u.threat) u.known = true;
        this.say('AWACS', `Magic: Lagebild übermittelt, ${g.units.filter((u) => u.threat && u.alive).length} Bedrohungen auf TSD.`, 5);
        break;
      case 'threats': {
        const near = g.units.filter((u) => u.threat && u.alive && u.known).map((u) => ({ u, d: u.pos.distanceTo(g.playerPos) })).sort((a, b) => a.d - b.d)[0];
        if (near) { const brg = wrap360(Math.atan2(near.u.pos.x - g.playerPos.x, -(near.u.pos.z - g.playerPos.z)) / DEG); this.say('AWACS', `Magic: Nächste Bedrohung ${near.u.name}, Peilung ${Math.round(brg)}, ${(near.d / 1000).toFixed(1)} km.`, 5); }
        else this.say('AWACS', 'Magic: Keine bekannten Bedrohungen.', 4);
        break;
      }
      case 'checkin':
        this.jtacChecked = true;
        this.say('JTAC', 'Bravo: Rotor 1 eingecheckt. Feind im Gehöft Hammer, 1 km nordöstlich unserer Stellung. Bereit zur Zielmarkierung.', 6);
        break;
      case 'mark':
        if (!this.jtacChecked) { this.say('JTAC', 'Bravo: Erst einchecken, Rotor 1.', 3); break; }
        this.marked = true;
        for (const u of g.units) if (u.group === 'compound' || u.group === 'convoy') u.known = true;
        this.say('JTAC', 'Bravo: Ziele mit Laser markiert und auf Ihr TSD übertragen. Feuer frei.', 5);
        break;
      case 'bda': {
        const left = this.groupAlive('compound', () => true);
        this.say('JTAC', left ? `Bravo: Noch ${left} Ziele aktiv im Gehöft.` : 'Bravo: Alle Ziele zerstört.', 4);
        break;
      }
      case 'farpReq': this.say('FARP', 'FARP Sattel: Landen Sie auf dem H, Parkbremse setzen. Wir betanken und laden nach.', 5); break;
      case 'farpPos': {
        const d = Math.hypot(SITES.farp.x - o.pos.x, SITES.farp.z - o.pos.z);
        const brg = wrap360(Math.atan2(SITES.farp.x - o.pos.x, -(SITES.farp.z - o.pos.z)) / DEG);
        this.say('FARP', `FARP Sattel: Peilung ${Math.round(brg)}, ${(d / 1000).toFixed(1)} km, Platzhöhe ${Math.round(SITES.farp.h)} m.`, 5);
        break;
      }
      default: break;
    }
  }

  navState(o) {
    const w = this.waypoints[this.current];
    const pos = o.pos;
    let bearing = 0, distance = 0, eta = null;
    if (w) {
      bearing = wrap360(Math.atan2(w.x - pos.x, -(w.z - pos.z)) / DEG);
      distance = Math.hypot(w.x - pos.x, w.z - pos.z);
      const gs = o.groundSpeed;
      if (gs > 5) eta = distance / gs;
    }
    const contacts = this.g.units.filter((u) => u.known).map((u) => ({ x: u.pos.x, z: u.pos.z, threat: u.threat, range: u.range, alive: u.alive, friendly: u.friendly, locked: this.g.weapons.lock === u, name: u.name }));
    return {
      pos, waypoints: this.waypoints, current: this.current, bearing, distance, eta, contacts,
      terrainSamples: (range) => this.g.terrainSamples(pos, range),
    };
  }
}
