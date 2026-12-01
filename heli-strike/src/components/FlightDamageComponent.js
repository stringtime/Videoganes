// FlightDamageComponent
// System health model, hit-zone mapping, engine fire & extinguishers,
// limits from the flight model (hard landing, overtorque, rotor strike),
// modifiers for physics, availability of assist functions, and the
// warning / caution / advisory system (master warning + master caution).
// Pure module (no DOM / Three.js).
import { clamp } from '../core/math.js';

export const SYSTEMS = {
  engine1: 'TRIEBWERK 1', engine2: 'TRIEBWERK 2', mainRotor: 'HAUPTROTOR', tailRotor: 'HECKROTOR',
  transmission: 'GETRIEBE', hydPrimary: 'HYDRAULIK PRI', hydUtility: 'HYDRAULIK UTIL', electrical: 'ELEKTRIK',
  fuelSystem: 'KRAFTSTOFF', ins: 'INS / LAGE', radalt: 'RADAR-HÖHE', airData: 'LUFTDATEN', gear: 'FAHRWERK', airframe: 'ZELLE',
};

// Warning definitions: id -> [level, text]
export const WARN_DEFS = {
  ENG1_FIRE: ['warning', 'ENG 1 FIRE'], ENG2_FIRE: ['warning', 'ENG 2 FIRE'],
  LOW_NR: ['warning', 'LOW ROTOR RPM'], NR_OVERSPEED: ['warning', 'ROTOR OVERSPEED'],
  TAIL_ROTOR: ['warning', 'TAIL ROTOR'], HYD_FAIL: ['warning', 'HYD FAIL – BUCS'],
  XMSN: ['warning', 'XMSN FAIL'], PULL_UP: ['warning', 'PULL UP – ALT LOW'], MISSILE: ['warning', 'MISSILE LAUNCH'],
  FUEL_CRIT: ['warning', 'FUEL CRITICAL'], VNE: ['warning', 'VNE'],
  ENG1_OUT: ['caution', 'ENG 1 OUT'], ENG2_OUT: ['caution', 'ENG 2 OUT'], OVERTORQUE: ['caution', 'OVERTORQUE'],
  TGT_HIGH: ['caution', 'TGT HIGH'], FUEL_LOW: ['caution', 'FUEL LOW'], FUEL_LEAK: ['caution', 'FUEL LEAK'],
  HYD_PRI: ['caution', 'HYD PRI PRESS'], HYD_UTIL: ['caution', 'HYD UTIL PRESS'], GEN_FAIL: ['caution', 'GEN FAIL'],
  ROTOR_DMG: ['caution', 'MAIN ROTOR VIB'], GEAR_DMG: ['caution', 'GEAR DAMAGE'], VRS: ['caution', 'VORTEX RING'],
  RADAR_LOCK: ['caution', 'RADAR LOCK'], ASSIST_FAIL: ['caution', 'ASSIST FAIL'], ASSIST_DEGR: ['caution', 'ASSIST DEGRADED'],
  SENSOR: ['caution', 'NAV/ATT SENSOR'], ENG_FIRE_OUT: ['advisory', 'FIRE EXTINGUISHED'],
  PARK_BRAKE: ['advisory', 'PARK BRAKE'], MASTER_ARM: ['advisory', 'MASTER ARM'], NO_ARM: ['advisory', 'MASTER SAFE'],
  BOTTLE_EMPTY: ['advisory', 'FIRE BTL EMPTY'], SLOPE: ['caution', 'SLOPE > 10°'],
};

const ASSIST_NAMES = { attitude: 'ATT', hover: 'HOV', altitude: 'ALT', heading: 'HDG', trim: 'TRIM', landing: 'LDG' };

