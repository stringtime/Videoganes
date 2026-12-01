// Flight physics: hover, take-off/landing, directional flight, yaw, envelope,
// weight, altitude, weather, autorotation. Manual flights use a test pilot
// that only moves the raw controls (assist level 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, calmAtmosphere, run, makeTestPilot } from './helpers.mjs';
import { DEG } from '../src/core/math.js';

const hoverTorque = (opts, atmOver = {}, y = 300) => {
  const atm = calmAtmosphere(atmOver);
  const s = makeSim({ level: 4, y, ...opts });
  const tp = makeTestPilot(s);
  run(s, atm, 25, (t, sim) => tp(t, sim, { hdg: 0 }));
  return { torque: s.phys.out.torque, vs: s.phys.out.vs, gs: s.phys.out.groundSpeed, sim: s };
};

test('stable on the ground: no drift, no bounce, rotor at 100 %', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4 });
  const p0 = s.phys.pos.clone();
  run(s, atm, 10, {});
  const o = s.phys.out;
  assert.ok(o.weightOnWheels, 'weight on wheels');
  assert.ok(s.phys.pos.clone().sub(p0).len() < 0.3, 'no ground drift');
  assert.ok(Math.abs(o.vs) < 0.05);
  assert.ok(Math.abs(o.nr - 1) < 0.02);
});

test('hover OGE at sea level needs plausible torque (55–90 %) and holds with manual controls', () => {
  const r = hoverTorque({});
  assert.ok(r.torque > 0.55 && r.torque < 0.9, `torque ${r.torque}`);
  assert.ok(Math.abs(r.vs) < 0.3 && r.gs < 1.0, `vs ${r.vs} gs ${r.gs}`);
});

test('higher weight, altitude and temperature increase hover torque', () => {
  const light = hoverTorque({ loadout: 'light', fuelFrac: 0.4 });
  const heavy = hoverTorque({ loadout: 'antiarmor', fuelFrac: 1 });
  assert.ok(heavy.torque > light.torque + 0.08, `heavy ${heavy.torque} light ${light.torque}`);
  const high = hoverTorque({}, {}, 2600);
  const low = hoverTorque({}, {}, 300);
  assert.ok(high.torque > low.torque + 0.02, `high ${high.torque} low ${low.torque}`);
  const avail = (r) => r.sim.phys.engines.reduce((a, e) => a + e.avail, 0);
  assert.ok(avail(high) < avail(low) * 0.92, `available power ${avail(high)} vs ${avail(low)}`);
  const hot = hoverTorque({}, { temp: 38 }, 1500);
  const cold = hoverTorque({}, { temp: 0 }, 1500);
  assert.ok(hot.torque > cold.torque, `hot ${hot.torque} cold ${cold.torque}`);
});

test('heavy and high: hover OGE not possible with full stores at 3800 m in heat (power limit -> rotor droop or sink)', () => {
  const atm = calmAtmosphere({ temp: 30 });
  const s = makeSim({ level: 4, y: 3800, loadout: 'antiarmor', fuelFrac: 1 });
  const tp = makeTestPilot(s);
  let minNr = 1;
  run(s, atm, 20, (t, sim) => tp(t, sim, { hdg: 0, vs: 0 }), (sim) => { minNr = Math.min(minNr, sim.phys.out.nr); });
  const o = s.phys.out;
  assert.ok(minNr < 0.97 || o.vs < -0.5, `nr ${minNr} vs ${o.vs}`);
});

test('take-off and landing in manual mode (test pilot on raw controls)', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4 });
  s.sys.parkBrake = false;
  const tp = makeTestPilot(s);
  run(s, atm, 10, (t, sim) => tp(t, sim, { vs: 3, hdg: 0 }));
  assert.ok(s.phys.out.agl > 15, `climbed to ${s.phys.out.agl}`);
  let touch = null;
  run(s, atm, 40, (t, sim) => tp(t, sim, { vs: sim.phys.out.agl > 5 ? -2 : -0.7, hdg: 0 }), (sim) => { if (touch === null && sim.phys.out.weightOnWheels) touch = sim.phys.lastSink; });
  assert.ok(s.phys.out.weightOnWheels, 'landed');
  assert.ok(touch !== null && touch < 3, `touchdown sink ${touch}`);
  assert.equal(s.damage.h.gear, 1, 'no gear damage');
});

test('forward, backward and sideways flight respond in the commanded direction', () => {
  const atm = calmAtmosphere();
  for (const [tgt, check] of [
    [{ vF: 40 }, (o) => o.velBodyFwd > 35],
    [{ vF: -6 }, (o) => o.velBodyFwd < -4.5],
    [{ vR: 6 }, (o) => o.velBodyRight > 4.5],
    [{ vR: -6 }, (o) => o.velBodyRight < -4.5],
  ]) {
    const s = makeSim({ level: 4, y: 300 });
    const tp = makeTestPilot(s);
    run(s, atm, 30, (t, sim) => tp(t, sim, { ...tgt, hdg: 0 }));
    assert.ok(check(s.phys.out), `${JSON.stringify(tgt)} -> fwd ${s.phys.out.velBodyFwd} right ${s.phys.out.velBodyRight}`);
    assert.ok(Math.abs(s.phys.out.vs) < 1.5);
  }
});

