// FlightAssistComponent
// Sits between pilot input and the flight model. Six independent functions,
// each with enabled + strength (0..1) and an availability that damage can
// reduce. Presets 1-4 only set these values; every function can be changed
// on its own at any time ("Benutzerdefiniert").
//
//  attitude  Fluglagenstabilisierung   <0.45 SCAS rate damping
//                                       <0.80 rate command / attitude hold
//                                       >=0.8 attitude command (stick = attitude, release = level)
//  hover     Schwebeflughilfe          <0.45 drift damping when stick centered
//                                       <0.80 velocity hold (to zero) when stick centered
//                                       >=0.8 translational rate command + position hold
//  altitude  Höhenhilfe                <0.45 torque / rotor RPM protection only
//                                       <0.80 altitude hold when collective input released
//                                       >=0.8 collective = climb-rate command, hold, protection
//  heading   Richtungshilfe            <0.45 yaw damping + torque compensation
//                                       <0.80 + heading hold, turn coordination
//                                       >=0.8 pedals = yaw-rate command, + all of the above
//  trim      Trimmhilfe                integrates steady control offsets automatically
//  landing   Landungshilfe             <0.45 cues and warnings only
//                                       <0.80 sink-rate limit near ground, auto flat pitch
//                                       >=0.8 + levelling and drift kill before touchdown
import { clamp, damp, DEG, G, wrapPi, smoothstep, lerp, approach } from '../core/math.js';

export const ASSIST_FUNCS = ['attitude', 'hover', 'altitude', 'heading', 'trim', 'landing'];
export const ASSIST_LABELS = {
  attitude: 'Fluglagenstabilisierung', hover: 'Schwebeflughilfe', altitude: 'Höhenhilfe',
  heading: 'Richtungshilfe', trim: 'Trimmhilfe', landing: 'Landungshilfe',
};
export const ASSIST_SHORT = { attitude: 'ATT', hover: 'HOV', altitude: 'ALT', heading: 'HDG', trim: 'TRIM', landing: 'LDG' };

export const ASSIST_LEVELS = {
  1: { label: 'Starke Unterstützung', funcs: { attitude: [true, 1], hover: [true, 1], altitude: [true, 1], heading: [true, 1], trim: [true, 1], landing: [true, 1] } },
  2: { label: 'Mittlere Unterstützung', funcs: { attitude: [true, 0.6], hover: [true, 0.6], altitude: [true, 0.6], heading: [true, 0.6], trim: [true, 0.6], landing: [true, 0.6] } },
  3: { label: 'Geringe Unterstützung', funcs: { attitude: [true, 0.3], hover: [false, 0.3], altitude: [false, 0.3], heading: [true, 0.3], trim: [false, 0.3], landing: [true, 0.3] } },
  4: { label: 'Manuelle Steuerung', funcs: { attitude: [false, 0], hover: [false, 0], altitude: [false, 0], heading: [false, 0], trim: [false, 0], landing: [false, 0] } },
};

export function modeOf(fn, s) {
  const tier = s >= 0.8 ? 2 : s >= 0.45 ? 1 : 0;
  return {
    attitude: ['SCAS', 'RCAH', 'ACAH'], hover: ['DAMP', 'VHOLD', 'TRC'], altitude: ['PROT', 'HOLD', 'VS-CMD'],
    heading: ['DAMP', 'HOLD', 'RATE'], trim: ['SLOW', 'AUTO', 'AUTO+'], landing: ['CUES', 'SINK', 'FULL'],
  }[fn][tier];
}

export class FlightAssistComponent {
  constructor(def) {
    this.def = def;
    this.cfg = {};
    for (const f of ASSIST_FUNCS) this.cfg[f] = { enabled: false, strength: 0.5 };
    this.listeners = [];
    this.status = {};
    this.level = 2;
    this.custom = false;
    this.applyLevel(2);
    this.reset();
  }

  reset(collective = 0) {
    this.lever = collective;     // pilot collective lever position
    this.trim = { pitch: 0, roll: 0, yaw: 0 };
    this.trimLatch = { pitch: false, roll: false, yaw: false };
    this.attI = { pitch: 0, roll: 0 };
    this.hold = { pitch: null, bank: null, heading: null, alt: null, altMode: 'baro', posX: null, posZ: null };
    this.altI = 0; this.landI = 0; this.ctrlActive = false; this.lastColl = collective; this.base = collective;
    this.out = { pitch: 0, roll: 0, yaw: 0, collective, brake: true };
    this.flags = {};
  }

