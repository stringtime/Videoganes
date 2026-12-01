// Input shaping & bindings, display model, atmosphere & terrain.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeAxis, readAxis, readButton, describeBinding, detectPadType } from '../src/components/HelicopterInputComponent.js';
import { DEFAULT_BINDINGS, AXIS_ACTIONS, BUTTON_ACTIONS, DEFAULT_AXIS_SETTINGS } from '../src/data/bindings.js';
import { buildDisplayModel } from '../src/sim/displayModel.js';
import { Atmosphere } from '../src/sim/atmosphere.js';
import { WEATHER } from '../src/data/weather.js';
import { TerrainData, MAP, SITES } from '../src/game/terrainData.js';
import { makeSim, calmAtmosphere, run } from './helpers.mjs';

test('axis shaping: dead zone, response curve, sensitivity, invert', () => {
  assert.equal(shapeAxis(0.05, { dz: 0.1 }), 0);
  assert.equal(shapeAxis(1, { dz: 0.1 }), 1);
  assert.ok(Math.abs(shapeAxis(0.55, { dz: 0.1 }) - 0.5) < 1e-9);
  assert.ok(shapeAxis(0.5, { curve: 1 }) < shapeAxis(0.5, { curve: 0 }), 'curve softens centre');
  assert.equal(shapeAxis(1, { curve: 1 }), 1, 'full deflection unchanged');
  assert.equal(shapeAxis(0.5, { sens: 3 }), 1, 'sensitivity clamps at 1');
  assert.equal(shapeAxis(0.5, { invert: true }), -0.5);
  assert.equal(shapeAxis(-0.5, {}), -0.5);
});

test('every action has a default binding; flight axes on keyboard AND gamepad', () => {
  for (const a of Object.keys(BUTTON_ACTIONS)) assert.ok(DEFAULT_BINDINGS.buttons[a].some(Boolean), `button ${a}`);
  for (const a of ['cyclicPitch', 'cyclicRoll', 'pedals', 'collective']) {
    const types = DEFAULT_BINDINGS.axes[a].filter(Boolean).map((b) => b.type);
    assert.ok(types.includes('keys') && types.includes('padAxis'), `axis ${a}: ${types}`);
  }
  for (const a of Object.keys(AXIS_ACTIONS)) { assert.ok(DEFAULT_AXIS_SETTINGS.pad[a]); assert.ok(DEFAULT_AXIS_SETTINGS.kbm[a]); }
  // no duplicate key among flight-critical button actions
  const keys = Object.entries(DEFAULT_BINDINGS.buttons).flatMap(([a, arr]) => arr.filter((b) => b && b.type === 'key').map((b) => [b.code, a]));
  const dup = keys.filter(([c], i) => keys.findIndex(([c2]) => c2 === c) !== i);
  assert.deepEqual(dup, [], 'no duplicate keyboard keys');
  const flightKeys = Object.values(DEFAULT_BINDINGS.axes).flatMap((arr) => arr.filter((b) => b && b.type === 'keys').flatMap((b) => [b.neg, b.pos]));
  assert.ok(!keys.some(([c]) => flightKeys.includes(c)), 'buttons do not overlap flight axes');
});

test('raw device reading for keyboard, mouse and gamepad', () => {
  const raw = { keys: new Set(['KeyW']), mouse: new Set([0]), wheel: -1, mouseDX: 3, mouseDY: 0, pad: { axes: [0, -0.8, 0.2, 0], buttons: [0, 0, 0, 0, 0, 0, 0, 1] } };
  assert.equal(readAxis(DEFAULT_BINDINGS.axes.cyclicPitch[0], raw).v, 1);
  assert.equal(readAxis(DEFAULT_BINDINGS.axes.collective[1], raw).v, 0.8, 'left stick up = collective up');
  assert.equal(readButton(DEFAULT_BINDINGS.buttons.fire[0], raw), true);
  assert.equal(readButton(DEFAULT_BINDINGS.buttons.fire[1], raw), true, 'RT');
  assert.equal(readButton(DEFAULT_BINDINGS.buttons.zoomIn[0], raw), true, 'wheel up');
  assert.equal(describeBinding({ type: 'pad', button: 0 }, 'playstation'), '✕');
  assert.equal(describeBinding({ type: 'pad', button: 0 }, 'xbox'), 'A');
  assert.equal(detectPadType('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)'), 'playstation');
  assert.equal(detectPadType('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)'), 'xbox');
});