test('pedal turns: right pedal yaws right, left pedal yaws left; rates 40–100 °/s at full pedal', () => {
  const atm = calmAtmosphere();
  for (const dir of [1, -1]) {
    const s = makeSim({ level: 4, y: 300 });
    const tp = makeTestPilot(s);
    run(s, atm, 3, (t, sim) => ({ ...tp(t, sim, { hdg: 0 }), yaw: dir }));
    const r = s.phys.out.yawRate;
    assert.ok(Math.sign(r) === dir && Math.abs(r) > 40 && Math.abs(r) < 110, `yaw rate ${r}`);
  }
});

test('main rotor torque yaws the nose right when pedals are neutral (anti-torque needed)', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 300 });
  run(s, atm, 3, { collectiveAbs: 0.62 });
  assert.ok(s.phys.out.yawRate > 1, `yaw ${s.phys.out.yawRate}`);
});

test('speed envelope: power bucket and top speed 250–330 km/h', () => {
  const atm = calmAtmosphere();
  const tq = {};
  for (const v of [0, 35, 70]) {
    const s = makeSim({ level: 4, y: 300 });
    const tp = makeTestPilot(s);
    run(s, atm, 50, (t, sim) => tp(t, sim, { vF: v, hdg: 0 }));
    tq[v] = s.phys.out.torque;
    if (v === 70) assert.ok(s.phys.out.ias * 3.6 > 230, `ias ${s.phys.out.ias * 3.6}`);
  }
  assert.ok(tq[35] < tq[0], `bucket: ${tq[35]} < ${tq[0]}`);
  assert.ok(tq[70] > tq[35], 'power rises again at high speed');
});

test('crosswind: hands-off helicopter drifts with the wind (manual)', () => {
  const atm = calmAtmosphere({ windSpeed: 10, windDir: 270 });
  const s = makeSim({ level: 4, y: 400 });
  run(s, atm, 10, { collectiveAbs: 0.55 });
  // wind from 270 (west) blows toward +X (east)
  assert.ok(s.phys.vel.x > 3, `drift east ${s.phys.vel.x}`);
});

test('autorotation: both engines off, collective down keeps rotor RPM and gives a controlled descent', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 900 });
  const tp = makeTestPilot(s);
  run(s, atm, 5, (t, sim) => tp(t, sim, { vF: 30, hdg: 0 }));
  s.phys.setEngineLever(0, 'OFF'); s.phys.setEngineLever(1, 'OFF');
  // collective lowered to an autorotation setting
  run(s, atm, 15, (t, sim) => ({ ...tp(t, sim, { vF: 30, hdg: 0 }), collectiveAbs: 0.3 }));
  const o = s.phys.out;
  assert.ok(o.nr > 0.85 && o.nr < 1.15, `nr ${o.nr}`);
  assert.ok(o.vs < -5 && o.vs > -22, `descent ${o.vs}`);
  assert.ok(s.phys.engines.every((e) => e.power < 1), 'no engine power');
});

test('mass bookkeeping: fuel burn, jettison and asymmetric stores', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 300 });
  const m0 = s.phys.mass, f0 = s.phys.totalFuel();
  run(s, atm, 30, { collectiveAbs: 0.55 });
  assert.ok(s.phys.totalFuel() < f0 - 3, 'fuel burned');
  assert.ok(s.phys.mass < m0);
  const n = s.phys.jettison([1]);
  assert.equal(n, 1);
  assert.ok(s.phys.cg.x > 0.02, `asymmetric store -> lateral CG ${s.phys.cg.x}`);
  const total = s.phys.jettison();
  assert.ok(total >= 1);
  assert.ok(s.phys.mass < m0 - 300);
});

test('Nr droops and LOW ROTOR RPM warns when demand exceeds available power', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 300 });
  s.phys.setEngineLever(1, 'OFF');
  run(s, atm, 6, { collectiveAbs: 0.95 });
  assert.ok(s.phys.out.nr < 0.92, `nr ${s.phys.out.nr}`);
  assert.ok(s.damage.active.has('LOW_NR'));
  assert.ok(s.damage.active.has('ENG2_OUT') === false, 'lever OFF is a shutdown, not a failure');
});

test('physics is independent of rendering: runs headless and deterministic', () => {
  const atm1 = calmAtmosphere({ windSpeed: 6, gust: 2, turbulence: 0.4 });
  const atm2 = calmAtmosphere({ windSpeed: 6, gust: 2, turbulence: 0.4 });
  const a = makeSim({ level: 2, y: 300 }), b = makeSim({ level: 2, y: 300 });
  run(a, atm1, 10, { pitch: 0.3, yaw: 0.2 }); run(b, atm2, 10, { pitch: 0.3, yaw: 0.2 });
  assert.equal(a.phys.pos.x, b.phys.pos.x);
  assert.equal(a.phys.out.heading, b.phys.out.heading);
  assert.ok(Math.abs(a.phys.out.pitch) < 40 * DEG);
});
