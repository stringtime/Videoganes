// Flight assist: levels 1-4, independent functions, immediate effect,
// damage degradation, protections, landing assist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, calmAtmosphere, run } from './helpers.mjs';
import { ASSIST_LEVELS, ASSIST_FUNCS } from '../src/components/FlightAssistComponent.js';
import { V3 } from '../src/core/math.js';

test('levels 1-4 set all six functions as documented', () => {
  const s = makeSim();
  for (const n of [1, 2, 3, 4]) {
    s.assist.applyLevel(n);
    for (const f of ASSIST_FUNCS) {
      assert.equal(s.assist.cfg[f].enabled, ASSIST_LEVELS[n].funcs[f][0]);
      assert.equal(s.assist.cfg[f].strength, ASSIST_LEVELS[n].funcs[f][1]);
    }
    assert.equal(s.assist.custom, false);
  }
  assert.ok(Object.values(s.assist.cfg).every((c) => !c.enabled), 'level 4 = everything off');
  s.assist.toggleFunction('hover');
  assert.equal(s.assist.custom, true, 'single change -> custom');
});

test('level 1 hands-off in 8 m/s crosswind: holds position (drift < 4 m in 20 s)', () => {
  const atm = calmAtmosphere({ windSpeed: 8, windDir: 270, gust: 2, turbulence: 0.3 });
  const s = makeSim({ level: 1, y: 600 });
  run(s, atm, 6, {});
  const p0 = s.phys.pos.clone();
  run(s, atm, 20, {});
  const d = Math.hypot(s.phys.pos.x - p0.x, s.phys.pos.z - p0.z);
  assert.ok(d < 4, `drift ${d}`);
  assert.ok(Math.abs(s.phys.pos.y - p0.y) < 3, 'altitude held');
});

test('level 2 hands-off: no runaway (speed < 3 m/s, attitude < 10°)', () => {
  const atm = calmAtmosphere({ windSpeed: 5, windDir: 200, gust: 1, turbulence: 0.2 });
  const s = makeSim({ level: 2, y: 600 });
  run(s, atm, 20, {});
  const o = s.phys.out;
  assert.ok(o.groundSpeed < 3, `gs ${o.groundSpeed}`);
  assert.ok(Math.abs(o.pitch) < 0.17 && Math.abs(o.bank) < 0.17);
});

test('level 4 (manual) hands-off drifts with the wind – assistance makes the difference', () => {
  const atm = calmAtmosphere({ windSpeed: 8, windDir: 270 });
  const s = makeSim({ level: 4, y: 600 });
  run(s, atm, 15, { collectiveAbs: 0.56 });
  assert.ok(s.phys.out.groundSpeed > 4, `gs ${s.phys.out.groundSpeed}`);
});

test('strong assist: stick commands attitude (ACAH) and release returns to level', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 600 });
  run(s, atm, 12, { pitch: 1 }); // accelerate out of the hover regime
  assert.ok(s.phys.out.ias > 20, `ias ${s.phys.out.ias}`);
  run(s, atm, 3, { roll: 0.8, pitch: 0.4 });
  assert.ok(s.phys.out.bank > 0.35, `bank ${s.phys.out.bank}`);
  run(s, atm, 4, { pitch: 0.4 });
  assert.ok(Math.abs(s.phys.out.bank) < 0.06, `levels out ${s.phys.out.bank}`);
});

test('turning a single function on/off acts immediately and bumplessly (altitude assist)', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 600 });
  s.assist.lever = 0.62; // too much collective: climbing
  run(s, atm, 3, {});
  assert.ok(s.phys.out.vs > 0.8, 'climbing without assist');
  const before = s.lastControls.collective;
  s.assist.setFunction('altitude', { enabled: true, strength: 1 });
  run(s, atm, 1 / 60, {});
  assert.ok(Math.abs(s.lastControls.collective - before) < 0.05, 'no collective jump on engage');
  run(s, atm, 8, {});
  assert.ok(Math.abs(s.phys.out.vs) < 0.5, `vs held ${s.phys.out.vs}`);
  const held = s.lastControls.collective;
  s.assist.setFunction('altitude', { enabled: false });
  run(s, atm, 1 / 60, {});
  assert.ok(Math.abs(s.lastControls.collective - held) < 0.05, 'no jump on disengage');
});

test('heading assist holds heading against torque; without it the nose wanders', () => {
  const atm = calmAtmosphere();
  const a = makeSim({ level: 4, y: 600 }); a.assist.setFunction('heading', { enabled: true, strength: 0.6 }); a.assist.setFunction('altitude', { enabled: true, strength: 1 });
  const b = makeSim({ level: 4, y: 600 }); b.assist.setFunction('altitude', { enabled: true, strength: 1 });
  run(a, atm, 10, {}); run(b, atm, 10, {});
  const hA = a.phys.out.heading;
  assert.ok(Math.min(hA, 360 - hA) < 3, `with assist heading ${hA}`);
  const hB = b.phys.out.heading;
  assert.ok(Math.min(hB, 360 - hB) > 10, `without assist heading drifts to ${hB}`);
});