  onChange(fn) { this.listeners.push(fn); }
  emit() { for (const l of this.listeners || []) l(this); }

  applyLevel(n) {
    const L = ASSIST_LEVELS[n];
    if (!L) return;
    for (const f of ASSIST_FUNCS) { const [en, s] = L.funcs[f]; this.cfg[f] = { enabled: en, strength: s }; }
    this.level = n; this.custom = false;
    if (this.hold) { this.hold.alt = null; this.hold.heading = null; this.hold.pitch = this.hold.bank = null; this.hold.posX = null; }
    this.emit();
  }

  cycleLevel() { this.applyLevel(this.level % 4 + 1); return this.level; }

  setFunction(fn, patch) {
    if (!this.cfg[fn]) return;
    Object.assign(this.cfg[fn], patch);
    this.cfg[fn].strength = clamp(this.cfg[fn].strength, 0, 1);
    this.custom = true;
    if (fn === 'altitude') this.hold.alt = null;
    if (fn === 'heading') this.hold.heading = null;
    if (fn === 'attitude') this.hold.pitch = this.hold.bank = null;
    if (fn === 'hover') this.hold.posX = null;
    this.emit();
  }

  toggleFunction(fn) { this.setFunction(fn, { enabled: !this.cfg[fn].enabled }); }

  // effective strength (0 when disabled or failed) and state label
  eff(fn, avail) {
    const c = this.cfg[fn];
    const a = avail?.[fn] ?? 1;
    if (!c.enabled) return { s: 0, state: 'OFF', a };
    if (a < 0.3) return { s: 0, state: 'FAIL', a };
    return { s: c.strength * (a < 0.85 ? a : 1), state: a < 0.85 ? 'DEGR' : 'ON', a };
  }

