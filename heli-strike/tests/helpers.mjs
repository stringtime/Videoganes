// Shared helpers for the Node test-suite (node --test tests/)
import { HelicopterSim } from '../src/sim/HelicopterSim.js';
import { APACHE } from '../src/data/apache.js';
import { Atmosphere } from '../src/sim/atmosphere.js';
import { WEATHER } from '../src/data/weather.js';
import { clamp, DEG, G, wrapPi } from '../src/core/math.js';

export const DT = 1 / 60;

export function calmAtmosphere(over = {}, terrain = null) {
  return new Atmosphere({ ...WEATHER.clear, windSpeed: 0, gust: 0, turbulence: 0, temp: 15, ...over }, terrain);
}

export function makeSim({ level = 1, loadout = 'standard', fuelFrac = 0.85, y = null, ground = 0, heading = 0, enginesRunning = true, rng = () => 0.5 } = {}) {
  const sim = new HelicopterSim(APACHE, { rng });
  sim.reset({ loadout, fuelFrac, y, ground, heading, enginesRunning });
  sim.assist.applyLevel(level);
  if (y != null && y > ground + 5) { sim.assist.lever = 0.55; sim.assist.lastColl = 0.55; sim.sys.parkBrake = false; }
  return sim;
}

export const pilotInput = (o = {}) => ({ pitch: 0, roll: 0, yaw: 0, collectiveRate: 0, collectiveAbs: null, ...o });

// Run for `seconds`; input may be an object or fn(t, sim) -> object. Returns sampled history.
export function run(sim, atm, seconds, input = {}, sample = null) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    atm.update(DT);
    const inp = typeof input === 'function' ? input(i * DT, sim) : input;
    sim.step(DT, pilotInput(inp), atm);
    if (sample) sample(sim, i * DT);
  }
  return sim.phys.out;
}

// A "test pilot" that flies with RAW controls only (used to prove manual
// mode is controllable). Targets: vF/vR (m/s body ground speed), vs (m/s), hdg (deg).
export function makeTestPilot(sim) {
  const C = sim.def.controls;
  const I = { p: 0, r: 0, y: 0, c: 0.5 };
  return (t, s, tgt) => {
    const o = s.phys.out, w = s.phys.omega, dt = DT;
    const aF = clamp(0.35 * ((tgt.vF ?? 0) - o.velBodyFwd), -4, 4);
    const aR = clamp(0.35 * ((tgt.vR ?? 0) - o.velBodyRight), -4, 4);
    const pitchT = clamp(-Math.atan(aF / G), -18 * DEG, 18 * DEG);
    const bankT = clamp(Math.atan(aR / G), -25 * DEG, 25 * DEG);
    const eP = pitchT - o.pitch, eB = bankT - o.bank;
    I.p = clamp(I.p + eP * dt * 1.2, -0.5, 0.5);
    I.r = clamp(I.r + eB * dt * 1.2, -0.5, 0.5);
    const pitch = clamp(-(5 * eP - 2.2 * w.x + I.p * 3) / C.pitch.power, -1, 1);
    const roll = clamp((10 * eB - 2.5 * -w.z + I.r * 5) / C.roll.power, -1, 1);
    const eH = tgt.hdg == null ? 0 : wrapPi((tgt.hdg - o.heading) * DEG);
    const rCmd = tgt.yawRate != null ? tgt.yawRate * DEG : clamp(eH * 1.2, -0.5, 0.5);
    I.y = clamp(I.y + (rCmd - -w.y) * dt * 1.5, -0.6, 0.6);
    const yaw = clamp((2.5 * (rCmd - -w.y) + I.y * 2), -1, 1);
    const vsT = tgt.vs ?? 0;
    I.c = clamp(I.c + (vsT - o.vs) * 0.05 * dt, 0, 1);
    const collectiveAbs = clamp(I.c + (vsT - o.vs) * 0.05, 0, 1);
    return { pitch, roll, yaw, collectiveAbs };
  };
}