test('display model mirrors the simulation state', () => {
  const atm = calmAtmosphere({ windSpeed: 6, windDir: 90 });
  const s = makeSim({ level: 1, y: 700 });
  run(s, atm, 5, { pitch: 0.4 });
  const m = buildDisplayModel({ sim: s });
  const o = s.phys.out;
  assert.equal(m.flight.ias, o.ias * 3.6);
  assert.equal(m.flight.altBaro, o.altMSL);
  assert.equal(m.flight.heading, o.heading);
  assert.equal(m.engine.torque, o.torque * 100);
  assert.equal(m.engine.nr, o.nr * 100);
  assert.equal(m.fuel.total, s.phys.totalFuel());
  assert.ok(Math.abs(m.flight.wind.from - 90) < 25, `wind from ${m.flight.wind.from}`);
  assert.equal(m.assist.level, 1);
  assert.equal(m.assist.funcs.hover.state, 'ON');
  assert.equal(m.gunRounds, 1200);
  // change state -> model follows
  s.damage.h.engine1 = 0; s.damage.ignite(1);
  run(s, atm, 1, {});
  const m2 = buildDisplayModel({ sim: s });
  assert.ok(m2.damage.warnings.some((w) => w.text === 'ENG 2 FIRE'));
  assert.ok(m2.damage.masterWarning);
  assert.equal(m2.engine.engines[0].running, false);
  assert.ok(m2.engine.engines[1].fire);
  s.phys.jettison();
  assert.ok(buildDisplayModel({ sim: s }).stores.every((x) => x.jettisoned || x.store === 'empty'));
});

test('atmosphere: density falls with altitude and heat; wind profile, gusts, terrain updraft', () => {
  const a = new Atmosphere({ ...WEATHER.clear, temp: 15 });
  assert.ok(Math.abs(a.density(0) - 1.225) < 0.01);
  assert.ok(a.density(3000) < 0.95);
  const hot = new Atmosphere({ ...WEATHER.hot });
  assert.ok(hot.density(1000) < a.density(1000));
  assert.ok(hot.densityAltitude(1000) > 1500, 'hot day: density altitude high');
  const T = new TerrainData(7);
  const w = new Atmosphere({ ...WEATHER.gusty, turbulence: 0 }, T);
  const low = w.wind({ x: 0, y: SITES.fob.h + 2, z: 0 }), high = w.wind({ x: 0, y: SITES.fob.h + 500, z: 0 });
  assert.ok(Math.hypot(high.x, high.z) > Math.hypot(low.x, low.z), 'wind stronger aloft');
  const samples = []; for (let t = 0; t < 30; t += 0.5) { w.update(0.5); const v = w.wind({ x: 0, y: SITES.fob.h + 100, z: 0 }); samples.push(Math.hypot(v.x, v.z)); }
  assert.ok(Math.max(...samples) - Math.min(...samples) > 2, 'gusts vary the wind');
  // somewhere in the mountains the wind has a vertical (orographic) component
  let maxUp = 0, minUp = 0;
  for (let x = -3000; x <= 3000; x += 300) for (let z = -4500; z <= 0; z += 300) { const v = w.wind({ x, y: T.height(x, z) + 20, z }); maxUp = Math.max(maxUp, v.y); minUp = Math.min(minUp, v.y); }
  assert.ok(maxUp > 1 && minUp < -1, `updraft ${maxUp} downdraft ${minUp}`);
});

test('terrain: interpolation matches grid vertices; sites flattened; line of sight', () => {
  const T = new TerrainData(7);
  for (const [i, j] of [[10, 20], [200, 150], [383, 383]]) {
    const x = -MAP.half + i * MAP.cell, z = -MAP.half + j * MAP.cell;
    assert.ok(Math.abs(T.height(x, z) - T.H[j * T.n + i]) < 1e-3);
  }
  for (const s of Object.values(SITES)) {
    const n = T.normal(s.x, s.z);
    assert.ok(n.y > 0.995, `${s.label || 'site'} flat`);
  }
  const fob = { x: 0, y: SITES.fob.h + 3, z: 0 };
  assert.equal(T.lineOfSight(fob, { x: 30, y: SITES.fob.h + 3, z: 30 }), true);
  assert.equal(T.lineOfSight(fob, { x: SITES.pass.x, y: SITES.pass.h + 3, z: SITES.pass.z }), false, 'mountains block the view to the pass');
});

test('helicopter lands on real mountain terrain (FOB pad) with level 1', () => {
  const T = new TerrainData(7);
  const atm = new Atmosphere({ ...WEATHER.clear, turbulence: 0 }, T);
  const s = makeSim({ level: 1, y: SITES.fob.h + 40, ground: SITES.fob.h });
  s.phys.pos.x = 0; s.phys.pos.z = 0;
  run(s, atm, 40, { collectiveRate: -1 });
  assert.ok(s.phys.out.weightOnWheels, 'landed');
  assert.ok(Math.abs(s.phys.pos.y - (SITES.fob.h + 1.9)) < 0.3, `on pad ${s.phys.pos.y - SITES.fob.h}`);
  assert.equal(s.damage.h.gear, 1);
});