  // pilot: { pitch, roll, yaw, collectiveRate, collectiveAbs, trimSet, trimReset, trimHat:{x,y,yaw} }
  // st: physics outputs (phys.out) + omega + nr; avail: per-function availability (damage)
  update(dt, pilot, phys, avail = null) {
    const d = this.def, C = d.controls;
    const o = phys.out;
    const w = phys.omega;
    const nr2 = Math.max(0.05, o.nr * o.nr);
    const E = {};
    for (const f of ASSIST_FUNCS) E[f] = this.eff(f, avail);
    const status = this.status;
    for (const f of ASSIST_FUNCS) status[f] = { state: E[f].state, mode: modeOf(f, this.cfg[f].strength), active: false, avail: E[f].a };
    const flags = this.flags = {};

    // ------------------------------------------------ trim (manual)
    const stick = { pitch: pilot.pitch, roll: pilot.roll, yaw: pilot.yaw };
    for (const ax of ['pitch', 'roll', 'yaw']) {
      if (this.trimLatch[ax]) { if (Math.abs(stick[ax]) < 0.12) this.trimLatch[ax] = false; else stick[ax] = 0; }
    }
    if (pilot.trimSet) {
      for (const ax of ['pitch', 'roll', 'yaw']) {
        if (Math.abs(stick[ax]) > 0.02) { this.trim[ax] = clamp(this.trim[ax] + stick[ax], -0.8, 0.8); this.trimLatch[ax] = true; stick[ax] = 0; }
      }
      this.hold.pitch = this.hold.bank = this.hold.heading = null;
      flags.trimSet = true;
    }
    if (pilot.trimReset) { this.trim = { pitch: 0, roll: 0, yaw: 0 }; this.attI = { pitch: 0, roll: 0 }; flags.trimReset = true; }
    if (pilot.trimHat) {
      this.trim.pitch = clamp(this.trim.pitch + (pilot.trimHat.y || 0) * 0.25 * dt, -0.8, 0.8);
      this.trim.roll = clamp(this.trim.roll + (pilot.trimHat.x || 0) * 0.25 * dt, -0.8, 0.8);
      this.trim.yaw = clamp(this.trim.yaw + (pilot.trimHat.yaw || 0) * 0.25 * dt, -0.8, 0.8);
    }
    this.stick = stick;

    // ------------------------------------------------ state
    const pitch = o.pitch, bank = o.bank;
    const qRate = w.x;          // nose-up rate
    const pRate = -w.z;         // right-roll rate
    const rRate = -w.y;         // right-yaw rate
    const gs = o.groundSpeed;
    const airspeed = o.ias;
    const agl = o.agl;
    const wow = o.weightOnWheels;

    // ------------------------------------------------ cyclic (pitch/roll)
    const att = E.attitude.s;
    const attMode = att <= 0 ? 'OFF' : att >= 0.8 ? 'ACAH' : att >= 0.45 ? 'RCAH' : 'SCAS';
    const sCyc = Math.max(Math.abs(stick.pitch), Math.abs(stick.roll));
    let tgtPitch = null, tgtBank = null;

    if (attMode === 'ACAH') {
      tgtPitch = -stick.pitch * 25 * DEG + this.trim.pitch * -20 * DEG;
      tgtBank = stick.roll * 38 * DEG + this.trim.roll * 25 * DEG;
      status.attitude.active = true;
    } else if (attMode === 'RCAH') {
      // stick commands rate; released stick holds the attitude, small banks auto-level
      if (Math.abs(stick.pitch) > 0.05 || this.hold.pitch === null) this.hold.pitch = pitch;
      if (Math.abs(stick.roll) > 0.05 || this.hold.bank === null) this.hold.bank = bank;
      if (Math.abs(stick.roll) <= 0.05 && Math.abs(this.hold.bank) < 7 * DEG) this.hold.bank = damp(this.hold.bank, 0, 0.8, dt);
      tgtPitch = Math.abs(stick.pitch) > 0.05 ? null : this.hold.pitch;
      tgtBank = Math.abs(stick.roll) > 0.05 ? null : this.hold.bank;
      status.attitude.active = true;
    }

    // hover assist: target attitude from ground velocity error
    const hov = E.hover.s;
    let wHover = 0, hovPitch = 0, hovBank = 0;
    if (hov > 0 && !wow) {
      const speedFade = 1 - smoothstep(10, 17, gs);
      const stickFade = hov >= 0.8 && attMode === 'ACAH' ? 1 : clamp(1 - sCyc * 4, 0, 1);
      wHover = speedFade * stickFade * (hov >= 0.45 ? 1 : 0.45);
      if (wHover > 0.01) {
        let vtF = 0, vtR = 0;
        if (hov >= 0.8 && attMode === 'ACAH') { const c = (v) => Math.sign(v) * Math.abs(v) ** 1.5; vtF = c(stick.pitch) * 20; vtR = c(stick.roll) * 12; }
        let errF = vtF - o.velBodyFwd, errR = vtR - o.velBodyRight;
        // position hold (strong): capture when slow and stick centered
        if (hov >= 0.8 && Math.abs(vtF) + Math.abs(vtR) < 0.3 && gs < 1.0) {
          if (this.hold.posX === null) { this.hold.posX = o.pos.x; this.hold.posZ = o.pos.z; }
          const dx = this.hold.posX - o.pos.x, dz = this.hold.posZ - o.pos.z;
          const f = o.fwd, r = o.right;
          const fl = Math.hypot(f.x, f.z) || 1, rl = Math.hypot(r.x, r.z) || 1;
          errF += clamp((dx * f.x + dz * f.z) / fl * 0.35, -2, 2);
          errR += clamp((dx * r.x + dz * r.z) / rl * 0.35, -2, 2);
        } else if (gs > 2 || Math.abs(vtF) + Math.abs(vtR) > 0.3) this.hold.posX = null;
        const kv = hov >= 0.8 ? 0.55 : hov >= 0.45 ? 0.4 : 0.2;
        hovPitch = clamp(-Math.atan(kv * errF / G), -14 * DEG, 14 * DEG);
        hovBank = clamp(Math.atan(kv * errR / G), -16 * DEG, 16 * DEG);
        status.hover.active = true;
      }
    } else this.hold.posX = null;

    // landing assist (cyclic part): level and kill drift close to ground
    const ldg = E.landing.s;
    const landingZone = !wow && agl < 25 && gs < 9 && o.vs < 0.5;
    flags.landingZone = landingZone;
    let wLand = 0;
    if (ldg >= 0.8 && landingZone) {
      wLand = smoothstep(12, 3, agl) * clamp(1 - sCyc * 3, 0, 1);
      if (wLand > 0.01) {
        const kv = 0.45;
        hovPitch = lerp(hovPitch, clamp(-Math.atan(kv * -o.velBodyFwd / G), -8 * DEG, 8 * DEG), wHover > 0 ? 0 : 1);
        hovBank = lerp(hovBank, clamp(Math.atan(kv * -o.velBodyRight / G), -8 * DEG, 8 * DEG), wHover > 0 ? 0 : 1);
        wHover = Math.max(wHover, wLand);
        status.landing.active = true;
      }
    }

    if (wHover > 0) {
      tgtPitch = tgtPitch === null ? hovPitch : lerp(tgtPitch, hovPitch, wHover);
      tgtBank = tgtBank === null ? hovBank : lerp(tgtBank, hovBank, wHover);
    }

    // controller
    const trimOn = E.trim.s > 0;
    const out = this.out;
    let uPitch, uRoll;
    const directPitch = stick.pitch + this.trim.pitch;
    const directRoll = stick.roll + this.trim.roll;
    // SCAS damping on direct path
    const scasK = attMode === 'OFF' ? 0 : attMode === 'SCAS' ? 0.6 + att * 2 : 1.6;
    let rp = directPitch + (scasK * qRate) / C.pitch.power;    // damp nose-up rate with forward stick
    let rr = directRoll - (scasK * pRate) / C.roll.power;
    if (attMode === 'RCAH') {
      // rate command when stick deflected, with attitude envelope protection
      let qCmd = -stick.pitch * 30 * DEG, pCmd = stick.roll * 55 * DEG;
      if ((pitch < -20 * DEG && qCmd < 0) || (pitch > 20 * DEG && qCmd > 0)) qCmd = 0;
      if ((bank > 45 * DEG && pCmd > 0) || (bank < -45 * DEG && pCmd < 0)) pCmd = 0;
      if (Math.abs(stick.pitch) > 0.05) rp = this.trim.pitch + (-(qCmd - qRate) * 3.2 - qCmd * C.pitch.damping) / C.pitch.power;
      if (Math.abs(stick.roll) > 0.05) rr = this.trim.roll + ((pCmd - pRate) * 4 + pCmd * C.roll.damping) / C.roll.power;
    }
    const ctlScale = 1 / nr2;
    if (tgtPitch !== null) {
      const e = wrapPi(tgtPitch - pitch);
      if (trimOn || attMode !== 'OFF') this.attI.pitch = clamp(this.attI.pitch + e * dt * (trimOn ? 0.9 + E.trim.s : 0.4), -0.25, 0.25);
      const acc = 6.5 * e - 2.6 * qRate + this.attI.pitch * 4;
      const uAtt = clamp(-acc / C.pitch.power * ctlScale, -1, 1);
      const wA = attMode === 'ACAH' || attMode === 'RCAH' ? 1 : wHover;
      uPitch = lerp(rp, uAtt, wA);
    } else uPitch = rp;
    if (tgtBank !== null) {
      const e = wrapPi(tgtBank - bank);
      if (trimOn || attMode !== 'OFF') this.attI.roll = clamp(this.attI.roll + e * dt * (trimOn ? 0.9 + E.trim.s : 0.4), -0.25, 0.25);
      const acc = 13 * e - 3.0 * pRate + this.attI.roll * 6;
      const uAtt = clamp(acc / C.roll.power * ctlScale, -1, 1);
      const wA = attMode === 'ACAH' || attMode === 'RCAH' ? 1 : wHover;
      uRoll = lerp(rr, uAtt, wA);
    } else uRoll = rr;

    // trim assist without attitude hold: bleed steady angular rates into trim when stick centered
    if (trimOn && attMode !== 'ACAH' && attMode !== 'RCAH' && !wow) {
      const k = (0.04 + 0.12 * E.trim.s) * dt;
      if (Math.abs(stick.pitch) < 0.05) this.trim.pitch = clamp(this.trim.pitch + qRate * k * 2.5, -0.8, 0.8);
      if (Math.abs(stick.roll) < 0.05) this.trim.roll = clamp(this.trim.roll - pRate * k * 1.5, -0.8, 0.8);
      status.trim.active = true;
    }
    if (trimOn && (attMode === 'ACAH' || attMode === 'RCAH')) status.trim.active = Math.abs(this.attI.pitch) + Math.abs(this.attI.roll) > 0.005;

    // ------------------------------------------------ pedals (yaw)
    const hdg = E.heading.s;
    const tr = Math.max(0.05, avail?.tailRotorEff ?? 1) * nr2;
    const tqY = C.torqueYaw;
    const ffYaw = (tqY * C.pedalNeutralTorque * tr - tqY * o.torque) / (C.yaw.power * tr); // pedal that cancels torque reaction
    let uYaw = stick.yaw + this.trim.yaw;
    if (hdg > 0) {
      status.heading.active = true;
      const yawAcc = (rDot) => clamp((rDot - tqY * o.torque + tqY * C.pedalNeutralTorque * tr) / (C.yaw.power * tr), -1, 1);
      if (hdg < 0.45) {
        uYaw = clamp(uYaw + ffYaw - (1.2 + hdg * 2) * rRate / C.yaw.power, -1, 1);
      } else {
        const pedalActive = Math.abs(stick.yaw) > 0.05;
        if (pedalActive) {
          this.hold.heading = null;
          if (hdg >= 0.8) uYaw = yawAcc(3.5 * (stick.yaw * 55 * DEG - rRate) + stick.yaw * 55 * DEG * (C.yaw.damping + C.finDamping * airspeed));
          else uYaw = clamp(uYaw + ffYaw - 1.5 * rRate / C.yaw.power, -1, 1);
        } else {
          // coordination above 18 m/s, heading hold below
          const coord = smoothstep(14, 22, airspeed);
          if (this.hold.heading === null && Math.abs(rRate) < 4 * DEG) this.hold.heading = o.heading;
          if (coord > 0.5) this.hold.heading = null;
          let rCmd = 0;
          if (this.hold.heading !== null && !wow) rCmd = clamp(wrapPi((this.hold.heading - o.heading) * DEG) * 1.4, -20 * DEG, 20 * DEG);
          // turn coordination: yaw rate that matches the turn, plus slip correction
          const turnRate = airspeed > 5 ? G * Math.tan(bank) / Math.max(airspeed, 15) : 0;
          const rCoord = turnRate + clamp(o.slip * 0.05, -0.4, 0.4);
          rCmd = lerp(rCmd, rCoord, coord);
          uYaw = clamp(this.trim.yaw + yawAcc(3.0 * (rCmd - rRate) + rCmd * (C.yaw.damping + C.finDamping * airspeed)), -1, 1);
          if (wow) uYaw = clamp(this.trim.yaw + ffYaw, -1, 1);
        }
      }
    }

    // ------------------------------------------------ collective
    const alt = E.altitude.s;
    const cr = pilot.collectiveRate || 0;
    const hasAbs = pilot.collectiveAbs !== null && pilot.collectiveAbs !== undefined;
    let vsT = null;
    const onGnd = o.onGround;
    if (alt >= 0.8 && !(onGnd && cr <= 0.05)) {
      // climb-rate command
      if (Math.abs(cr) > 0.05) { vsT = cr * (cr > 0 ? 7 : 6); this.hold.alt = null; }
      else vsT = this.altHoldTarget(o, agl, gs, 0.6, 4);
    } else if (alt >= 0.45 && !onGnd && (agl > 2.5 || this.ctrlActive) && Math.abs(cr) <= 0.01 && !hasAbs) {
      vsT = this.altHoldTarget(o, agl, gs, 0.5, 3);
    }
    const ctrl = vsT !== null;
    if (!ctrl && this.ctrlActive) { this.lever = this.lastColl; this.altI = 0; }
    if (!ctrl) {
      if (hasAbs) this.lever = clamp(pilot.collectiveAbs, 0, 1);
      else if (Math.abs(cr) > 0.01) { this.lever = clamp(this.lever + cr * 0.45 * dt, 0, 1); this.hold.alt = null; }
    }
    let coll = this.lever;
    if (ctrl) {
      if (!this.ctrlActive) { this.base = this.lastColl; this.altI = 0; this.cHover = null; this.engage = 0; }
      status.altitude.active = true;
      vsT = this.landingSinkLimit(vsT, E.landing.s, o, flags);
      const e = vsT - o.vs;
      // feed-forward: collective for 1 g from current thrust per unit collective
      if (o.thrust > 500 && this.lastColl > 0.03) this.cHover = damp(this.cHover ?? this.lastColl, (o.mass * G) / (o.thrust / this.lastColl), 4, dt);
      const cH = this.cHover ?? this.base;
      this.altI = clamp(this.altI + e * 0.02 * dt, -0.3, 0.3);
      const aCmd = clamp(1.1 * e, -4, 5);
      coll = clamp(cH * (1 + aCmd / G) + this.altI, 0, 1);
      // engage smoothly (no collective jump when the function is switched on)
      this.engage = Math.min(1, (this.engage ?? 1) + dt / 0.8);
      coll = lerp(this.base, coll, this.engage);
      // rate limit (smooth take-off, gives torque protection time to act)
      if (coll > this.lastColl + 0.45 * dt) coll = this.lastColl + 0.45 * dt;
      flags.vsTarget = vsT;
      flags.altHold = this.hold.alt !== null ? { mode: this.hold.altMode, value: this.hold.alt } : null;
    }
    // sink-rate limit near ground without altitude assist (adds collective, never bakes it into the lever)
    if (!ctrl && E.landing.s >= 0.45 && !onGnd && agl < 25 && gs < 9) {
      const lim = this.landingSinkLimit(-99, E.landing.s, o, flags);
      if (o.vs < lim) { this.landI = clamp(this.landI + (lim - o.vs) * 0.06 * dt, 0, 0.4); status.landing.active = true; }
      else if (o.vs > lim + 0.5) this.landI = Math.max(0, this.landI - dt * 0.06);
      coll = clamp(this.lever + this.landI + Math.max(0, lim - o.vs) * 0.04, 0, 1);
    } else this.landI = Math.max(0, this.landI - dt * 0.2);

    // protection: torque and rotor RPM (any altitude-assist level)
    if (alt > 0 && !wow) {
      if (o.torque > 0.97) { const x = (o.torque - 0.97); coll -= x * 2.0; flags.torqueLimit = true; if (ctrl) this.altI -= x * dt * 0.4; else this.lever = Math.max(0, this.lever - x * dt * 0.4); }
      if (o.nr < 0.95) { coll -= (0.95 - o.nr) * 1.2; flags.nrProtect = true; }
      coll = clamp(coll, 0, 1);
    }

    // landing: auto flat pitch on the ground
    let brake = pilot.brake;
    if (onGnd && E.landing.s >= 0.45 && cr <= 0.05 && !ctrl && this.lever < 0.75 && gs < 3) {
      this.lever = approach(this.lever, 0.08, dt * 0.25);
      coll = this.lever; status.landing.active = true;
      if (gs < 1.5) brake = true;
      this.hold.alt = null; this.hold.heading = null;
    }
    this.ctrlActive = ctrl;
    this.lastColl = coll;

    // landing cues (all landing levels)
    if (E.landing.state !== 'OFF' && landingZone) {
      flags.landingCue = true;
      if (o.vs < -(1 + agl * 0.25)) flags.sinkWarning = true;
      if (gs > 3 && agl < 6) flags.driftWarning = true;
    }

    out.pitch = clamp(uPitch, -1, 1);
    out.roll = clamp(uRoll, -1, 1);
    out.yaw = clamp(uYaw, -1, 1);
    out.collective = clamp(coll, 0, 1);
    out.brake = brake;
    return out;
  }

  altHoldTarget(o, agl, gs, gain, maxVs) {
    if (this.hold.alt === null) {
      if (Math.abs(o.vs) > 1.5 || agl < 2.5) return 0; // no capture right above the ground: hold vertical speed 0
      const low = agl < 60 && gs < 20;
      this.hold.altMode = low ? 'radar' : 'baro';
      this.hold.alt = low ? agl : o.altMSL;
    }
    const cur = this.hold.altMode === 'radar' ? agl : o.altMSL;
    return clamp((this.hold.alt - cur) * gain * 0.6, -maxVs, maxVs);
  }

  landingSinkLimit(vsT, s, o, flags) {
    if (s < 0.45) return vsT;
    if (o.agl > 30 || o.groundSpeed > 9) return vsT;
    const lim = -(0.45 + o.agl * 0.17);
    if (vsT < lim) { flags.sinkLimited = true; this.status.landing.active = true; return lim; }
    return vsT;
  }
}
