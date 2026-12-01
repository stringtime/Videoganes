// HelicopterSim: composition of the pure simulation components for one
// helicopter. Used by the game and by the Node test-suite. No DOM, no Three.js.
import { FlightPhysicsComponent } from '../components/FlightPhysicsComponent.js';
import { FlightAssistComponent } from '../components/FlightAssistComponent.js';
import { FlightDamageComponent } from '../components/FlightDamageComponent.js';
import { V3, clamp } from '../core/math.js';

export class HelicopterSim {
  constructor(def, { rng = Math.random } = {}) {
    this.def = def;
    this.phys = new FlightPhysicsComponent(def);
    this.assist = new FlightAssistComponent(def);
    this.damage = new FlightDamageComponent(rng);
    // cockpit system switches (directly interactive in the cockpit)
    this.sys = {
      masterArm: false, parkBrake: true, landingLight: false, searchLight: false, antiCollision: true,
      cmAuto: true,       // countermeasures automatic dispense
      radio: { com1: 0, preset: 0 },
    };
    this.ext = { missile: false, radarLock: false };
    this.startSeq = null;
    this.time = 0;
    this.flightModel = 'arcade'; // 'arcade' (simple, default) or 'sim' (full simulation)
  }

  reset(opts = {}) {
    const startColl = opts.y != null && opts.y > (opts.ground ?? 0) + 5 ? 0.55 : 0;
    this.phys.reset({ ...opts, collective: startColl });
    this.damage.reset();
    this.assist.reset(startColl);
    this.sys.parkBrake = !(opts.y != null && opts.y > (opts.ground ?? 0) + 5);
    this.sys.masterArm = false;
    this.startSeq = null;
    this.time = 0;
    this.phys.computeOutputs(opts.atm || null, null);
  }

  // Automated start sequence (routine procedure): APU, ENG1, ENG2, levers to FLY
  beginStartSequence() {
    if (this.startSeq || this.phys.engines.every((e) => e.running && e.lever === 'FLY')) return false;
    this.startSeq = { stage: 'APU', t: 0 };
    return true;
  }

  updateStartSequence(dt) {
    const s = this.startSeq;
    if (!s) return;
    const p = this.phys;
    s.t += dt;
    if (s.stage === 'APU' && s.t > 3) { s.stage = 'ENG1'; s.t = 0; p.setEngineLever(0, 'IDLE'); }
    else if (s.stage === 'ENG1' && p.engines[0].running) { s.stage = 'ENG2'; s.t = 0; p.setEngineLever(1, 'IDLE'); }
    else if (s.stage === 'ENG2' && p.engines[1].running) { s.stage = 'FLY'; s.t = 0; p.setEngineLever(0, 'FLY'); p.setEngineLever(1, 'FLY'); }
    else if (s.stage === 'FLY' && p.out.nr > 0.98) { s.stage = 'DONE'; s.t = 0; }
    else if (s.stage === 'DONE' && s.t > 2) this.startSeq = null;
  }

  // pilot: output of HelicopterInputComponent (axes + edges)
  step(dt, pilot, atm) {
    this.time += dt;
    const p = this.phys, d = this.damage, a = this.assist;
    this.updateStartSequence(dt);
    const avail = d.assistAvailability();
    const pin = { ...pilot, brake: this.sys.parkBrake };
    const ctl = a.update(dt, pin, p, avail);
    if (d.destroyed) { ctl.collective *= 0.2; }
    if (this.flightModel === 'arcade') {
      // simple model: the pilot's input goes straight in, no assist layer needed
      p.arcadeStep(dt, pin, atm, d.modifiers(), d.destroyed);
    } else p.step(dt, ctl, atm, d.modifiers());
    const slope = p.out.weightOnWheels ? this.slopeAt(atm) > 10 : false;
    d.update(dt, p, {
      missile: this.ext.missile, radarLock: this.ext.radarLock, masterArm: this.sys.masterArm,
      parkBrake: ctl.brake, slope, assistStatus: a.status,
    });
    // fire handle pulled -> engine lever cut off
    d.fireHandle.forEach((pulled, i) => { if (pulled && p.engines[i].lever !== 'OFF') p.setEngineLever(i, 'OFF'); });
    this.lastControls = ctl;
    this.lastPilot = pilot;
    return ctl;
  }

  slopeAt(atm) {
    const pos = this.phys.pos;
    const n = this.phys.groundNormal(atm, pos.x, pos.z);
    return Math.acos(clamp(n.y, -1, 1)) * 180 / Math.PI;
  }

  // body-frame offset -> world position
  toWorld(local) { return this.phys.q.rotate(new V3(local.x, local.y, local.z)).add(this.phys.pos); }
  toLocal(world) { return this.phys.q.invRotate(V3.sub(world, this.phys.pos)); }

  // Automated pre-takeoff checklist (routine check, simplified)
  checklist() {
    const p = this.phys, o = p.out;
    const items = [
      ['TRIEBWERKE FLY', p.engines.every((e) => e.running && e.lever === 'FLY')],
      ['ROTOR 100%', o.nr > 0.97 && o.nr < 1.04],
      ['KEINE WARNUNG', !this.damage.list().some((w) => w.level === 'warning')],
      ['KRAFTSTOFF > 300 KG', o.fuel > 300],
      ['FEUERGRIFFE EIN', !this.damage.fireHandle.some(Boolean)],
      ['HYDRAULIK', this.damage.h.hydPrimary > 0.4 && this.damage.h.hydUtility > 0.4],
    ];
    return { items, ok: items.every(([, v]) => v) };
  }
}
