// Pure extraction of everything the cockpit displays and the HUD show.
// All instruments read from this model, so what is drawn always reflects
// the simulation state (and tests can verify the numbers).
import { ASSIST_FUNCS } from '../components/FlightAssistComponent.js';
import { SYSTEMS } from '../components/FlightDamageComponent.js';
import { wrap360, DEG } from '../core/math.js';

export function buildDisplayModel(g) {
  const sim = g.sim, p = sim.phys, o = p.out, d = sim.def, dmg = sim.damage, a = sim.assist;
  const windSpd = o.wind ? Math.hypot(o.wind.x, o.wind.z) : 0;
  const windFrom = o.wind ? wrap360(Math.atan2(-o.wind.x, o.wind.z) / DEG) : 0;
  const flow = (o.fuelFlow || 0) * 3600;
  const total = o.fuel;
  const m = {
    flight: {
      ias: o.ias * 3.6, gs: o.groundSpeed * 3.6, tas: o.tas * 3.6,
      altBaro: o.altMSL, altRadar: o.agl, vs: o.vs,
      heading: o.heading, pitch: o.pitch / DEG, bank: o.bank / DEG,
      slip: o.slip, yawRate: o.yawRate, gload: o.gload,
      velFwd: o.velBodyFwd, velRight: o.velBodyRight,
      wind: { from: windFrom, speed: windSpd, vertical: o.wind ? o.wind.y : 0 },
      densityAlt: o.densityAlt, oat: o.oat, vrs: o.vrs, onGround: o.weightOnWheels,
    },
    engine: {
      nr: o.nr * 100, torque: o.torque * 100,
      engines: p.engines.map((e, i) => ({
        lever: e.lever, running: e.running, starting: e.starting, ng: e.ng * 100, tgt: e.tgt,
        torque: e.torque * 100, fuelFlow: e.fuelFlow * 3600, fire: dmg.fire[i], handle: dmg.fireHandle[i], health: dmg.h['engine' + (i + 1)],
      })),
      startSeq: sim.startSeq ? sim.startSeq.stage : null,
      powerReq: o.powerReq, tgtLimit: d.engines.tgtLimit,
    },
    fuel: {
      tanks: p.fuel.map((t) => ({ label: t.label, kg: t.amount, capacity: t.capacity })),
      external: p.stations.filter((s) => s.type === 'fuel' && !s.jettisoned).map((s) => ({ station: s.id, kg: s.fuel, capacity: s.capacity })),
      total, flow, endurance: flow > 1 ? (total / flow) * 60 : Infinity,
      mass: o.mass, maxGross: d.mass.maxGross, cg: o.cg, leak: dmg.modifiers().fuelLeak * 3600,
      bottles: { ...dmg.bottles },
    },
    assist: {
      level: a.level, custom: a.custom,
      funcs: Object.fromEntries(ASSIST_FUNCS.map((f) => [f, { ...a.cfg[f], ...(a.status[f] || { state: a.cfg[f].enabled ? 'ON' : 'OFF', mode: '', active: false, avail: 1 }) }])),
      flags: { ...a.flags }, trim: { ...a.trim },
    },
    damage: {
      systems: Object.keys(SYSTEMS).map((k) => ({ id: k, label: SYSTEMS[k], health: dmg.h[k] })),
      warnings: dmg.list().map((w) => ({ id: w.id, level: w.level, text: w.text, ack: w.ack })),
      masterWarning: dmg.masterWarning, masterCaution: dmg.masterCaution,
      destroyed: dmg.destroyed, overall: dmg.overall(), log: dmg.log.slice(0, 6),
    },
    controls: {
      pilot: sim.lastPilot ? { ...sim.lastPilot } : null,
      final: sim.lastControls ? { ...sim.lastControls } : null,
      lever: a.lever,
    },
    systems: { ...sim.sys },
    stores: p.stations.map((s) => ({ id: s.id, store: s.store, type: s.type, count: s.count, jettisoned: s.jettisoned, label: s.label })),
    gunRounds: p.gunRounds, flares: p.flares,
  };
  if (g.weapons) m.weapons = g.weapons.displayState();
  if (g.mission) m.nav = g.mission.navState(o);
  return m;
}