export class FlightDamageComponent {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.listeners = [];
    this.reset();
  }

  reset() {
    this.h = {};
    for (const k of Object.keys(SYSTEMS)) this.h[k] = 1;
    this.fire = [false, false];
    this.fireT = [0, 0];
    this.fireHandle = [false, false]; // pulled -> engine fuel cut & bottle armed
    this.bottles = { pri: true, res: true };
    this.destroyed = false;
    this.destroyCause = null;
    this.active = new Map(); // id -> { level, text, ack, since }
    this.log = [];
    this.newEvents = [];
    this.time = 0;
    this.lastHit = null;
  }

  onChange(fn) { this.listeners.push(fn); }

  repairAll() {
    for (const k of Object.keys(this.h)) this.h[k] = 1;
    this.fire = [false, false]; this.fireT = [0, 0]; this.fireHandle = [false, false];
    this.bottles = { pri: true, res: true };
    this.record('Reparatur abgeschlossen');
  }

  record(text) { this.log.unshift({ t: this.time, text }); if (this.log.length > 30) this.log.pop(); }

  hurt(sys, amount, why) {
    if (!(sys in this.h) || amount <= 0) return;
    const before = this.h[sys];
    this.h[sys] = clamp(before - amount, 0, 1);
    if (before > 0.5 && this.h[sys] <= 0.5) this.record(`${SYSTEMS[sys]} beschädigt${why ? ' (' + why + ')' : ''}`);
    if (before > 0 && this.h[sys] <= 0) this.record(`${SYSTEMS[sys]} ausgefallen`);
  }

  // ------------------------------------------------------------- hits
  // local: hit position in body coordinates {x,y,z}; dmg: damage points (~ 20 = 23mm round, 300 = missile)
  applyHit(local, dmg, kind = 'bullet') {
    if (this.destroyed) return;
    const r = this.rng;
    const f = dmg / 100;
    this.hurt('airframe', f * 0.22, kind);
    const zones = [];
    if (local.y > 1.3) zones.push(['mainRotor', 0.6], ['transmission', 0.35]);
    else if (local.z > 3) zones.push(['tailRotor', 0.8], ['hydUtility', 0.25], ['airframe', 0.2]);
    else if (local.z < -3.5) zones.push(['ins', 0.6], ['airData', 0.5], ['electrical', 0.3], ['radalt', 0.35]);
    else if (local.x < -0.5 && local.y > -0.2) zones.push(['engine1', 0.9]);
    else if (local.x > 0.5 && local.y > -0.2) zones.push(['engine2', 0.9]);
    else zones.push(['fuelSystem', 0.55], ['hydPrimary', 0.45], ['hydUtility', 0.35], ['electrical', 0.3], ['transmission', 0.2], ['gear', local.y < -0.8 ? 0.6 : 0.1]);
    for (const [sys, p] of zones) if (r() < p) this.hurt(sys, f * (0.4 + r() * 0.6), kind);
    // engine fire chance
    if (zones.some(([s]) => s === 'engine1') && r() < 0.18 + f * 0.25) this.ignite(0);
    if (zones.some(([s]) => s === 'engine2') && r() < 0.18 + f * 0.25) this.ignite(1);
    this.lastHit = { local, dmg, kind, t: this.time };
    if (this.h.airframe <= 0) this.destroy('Zelle zerstört');
  }

  ignite(i) {
    if (this.fire[i] || this.fireHandle[i]) return;
    this.fire[i] = true; this.fireT[i] = 0;
    this.record(`Feuer Triebwerk ${i + 1}`);
  }

  destroy(cause) { if (!this.destroyed) { this.destroyed = true; this.destroyCause = cause; this.record(`ABSTURZ: ${cause}`); } }

  // ------------------------------------------------------------- crew actions
  pullFireHandle(i) {
    this.fireHandle[i] = !this.fireHandle[i];
    return this.fireHandle[i];
  }

  // discharge 'pri' or 'res' bottle into the engine whose handle is pulled
  discharge(which) {
    if (!this.bottles[which]) return { ok: false, reason: 'leer' };
    const idx = this.fireHandle.findIndex(Boolean);
    if (idx < 0) return { ok: false, reason: 'Kein Feuergriff gezogen' };
    this.bottles[which] = false;
    if (this.fire[idx] && this.rng() < 0.85) { this.fire[idx] = false; this.record(`Feuer Triebwerk ${idx + 1} gelöscht`); this.extinguishedAt = this.time; return { ok: true, out: true, engine: idx }; }
    return { ok: true, out: !this.fire[idx], engine: idx };
  }

  // ------------------------------------------------------------- per-frame
  // phys: FlightPhysicsComponent (after step: .events, .out); ext: { missile, radarLock, masterArm, parkBrake, slope, assistStatus }
  update(dt, phys, ext = {}) {
    this.time += dt;
    const h = this.h;
    for (const ev of phys.events) {
      switch (ev.type) {
        case 'hardLanding': {
          const g = phys.def.gear;
          const sev = (ev.sink - g.safeSink) / (g.crashSink - g.safeSink);
          this.hurt('gear', sev * 0.6, 'harte Landung');
          if (ev.sink > g.crashSink) { this.hurt('airframe', (ev.sink - g.crashSink) * 0.12 + 0.15, 'Aufprall'); this.hurt('mainRotor', 0.15); }
          if (ev.sink > g.crashSink * 1.9) this.destroy('Aufprall');
          this.record(`Harte Landung ${ev.sink.toFixed(1)} m/s`);
          break;
        }
        case 'collision':
          this.hurt('airframe', ev.speed * 0.04, 'Kollision');
          if (ev.part === 'tail') this.hurt('tailRotor', ev.speed * 0.12, 'Bodenberührung');
          if (ev.speed > 14) this.destroy('Kollision mit Gelände');
          break;
        case 'rotorStrike':
          if (phys.out.nr > 0.4) { this.h.mainRotor = 0; this.destroy('Rotorblätter am Boden'); }
          break;
        case 'overtorque': this.hurt('transmission', ev.amount * ev.dt * 0.35, 'Überdrehmoment'); break;
        case 'overspeed': this.hurt('mainRotor', ev.amount * ev.dt * 0.6, 'Rotor-Überdrehzahl'); break;
        case 'vne': this.hurt('airframe', dt * 0.004, 'VNE'); break;
        default: break;
      }
    }
    // fires
    for (let i = 0; i < 2; i++) {
      if (!this.fire[i]) continue;
      this.fireT[i] += dt;
      this.hurt(i ? 'engine2' : 'engine1', dt * (this.fireHandle[i] ? 0.01 : 0.03));
      this.hurt('airframe', dt * (this.fireT[i] > 35 ? 0.012 : 0.003));
      // fuel cut by handle lets fire burn out eventually
      if (this.fireHandle[i] && this.fireT[i] > 45 && this.rng() < dt * 0.05) { this.fire[i] = false; this.record(`Feuer Triebwerk ${i + 1} erloschen`); }
    }
    if (h.airframe <= 0) this.destroy('Zelle zerstört');
    this.evaluateWarnings(phys, ext);
  }

  // ------------------------------------------------------------- modifiers for physics
  modifiers() {
    const h = this.h;
    const hyd = clamp(h.hydPrimary * 0.65 + h.hydUtility * 0.55, 0, 1);
    return {
      engine: [h.engine1 < 0.08 ? 0 : 0.35 + 0.65 * h.engine1, h.engine2 < 0.08 ? 0 : 0.35 + 0.65 * h.engine2],
      engineFlameout: [this.fireHandle[0], this.fireHandle[1]],
      mainRotor: h.mainRotor,
      tailRotor: h.tailRotor < 0.1 ? 0 : 0.2 + 0.8 * h.tailRotor,
      hydraulics: h.hydPrimary < 0.05 && h.hydUtility < 0.05 ? 0 : hyd,
      transmission: h.transmission,
      fuelLeak: h.fuelSystem < 0.85 ? (1 - h.fuelSystem) * 2.2 : 0, // kg/s
      gear: h.gear,
      airframe: h.airframe,
    };
  }

  // assist availability 0..1 per function
  assistAvailability() {
    const h = this.h;
    const m = this.modifiers();
    const elec = h.electrical < 0.3 ? 0.2 : 1;
    const hydOk = m.hydraulics < 0.05 ? 0.15 : 1;
    return {
      attitude: Math.min(h.ins, elec, hydOk),
      hover: Math.min(h.ins, 0.5 + 0.5 * h.radalt, elec, hydOk),
      altitude: Math.min(h.airData, 0.4 + 0.6 * h.radalt, elec),
      heading: Math.min(h.ins, h.tailRotor < 0.3 ? 0.1 : 1, elec),
      trim: Math.min(elec, hydOk),
      landing: Math.min(h.radalt, elec),
      tailRotorEff: m.tailRotor,
    };
  }

  // ------------------------------------------------------------- warnings
  evaluateWarnings(phys, ext) {
    const o = phys.out, h = this.h;
    const airborne = !o.weightOnWheels;
    const cond = {
      ENG1_FIRE: this.fire[0], ENG2_FIRE: this.fire[1],
      LOW_NR: airborne && o.nr < 0.92 && o.nr > 0.05,
      NR_OVERSPEED: o.nr > 1.08,
      TAIL_ROTOR: h.tailRotor < 0.3,
      HYD_FAIL: h.hydPrimary < 0.05 && h.hydUtility < 0.05,
      XMSN: h.transmission < 0.3,
      PULL_UP: airborne && o.agl < 30 && o.vs < -6 - o.agl * 0.15,
      MISSILE: !!ext.missile,
      FUEL_CRIT: o.fuel < 110,
      VNE: o.ias > phys.def.aero.vne,
      ENG1_OUT: phys.engines[0].lever !== 'OFF' && !phys.engines[0].running && !phys.engines[0].starting,
      ENG2_OUT: phys.engines[1].lever !== 'OFF' && !phys.engines[1].running && !phys.engines[1].starting,
      OVERTORQUE: o.torque > 1.0,
      TGT_HIGH: phys.engines.some((e) => e.tgt > phys.def.engines.tgtLimit),
      FUEL_LOW: o.fuel < 300 && o.fuel >= 110,
      FUEL_LEAK: h.fuelSystem < 0.85,
      HYD_PRI: h.hydPrimary < 0.4 && !(h.hydPrimary < 0.05 && h.hydUtility < 0.05),
      HYD_UTIL: h.hydUtility < 0.4 && !(h.hydPrimary < 0.05 && h.hydUtility < 0.05),
      GEN_FAIL: h.electrical < 0.3,
      ROTOR_DMG: h.mainRotor < 0.6,
      GEAR_DMG: h.gear < 0.5,
      VRS: o.vrs > 0.25,
      RADAR_LOCK: !!ext.radarLock,
      SENSOR: h.ins < 0.5 || h.airData < 0.5 || h.radalt < 0.5,
      ENG_FIRE_OUT: this.extinguishedAt !== undefined && this.time - this.extinguishedAt < 6,
      PARK_BRAKE: !!ext.parkBrake && o.weightOnWheels,
      MASTER_ARM: !!ext.masterArm,
      BOTTLE_EMPTY: !this.bottles.pri && !this.bottles.res,
      SLOPE: !!ext.slope,
    };
    // assist status
    const st = ext.assistStatus || {};
    const failed = Object.keys(st).filter((k) => st[k].state === 'FAIL');
    const degr = Object.keys(st).filter((k) => st[k].state === 'DEGR');
    cond.ASSIST_FAIL = failed.length > 0;
    cond.ASSIST_DEGR = degr.length > 0 && failed.length === 0;
    this.newEvents.length = 0;
    for (const [id, on] of Object.entries(cond)) {
      const cur = this.active.get(id);
      if (on && !cur) {
        const [level, text0] = WARN_DEFS[id];
        let text = text0;
        if (id === 'ASSIST_FAIL') text = 'ASSIST FAIL ' + failed.map((k) => ASSIST_NAMES[k]).join(' ');
        if (id === 'ASSIST_DEGR') text = 'ASSIST DEGR ' + degr.map((k) => ASSIST_NAMES[k]).join(' ');
        this.active.set(id, { id, level, text, ack: level === 'advisory', since: this.time });
        this.newEvents.push({ id, level, text });
      } else if (!on && cur) this.active.delete(id);
      else if (on && cur && (id === 'ASSIST_FAIL' || id === 'ASSIST_DEGR')) {
        const list = id === 'ASSIST_FAIL' ? failed : degr;
        cur.text = (id === 'ASSIST_FAIL' ? 'ASSIST FAIL ' : 'ASSIST DEGR ') + list.map((k) => ASSIST_NAMES[k]).join(' ');
      }
    }
  }

  get masterWarning() { for (const w of this.active.values()) if (w.level === 'warning' && !w.ack) return true; return false; }
  get masterCaution() { for (const w of this.active.values()) if (w.level === 'caution' && !w.ack) return true; return false; }

  acknowledge(level = null) {
    for (const w of this.active.values()) if (!level || w.level === level) w.ack = true;
  }

  list() {
    const order = { warning: 0, caution: 1, advisory: 2 };
    return [...this.active.values()].sort((a, b) => order[a.level] - order[b.level] || b.since - a.since);
  }

  // Overall condition for displays (0..1)
  overall() {
    const vals = Object.values(this.h);
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }
}
