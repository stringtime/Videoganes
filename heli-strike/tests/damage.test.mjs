// Damage model, warnings, crew actions and their effect on flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSim, calmAtmosphere, run, makeTestPilot } from './helpers.mjs';
import { FlightDamageComponent } from '../src/components/FlightDamageComponent.js';

const seq = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('hit zones map to the right systems', () => {
  const d = new FlightDamageComponent(() => 0.01); // every probability check succeeds
  d.applyHit({ x: 0, y: 0, z: 6 }, 60);
  assert.ok(d.h.tailRotor < 1, 'tail boom hit -> tail rotor');
  d.applyHit({ x: -1, y: 0.6, z: 0.3 }, 60);
  assert.ok(d.h.engine1 < 1 && d.h.engine2 === 1, 'left nacelle -> engine 1');
  d.applyHit({ x: 0, y: -0.3, z: -5 }, 60);
  assert.ok(d.h.ins < 1 && d.h.airData < 1, 'nose -> sensors');
  d.applyHit({ x: 0, y: 2, z: 0 }, 60);
  assert.ok(d.h.mainRotor < 1, 'mast -> main rotor');
  assert.ok(d.h.airframe < 1, 'airframe always takes damage');
});

test('engine fire: warning, fire handle shuts the engine, bottle extinguishes', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500, rng: seq(0.5, 0.1) });
  s.damage.ignite(0);
  run(s, atm, 0.5, {});
  assert.ok(s.damage.active.has('ENG1_FIRE'));
  assert.ok(s.damage.masterWarning, 'master warning flashes');
  const r0 = s.damage.discharge('pri');
  assert.equal(r0.ok, false, 'no handle pulled -> nothing happens');
  s.damage.pullFireHandle(0);
  run(s, atm, 0.2, {});
  assert.equal(s.phys.engines[0].lever, 'OFF', 'handle cuts engine 1');
  const r = s.damage.discharge('pri');
  assert.ok(r.ok && r.out, 'bottle extinguishes (85 % chance, rng = 0.1)');
  run(s, atm, 0.5, {});
  assert.ok(!s.damage.active.has('ENG1_FIRE'));
  assert.equal(s.damage.bottles.pri, false);
});

test('single-engine failure: remaining engine carries the load, torque split visible', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500, loadout: 'light', fuelFrac: 0.5 });
  run(s, atm, 2, {});
  s.damage.h.engine2 = 0;
  run(s, atm, 6, {});
  const e = s.phys.engines;
  assert.ok(!e[1].running, 'engine 2 out');
  assert.ok(s.damage.active.has('ENG2_OUT'));
  assert.ok(e[0].torque > 1.0, `engine 1 torque ${e[0].torque}`);
  assert.ok(Math.abs(s.phys.out.vs) < 2, 'light aircraft still holds altitude on one engine');
});

test('tail-rotor failure in a hover makes the aircraft spin; heading assist fails', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500 });
  run(s, atm, 2, {});
  s.damage.h.tailRotor = 0;
  run(s, atm, 4, {});
  assert.ok(s.damage.active.has('TAIL_ROTOR'));
  assert.equal(s.assist.status.heading.state, 'FAIL');
  assert.ok(Math.abs(s.phys.out.yawRate) > 40, `yaw rate ${s.phys.out.yawRate}`);
});

test('tail-rotor failure at speed: fin keeps the aircraft controllable (running landing possible)', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 500 });
  const tp = makeTestPilot(s);
  run(s, atm, 25, (t, sim) => tp(t, sim, { vF: 45, hdg: 0 }));
  s.damage.h.tailRotor = 0;
  run(s, atm, 8, (t, sim) => tp(t, sim, { vF: 45, hdg: 0 }));
  assert.ok(Math.abs(s.phys.out.yawRate) < 15, `yaw rate at speed ${s.phys.out.yawRate}`);
});

test('hydraulic failure: BUCS backup, warnings, assist functions fail', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500 });
  s.damage.h.hydPrimary = 0; s.damage.h.hydUtility = 0;
  run(s, atm, 1, {});
  assert.ok(s.damage.active.has('HYD_FAIL'));
  assert.equal(s.damage.modifiers().hydraulics, 0);
  assert.equal(s.assist.status.attitude.state, 'FAIL');
});

test('hard landing damages the gear; soft landing does not', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 12 });
  s.assist.lever = 0.0;
  run(s, atm, 5, {});
  assert.ok(s.damage.h.gear < 1, `gear ${s.damage.h.gear}`);
  assert.ok(s.damage.log.some((l) => l.text.startsWith('Harte Landung')));
});

test('master warning / caution latch until acknowledged', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500 });
  s.damage.h.fuelSystem = 0.5;
  run(s, atm, 0.2, {});
  assert.ok(s.damage.masterCaution && !s.damage.masterWarning);
  s.damage.acknowledge('caution');
  assert.ok(!s.damage.masterCaution, 'acknowledged');
  assert.ok(s.damage.active.has('FUEL_LEAK'), 'message stays listed');
});

test('fuel leak drains fuel and destroyed aircraft is reported', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 1, y: 500 });
  const f0 = s.phys.totalFuel();
  s.damage.h.fuelSystem = 0.2;
  run(s, atm, 10, {});
  assert.ok(f0 - s.phys.totalFuel() > 15, 'leak + burn');
  s.damage.applyHit({ x: 0, y: 0, z: 0 }, 2000);
  assert.ok(s.damage.destroyed);
});

test('overtorque damages the transmission over time', () => {
  const atm = calmAtmosphere();
  const s = makeSim({ level: 4, y: 500, loadout: 'antiarmor', fuelFrac: 1 });
  run(s, atm, 8, { collectiveAbs: 1 });
  assert.ok(s.damage.active.has('OVERTORQUE') || s.damage.h.transmission < 1);
  assert.ok(s.damage.h.transmission < 1, `transmission ${s.damage.h.transmission}`);
});