test('damage degrades or disables assist functions (INS loss -> attitude FAIL)', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 600 });
  run(s, atm, 1, {});
  assert.equal(s.assist.status.attitude.state, 'ON');
  s.damage.h.ins = 0.6;
  run(s, atm, 0.5, {});
  assert.equal(s.assist.status.attitude.state, 'DEGR');
  s.damage.h.ins = 0.1;
  run(s, atm, 0.5, {});
  assert.equal(s.assist.status.attitude.state, 'FAIL');
  assert.equal(s.assist.status.hover.state, 'FAIL');
  assert.ok(s.damage.active.has('ASSIST_FAIL'), 'caution raised');
  s.damage.h.tailRotor = 0.2;
  run(s, atm, 0.2, {});
  assert.equal(s.assist.status.heading.state, 'FAIL');
});

test('torque protection limits overtorque on a full climb command', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 600, loadout: 'antiarmor', fuelFrac: 1 });
  let maxTq = 0;
  run(s, atm, 10, { collectiveRate: 1 }, (sim) => { maxTq = Math.max(maxTq, sim.phys.out.torque); });
  assert.ok(maxTq < 1.08, `max torque ${maxTq}`);
  assert.equal(s.damage.h.transmission, 1);
});

test('landing assist limits sink rate: full collective-down from 30 m lands softly; manual does not', () => {
  const atm = calmAtmosphere();
  const soft = makeSim({ level: 4, y: 32 });
  soft.assist.setFunction('landing', { enabled: true, strength: 0.6 });
  soft.assist.lever = 0.3; // collective well below hover
  let sink = null;
  run(soft, atm, 25, {}, (sim) => { if (sink === null && sim.phys.out.onGround) sink = sim.phys.lastSink; });
  assert.ok(sink !== null && sink < soft.def.gear.safeSink, `assisted touchdown ${sink}`);
  const hard = makeSim({ level: 4, y: 32 });
  hard.assist.lever = 0.3;
  let sink2 = null;
  run(hard, atm, 25, {}, (sim) => { if (sink2 === null && sim.phys.out.onGround) sink2 = sim.phys.lastSink; });
  assert.ok(sink2 > hard.def.gear.safeSink, `unassisted touchdown ${sink2}`);
});

test('landing assist sets flat pitch and brake after touchdown', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 20 });
  run(s, atm, 25, { collectiveRate: -1 });
  assert.ok(s.phys.out.weightOnWheels);
  assert.ok(s.lastControls.collective < 0.15, `collective ${s.lastControls.collective}`);
  assert.equal(s.lastControls.brake, true);
});

test('manual trim: trim button keeps the current cyclic position', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 600 });
  run(s, atm, 0.5, { pitch: 0.2, collectiveAbs: 0.55 });
  run(s, atm, 1 / 60, { pitch: 0.2, trimSet: true, collectiveAbs: 0.55 });
  assert.ok(Math.abs(s.assist.trim.pitch - 0.2) < 1e-6);
  run(s, atm, 0.5, { pitch: 0.2, collectiveAbs: 0.55 }); // stick still held -> latched, no double input
  assert.ok(Math.abs(s.lastControls.pitch - 0.2) < 0.05, `effective ${s.lastControls.pitch}`);
  run(s, atm, 0.5, { pitch: 0, collectiveAbs: 0.55 }); // released stick: trim holds
  assert.ok(Math.abs(s.lastControls.pitch - 0.2) < 0.05);
  run(s, atm, 1 / 60, { trimReset: true, collectiveAbs: 0.55 });
  assert.equal(s.assist.trim.pitch, 0);
});

test('trim assist compensates asymmetric stores (lateral CG) without pilot input', () => {
  const atm = calmAtmosphere();
  const mk = (trimOn) => {
    const s = makeSim({ level: 4, y: 600 });
    s.assist.setFunction('altitude', { enabled: true, strength: 1 });
    s.assist.setFunction('attitude', { enabled: true, strength: 0.3 });
    if (trimOn) s.assist.setFunction('trim', { enabled: true, strength: 1 });
    s.phys.jettison([3, 4]); // all right-side stores gone -> heavy left
    run(s, atm, 20, {});
    return Math.abs(s.phys.out.bank);
  };
  const without = mk(false), withTrim = mk(true);
  assert.ok(withTrim < without, `bank with trim ${withTrim} < without ${without}`);
});

test('hover-assist ground-velocity hold also works with wind from any direction', () => {
  for (const dir of [0, 90, 180, 270]) {
    const atm = calmAtmosphere({ windSpeed: 7, windDir: dir });
    const s = makeSim({ level: 2, y: 500 });
    run(s, atm, 15, {});
    assert.ok(s.phys.out.groundSpeed < 2.5, `wind ${dir}: gs ${s.phys.out.groundSpeed}`);
  }
  assert.ok(new V3(1, 0, 0).len() === 1);
});
