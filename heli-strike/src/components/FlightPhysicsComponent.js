// FlightPhysicsComponent
// Hybrid helicopter flight model: momentum-theory rotor thrust and power,
// rotor RPM dynamics with engine governor, rate-damped rotational dynamics,
// aerodynamic couplings, fuselage drag, ground effect, ETL, vortex ring
// state, mass/CG from fuel and external stores, spring-damper landing gear.
//
// Independent of rendering, cockpit and DOM. Inputs are normalized control
// positions after the assist layer:
//   controls.pitch      -1..1  (+1 = cyclic forward, nose down)
//   controls.roll       -1..1  (+1 = cyclic right)
//   controls.yaw        -1..1  (+1 = right pedal, nose right)
//   controls.collective  0..1
//   controls.brake       bool  (wheel / parking brake)
import { V3, Quat, G, DEG, clamp, smoothstep, damp, attitudeOf, smoothNoise1 } from '../core/math.js';
import { buildStations, stationMass } from '../data/loadouts.js';
import { RHO0 } from '../sim/atmosphere.js';

const SUBSTEP = 1 / 240;
const NO_DAMAGE = Object.freeze({
  engine: [1, 1], engineFlameout: [false, false], mainRotor: 1, tailRotor: 1, hydraulics: 1,
  transmission: 1, fuelLeak: 0, gear: 1, airframe: 1,
});

export class FlightPhysicsComponent {
  constructor(def) {
    this.def = def;
    this.pos = new V3(); this.vel = new V3(); this.q = new Quat(); this.omega = new V3();
    this.act = { pitch: 0, roll: 0, yaw: 0, collective: 0 }; // actuator positions (after servo lag)
    this.events = [];
    this.out = {}; // derived outputs for displays, assist and audio
    this._noise = smoothNoise1(5);
    this.time = 0;
    this.reset({});
  }

  // ---------------------------------------------------------------- setup
  reset({ x = 0, z = 0, y = null, heading = 0, ground = 0, enginesRunning = true, loadout = 'standard', fuelFrac = 0.85, airspeed = 0, collective = 0 } = {}) {
    const d = this.def;
    this.q.setFromEuler(-heading * DEG, 0, 0);
    this.omega.set(0, 0, 0);
    // place on gear: CG above ground such that main gear just touches
    const gy = -d.gear.points[0].y;
    this.pos.set(x, y ?? ground + gy - 0.08, z);
    const fwd = this.q.rotate(new V3(0, 0, -1));
    this.vel.copy(fwd).scale(airspeed);
    this.engines = Array.from({ length: d.engines.count }, () => ({
      lever: enginesRunning ? 'FLY' : 'OFF', running: enginesRunning, ng: enginesRunning ? 1 : 0,
      power: enginesRunning ? (collective > 0.2 ? 850 : 120) : 0, torque: 0, tgt: 15, startT: 0, starting: false, fuelFlow: 0,
    }));
    this.omegaR = enginesRunning ? d.rotor.omega : 0;
    this.fuel = d.fuel.tanks.map((t) => ({ ...t, amount: t.capacity * fuelFrac }));
    this.stations = buildStations(loadout, d.stations);
    this.gunRounds = d.weapons.gun.rounds;
    this.flares = d.weapons.flares.count;
    this.brake = true;
    this.contact = d.gear.points.map(() => false);
    this.act = { pitch: 0, roll: 0, yaw: 0, collective };
    this.events.length = 0;
    this.time = 0; this.lastSink = 0; this.vrs = 0; this.gload = 1;
    this.accel = new V3(0, 0, 0);
    this.arc = { pitch: 0, roll: 0, yawRate: 0, heading: heading * DEG, landed: y == null };
    this.updateMass();
    this.computeOutputs(null, null);
  }

  // ---------------------------------------------------------------- mass & CG
  updateMass() {
    const d = this.def;
    let m = d.mass.empty + d.mass.crew;
    let mx = 0, mz = 0;
    for (const t of this.fuel) { m += t.amount; mz += t.amount * t.z; }
    const gunMass = this.gunRounds * d.weapons.gun.mass;
    m += gunMass; mz += gunMass * -0.4;
    let storeDrag = 0;
    for (const s of this.stations) {
      const sm = stationMass(s);
      m += sm; mx += sm * s.x; mz += sm * s.z;
      if (!s.jettisoned) storeDrag += s.drag;
    }
    this.mass = m;
    this.cg = { x: mx / m, z: mz / m };
    this.storeDrag = storeDrag;
    const k = m / d.mass.refMass;
    this.inertia = { pitch: d.mass.inertia.pitch * k, yaw: d.mass.inertia.yaw * k, roll: d.mass.inertia.roll * k };
  }

  totalFuel() { return this.fuel.reduce((a, t) => a + t.amount, 0) + this.stations.reduce((a, s) => a + (s.jettisoned ? 0 : s.fuel), 0); }

  drawFuel(kg) {
    // external tanks first, then aft and forward tank alternately (balanced)
    for (const s of this.stations) {
      if (kg <= 0) break;
      if (s.type === 'fuel' && !s.jettisoned && s.fuel > 0) { const t = Math.min(s.fuel, kg); s.fuel -= t; kg -= t; }
    }
    if (kg > 0) {
      const tot = this.fuel.reduce((a, t) => a + t.amount, 0);
      if (tot <= 0) return false;
      for (const t of this.fuel) t.amount = Math.max(0, t.amount - kg * (t.amount / tot));
    }
    return true;
  }

  leakFuel(kg) {
    // leaks hit the internal tanks
    const tot = this.fuel.reduce((a, t) => a + t.amount, 0);
    if (tot <= 0) return;
    for (const t of this.fuel) t.amount = Math.max(0, t.amount - kg * (t.amount / tot));
  }

  jettison(stationIds = null) {
    let n = 0;
    for (const s of this.stations) {
      if (s.jettisoned || s.store === 'empty') continue;
      if (stationIds && !stationIds.includes(s.id)) continue;
      s.jettisoned = true; s.count = 0; s.fuel = 0; n++;
    }
    this.updateMass();
    if (n) this.events.push({ type: 'jettison', count: n });
    return n;
  }

  // ---------------------------------------------------------------- engines
  setEngineLever(i, lever) {
    const e = this.engines[i];
    if (!e || e.lever === lever) return;
    const prev = e.lever;
    e.lever = lever;
    if (prev === 'OFF' && lever !== 'OFF' && !e.running) { e.starting = true; e.startT = 0; }
    if (lever === 'OFF') { e.running = false; e.starting = false; }
  }

  // ---------------------------------------------------------------- main step
  step(dt, controls, atm, dmg = NO_DAMAGE) {
    this.events.length = 0;
    let t = dt;
    while (t > 1e-6) {
      const h = Math.min(SUBSTEP, t);
      this.substep(h, controls, atm, dmg);
      t -= h;
    }
    this.updateMass();
    this.computeOutputs(atm, dmg);
  }

  // ------------------------------------------------------------ arcade model
  // Simple, forgiving flight model (taken over from "Stahlfalke"):
  //  - stick = attitude: release it and the helicopter levels out and brakes
  //  - collective = climb rate: centred holds the height, no power limits
  //  - banking turns the nose by itself (coordinated turns)
  // Engines, fuel, stores, damage and all outputs stay the same as in the
  // simulation, so displays, missions, co-op and damage keep working.
  arcadeStep(dt, pilot, atm, dmg = NO_DAMAGE, destroyed = false) {
    this.events.length = 0;
    const d = this.def, A = this.arc, E = d.engines;
    this.time += dt;
    const ys = (x, t, r) => x + (t - x) * (1 - Math.exp(-r * dt));
    // engines: simple start, spool and governor
    const fuelLeft = this.totalFuel() > 0;
    this.engines.forEach((e, i) => {
      if (dmg.engineFlameout[i] || dmg.engine[i] <= 0.02 || !fuelLeft) { e.running = false; e.starting = false; }
      if (e.lever === 'OFF') { e.running = false; e.starting = false; }
      else if (!e.running && fuelLeft && !dmg.engineFlameout[i] && dmg.engine[i] > 0.02) {
        e.starting = true; e.startT += dt; e.ng = Math.min(0.6, e.startT / 14);
        if (e.startT > 9) { e.running = true; e.starting = false; }
      }
      e.ng = e.running ? ys(e.ng, e.lever === 'FLY' ? 1 : 0.68, 1.2) : e.starting ? e.ng : ys(e.ng, 0, 0.4);
    });
    const fly = this.engines.filter((e) => e.running && e.lever === 'FLY').length;
    const idle = this.engines.some((e) => e.running);
    const nrT = fly ? 1 : idle ? 0.65 : 0;
    let nr = this.omegaR / d.rotor.omega;
    nr = nr < nrT ? Math.min(nrT, nr + dt * 0.33) : Math.max(nrT, nr - dt * (fly || idle ? 0.33 : 0.06));
    this.omegaR = nr * d.rotor.omega;
    let rpmF = clamp((nr - 0.55) / 0.45, 0, 1) * (fly === 1 ? 0.8 : 1) * (0.5 + 0.5 * dmg.mainRotor) * (0.6 + 0.4 * dmg.transmission);
    if (destroyed) rpmF *= 0.2;
    // pilot input
    let cr = clamp(pilot.collectiveRate || 0, -1, 1);
    if (pilot.collectiveAbs !== null && pilot.collectiveAbs !== undefined) cr = clamp(pilot.collectiveAbs * 2 - 1, -1, 1);
    const sp = clamp(pilot.pitch || 0, -1, 1), sr = clamp(pilot.roll || 0, -1, 1), sy = clamp(pilot.yaw || 0, -1, 1);
    const hyd = 0.45 + 0.55 * dmg.hydraulics;
    const pitch0 = A.pitch, roll0 = A.roll;
    const stay = A.landed && cr <= 0.05;
    A.pitch = ys(A.pitch, stay ? 0 : sp * 0.52, 2.6 * hyd);
    A.roll = ys(A.roll, stay ? 0 : sr * 0.62, 3.2 * hyd);
    const gs = Math.hypot(this.vel.x, this.vel.z);
    let yawT = A.landed ? 0 : (sy * 1.15 + A.roll * clamp(gs / 25, 0, 1) * 1.1) * (0.35 + 0.65 * dmg.tailRotor);
    if (dmg.tailRotor < 0.25 && !A.landed) yawT += (0.25 - dmg.tailRotor) * 4 * rpmF; // tail rotor shot away: the fuselage spins
    A.yawRate = ys(A.yawRate, yawT, 4);
    A.heading += A.yawRate * dt;
    this.q.setFromEuler(-A.heading, -A.pitch, -A.roll);
    this.omega.set(-(A.pitch - pitch0) / dt, -A.yawRate, -(A.roll - roll0) / dt);
    // vertical: collective commands the climb rate
    const up = this.q.rotate(new V3(0, 1, 0));
    let vsT = cr > 0 ? cr * 12 : cr * 10;
    // soft touchdown: close to the ground the sink rate is limited automatically
    if (vsT < 0 && atm) {
      const aglNow = this.pos.y + d.gear.points[0].y - atm.groundHeight(this.pos.x, this.pos.z);
      vsT = Math.max(vsT, -(0.9 + Math.max(0, aglNow) * 0.55));
    }
    const f = clamp((G + (vsT - this.vel.y) * 2.2) / Math.max(up.y, 0.35), 0, 24) * rpmF;
    const a = up.clone().scale(f); a.y -= G;
    // drag: strong braking when the stick is centred
    const m = this.vel.len(), centred = 1 - Math.min(1, (Math.abs(sp) + Math.abs(sr)) * 3);
    const kd = 0.045 + m * 8e-4 + centred * 0.35 + (this.storeDrag || 0) * 0.004;
    a.x -= this.vel.x * kd; a.z -= this.vel.z * kd; a.y -= this.vel.y * 0.05;
    if (atm) { const w = atm.wind(this.pos, this._wind || (this._wind = new V3())); a.x += w.x * 0.03; a.z += w.z * 0.03; }
    const fin = Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);
    if (!fin) a.set(0, 0, 0);
    this.accel = a;
    this.vel.addScaled(a, dt);
    this.pos.addScaled(this.vel, dt);
    // ground
    const gearH = -d.gear.points[0].y;
    const ground = atm ? atm.groundHeight(this.pos.x, this.pos.z) : 0;
    let onGround = false;
    if (this.pos.y - gearH <= ground) {
      onGround = true;
      const sink = -this.vel.y;
      if (!A.landed && sink > 7) this.events.push({ type: 'hardLanding', sink: d.gear.safeSink + (sink - 7) * 1.2, gear: 'main' });
      if (!A.landed && gs > 18) this.events.push({ type: 'collision', speed: (gs - 12) * 1.1, part: 'nose' });
      this.pos.y = ground + gearH;
      if (this.vel.y < 0) this.vel.y = 0;
      const k = Math.exp(-6 * dt); this.vel.x *= k; this.vel.z *= k;
      A.landed = vsT <= 1 || nr < 0.9;
    } else A.landed = false;
    this.onGround = onGround;
    this.contact = d.gear.points.map(() => onGround);
    this.contactForce = onGround ? this.mass * G : 0;
    this.lastSink = onGround ? 0 : this.lastSink;
    // power, torque, fuel (for the displays)
    this.thrust = f * this.mass;
    this.torqueFrac = rpmF > 0 && !onGround ? Math.min(1, 0.18 + 0.5 * f / G) : rpmF > 0 ? 0.18 : 0;
    this.powerReq = this.torqueFrac * E.maxPower * E.count;
    let flow = 0;
    const running = this.engines.filter((e) => e.running).length || 1;
    for (const e of this.engines) {
      e.power = e.running ? this.powerReq / running : 0;
      e.torque = e.running ? this.torqueFrac : 0;
      e.tgt = ys(e.tgt, e.running ? 420 + 380 * this.torqueFrac : e.starting ? 520 : 15, 1.5);
      e.fuelFlow = e.running || e.starting ? (d.fuel.idleFlow + e.power * d.fuel.sfc) / 3600 : 0;
      flow += e.fuelFlow;
    }
    this.fuelFlow = flow;
    if (flow > 0) this.drawFuel(flow * dt);
    if (dmg.fuelLeak > 0) this.leakFuel(dmg.fuelLeak * dt);
    const specific = this.accel.clone(); specific.y += G;
    this.gload = this.q.invRotate(specific).y / G;
    this.vrs = 0;
    this.updateMass();
    this.computeOutputs(atm, dmg);
  }

  substep(dt, c, atm, dmg) {
    const d = this.def, R = d.rotor, C = d.controls;
    this.time += dt;
    this.brake = !!c.brake;

    // --- actuators (servo lag, hydraulics) ---
    const hyd = dmg.hydraulics;
    const bucs = hyd < 0.05; // backup control system
    const lag = bucs ? 0.3 : C.servoLag / Math.max(0.3, hyd);
    const authority = bucs ? 0.45 : 0.35 + 0.65 * hyd;
    const k = 1 - Math.exp(-dt / lag);
    for (const ax of ['pitch', 'roll', 'yaw']) this.act[ax] += (clamp(c[ax], -1, 1) - this.act[ax]) * k;
    this.act.collective += (clamp(c.collective, 0, 1) - this.act.collective) * k;

    // --- air data ---
    const rho = atm.density(this.pos.y);
    const sigma = rho / RHO0;
    const wind = atm.wind(this.pos, this._wind || (this._wind = new V3()));
    const vAir = V3.sub(this.vel, wind);
    const vb = this.q.invRotate(vAir); // body-frame air velocity
    const Vh = Math.hypot(vb.x, vb.z);
    const nr = this.omegaR / R.omega;
    const nr2 = nr * nr;

    // --- ground effect height (rotor hub above terrain) ---
    const hub = this.q.rotate(new V3(0, R.hubHeight, 0)).add(this.pos);
    const hubAgl = Math.max(0.1, hub.y - atm.groundHeight(hub.x, hub.z));
    const ge = 1 + R.groundEffectMax * clamp(1 - hubAgl / (2 * R.radius), 0, 1) ** 2 / (1 + Vh / 12);

    // --- ETL ---
    const etl = 1 + R.etlGain * smoothstep(R.etlRange[0], R.etlRange[1], Vh);

    // --- vortex ring state ---
    const descent = -vb.y;
    let vrsTarget = 0;
    if (descent > R.vrs.descent * 0.6 && Vh < R.vrs.maxAirspeed && this.act.collective > 0.25) {
      vrsTarget = smoothstep(R.vrs.descent * 0.6, R.vrs.descent * 1.4, descent) * (1 - Vh / R.vrs.maxAirspeed);
    }
    this.vrs = damp(this.vrs, vrsTarget, 1.5, dt);
    const vrsFactor = 1 - R.vrs.thrustLoss * this.vrs * (0.8 + 0.4 * this._noise(this.time * 3));

    // --- rotor stall at low Nr ---
    const stall = nr < R.nrLimits.stall ? smoothstep(R.nrLimits.stall, R.nrLimits.stall - 0.15, nr) : 0;

    // --- thrust ---
    // axial flow through the disc: climbing reduces blade angle of attack (thrust loss),
    // descending increases it (heave damping, and the up-flow that drives autorotation)
    const inflow = vb.y >= 0
      ? clamp(1 - R.inflowLoss * Math.min(vb.y, 15) / (1 + Vh / 15), 0.3, 1)
      : clamp(1 + R.descentGain * Math.min(-vb.y, 30), 1, 2.5);
    let T = this.act.collective * R.thrustMax * sigma * nr2 * etl * ge * inflow * vrsFactor * (1 - 0.7 * stall);
    T *= 0.25 + 0.75 * dmg.mainRotor;
    T = Math.max(0, T);
    this.thrust = T;

    // thrust direction: body up with small disc tilt from cyclic
    const tilt = R.discTiltPerCyclic * DEG;
    // (+pitch = stick forward -> thrust tilts toward -Z / nose)
    const nb = new V3(Math.sin(this.act.roll * tilt), 1, -Math.sin(this.act.pitch * tilt)).norm();

    // --- power required (kW) ---
    const A = Math.PI * R.radius * R.radius;
    const vih = Math.sqrt(T / (2 * rho * A) + 1e-6);
    const mu = Vh / vih;
    const x = Math.sqrt((Math.sqrt(mu ** 4 + 4) - mu * mu) / 2);
    const vi = vih * x;
    const Vtip = R.omega * R.radius;
    const Pind = R.induced_k * T * vi / ge / 1000;
    const Pprof = R.profilePower * sigma * (1 + 3 * (Vh / Vtip) ** 2) * nr2 * nr;
    const Pclimb = T * (vb.x * nb.x + vb.y * nb.y + vb.z * nb.z) / 1000;
    const Ptail = R.tailPowerFrac * Pind * (1 + Math.abs(this.act.yaw) * 0.6);
    const Preq = Pind + Pprof + Pclimb + Ptail + 35;
    this.powerReq = Preq;

    // --- engines & governor ---
    const E = d.engines;
    const tempC = atm.temperature(this.pos.y);
    const tempF = clamp(1 - 0.006 * (tempC - 15), 0.7, 1.15);
    const fuelAvail = this.totalFuel() > 0;
    let PengTotal = 0;
    const running = [];
    this.engines.forEach((e, i) => {
      // automated start sequence (routine procedure, simplified)
      if (e.starting) {
        e.startT += dt;
        e.ng = Math.min(0.65, e.startT / E.startTime * 0.65);
        if (e.startT >= E.startTime) { e.starting = false; e.running = true; }
      }
      if (dmg.engineFlameout[i] || !fuelAvail || dmg.engine[i] <= 0) { if (e.running) this.events.push({ type: 'flameout', engine: i }); e.running = false; e.starting = false; }
      if (!e.running && !e.starting) { e.ng = Math.max(0, e.ng - dt * 0.12); e.power = Math.max(0, e.power - dt * 900); }
      e.avail = e.running ? E.maxPower * Math.pow(sigma, 0.85) * tempF * dmg.engine[i] * (e.lever === 'FLY' ? 1 : 0.12) : 0;
      if (e.running) running.push(e);
    });
    // governor: hold target Nr
    const targetNr = running.some((e) => e.lever === 'FLY') ? 1.0 : running.length ? 0.68 : 0;
    const govDemand = Math.max(0, Preq + (targetNr - nr) * 9000);
    const share = running.length ? govDemand / running.length : 0;
    for (const e of this.engines) {
      const want = e.running ? Math.min(share, e.avail) : 0;
      e.power += (want - e.power) * (1 - Math.exp(-dt / E.spoolTime));
      if (e.running) e.ng = damp(e.ng, e.lever === 'FLY' ? 0.82 + 0.2 * (e.power / E.maxPower) : 0.65, 2, dt);
      PengTotal += e.power;
    }
    // transmission damage limits deliverable power
    PengTotal *= 0.4 + 0.6 * dmg.transmission;

    // --- rotor RPM dynamics (energy) ---
    const Ir = R.inertia;
    const dE = (PengTotal - Preq) * 1000; // W
    this.omegaR = Math.max(0, this.omegaR + dE / (Ir * Math.max(this.omegaR, 3)) * dt);
    if (this.omegaR < 1 && PengTotal <= 0) this.omegaR = Math.max(0, this.omegaR - dt * 0.5);

    // --- forces (world) ---
    const F = new V3(0, -this.mass * G, 0);
    const thrustW = this.q.rotate(nb).scale(T);
    F.add(thrustW);
    // fuselage drag (body)
    const da = d.aero.dragArea;
    const fb = new V3(
      -0.5 * rho * da.side * Math.abs(vb.x) * vb.x,
      -0.5 * rho * da.vert * Math.abs(vb.y) * vb.y,
      -0.5 * rho * (da.fwd + this.storeDrag) * Math.abs(vb.z) * vb.z,
    );
    // rotor H-force (linear in airspeed, proportional to thrust)
    const tw = clamp(T / (this.mass * G), 0, 1.5);
    fb.x -= d.aero.rotorDrag.side * this.mass * vb.x * tw * nr;
    fb.z -= d.aero.rotorDrag.fwd * this.mass * vb.z * tw * nr;
    // tail rotor side force (pushes left when providing anti-torque)
    const torqueFrac = PengTotal / Math.max(0.2, nr) / E.torqueRef;
    this.torqueFrac = torqueFrac;
    fb.x -= 0.035 * this.mass * torqueFrac * dmg.tailRotor;
    F.add(this.q.rotate(fb));

    // --- moments (angular accel, body) ---
    const I = this.inertia;
    const ab = new V3();
    const ctl = authority * nr2;
    ab.x += -C.pitch.power * this.act.pitch * ctl;
    ab.z += -C.roll.power * this.act.roll * ctl;
    // rotor damping
    ab.x -= C.pitch.damping * this.omega.x * Math.max(0.2, nr);
    ab.z -= C.roll.damping * this.omega.z * Math.max(0.2, nr);
    ab.y -= (C.yaw.damping * (0.35 + 0.65 * dmg.tailRotor) + C.finDamping * Vh) * this.omega.y; // tail rotor provides most yaw damping
    ab.x -= 0.3 * this.omega.x; ab.z -= 0.3 * this.omega.z;
    // yaw: main rotor torque reaction (nose right) vs tail rotor
    const tr = dmg.tailRotor;
    ab.y -= C.torqueYaw * torqueFrac;
    ab.y += tr * nr2 * (C.torqueYaw * C.pedalNeutralTorque - C.yaw.power * this.act.yaw);
    // aerodynamic couplings
    const uF = -vb.z; // forward airspeed
    ab.x += clamp(C.speedStability * uF, -0.45, 0.45);
    ab.z += clamp(C.dihedral * vb.x, -1.2, 1.2);
    ab.y -= C.weathervane * vb.x * Math.min(Vh, 80) / 10 * (0.4 + 0.6 * dmg.airframe);
    // CG offset moments
    ab.x += C.cgMoment * this.cg.z * T / I.pitch;
    ab.z += -C.cgMoment * this.cg.x * T / I.roll;
    // retreating blade stall near Vne
    if (Vh > d.aero.vne * 0.93) { const s = (Vh - d.aero.vne * 0.93) / 8; ab.z += 0.6 * s; ab.x += 0.25 * s; this.events.push({ type: 'vne' }); }
    // VRS buffet & damaged rotor vibration
    const buffet = this.vrs * 0.6 + (1 - dmg.mainRotor) * 0.25;
    if (buffet > 0) { ab.x += this._noise(this.time * 9) * buffet; ab.z += this._noise(this.time * 11 + 4) * buffet; }

    // --- landing gear & hull contacts ---
    const tauW = new V3();
    this.contactForce = 0;
    this.groundContact(dt, atm, F, tauW, dmg);
    const tauB = this.q.invRotate(tauW);
    ab.x += tauB.x / I.pitch; ab.y += tauB.y / I.yaw; ab.z += tauB.z / I.roll;

    // --- integrate ---
    this.accel = F.clone().scale(1 / this.mass);
    const fin = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
    if (!fin(this.accel) || !fin(ab)) { this.accel.set(0, 0, 0); ab.set(0, 0, 0); this.vel.scale(0.5); this.omega.scale(0.5); } // safety: a violent impact must never poison the state with NaN
    this.vel.addScaled(this.accel, dt);
    this.pos.addScaled(this.vel, dt);
    this.omega.addScaled(ab, dt);
    this.q.integrate(this.omega, dt);

    // specific force along body up (g-load)
    const specific = this.accel.clone(); specific.y += G;
    this.gload = this.q.invRotate(specific).y / G;

    // --- fuel ---
    let flow = 0;
    for (const e of this.engines) {
      e.fuelFlow = e.running || e.starting ? (d.fuel.idleFlow + e.power * d.fuel.sfc) / 3600 : 0;
      flow += e.fuelFlow;
      e.tgt = damp(e.tgt, e.running ? 420 + 470 * (e.power / E.maxPower) + (tempC - 15) * 1.2 : e.starting ? 520 : tempC, 1.5, dt);
      e.torque = e.power / Math.max(0.2, nr) / (E.torqueRef / E.count);
    }
    this.fuelFlow = flow;
    if (flow > 0) this.drawFuel(flow * dt);
    if (dmg.fuelLeak > 0) this.leakFuel(dmg.fuelLeak * dt);

    // --- limit events ---
    if (torqueFrac > E.transmissionLimit) this.events.push({ type: 'overtorque', amount: torqueFrac - E.transmissionLimit, dt });
    if (nr > R.nrLimits.overspeed) this.events.push({ type: 'overspeed', amount: nr - R.nrLimits.overspeed, dt });
  }

  groundContact(dt, atm, F, tauW, dmg) {
    const d = this.def, Gd = d.gear;
    const up = this.q.rotate(new V3(0, 1, 0));
    const fwdW = this.q.rotate(new V3(0, 0, -1));
    let anyContact = false;
    Gd.points.forEach((gp, i) => {
      const r = this.q.rotate(new V3(gp.x, gp.y, gp.z));
      const p = V3.sub(this.pos, new V3()).add(r);
      const h = atm.groundHeight(p.x, p.z);
      const pen = h - p.y;
      if (pen <= 0) { this.contact[i] = false; return; }
      const n = this.groundNormal(atm, p.x, p.z);
      const vp = V3.cross(this.q.rotate(this.omega), r).add(this.vel);
      const vn = vp.dot(n);
      if (!this.contact[i]) {
        this.contact[i] = true;
        const sink = -vn;
        this.lastSink = Math.max(this.lastSink * 0.5, sink);
        if (sink > Gd.safeSink) this.events.push({ type: 'hardLanding', sink, gear: gp.id });
      }
      anyContact = true;
      const gearK = 0.4 + 0.6 * dmg.gear;
      const Fn = Math.max(0, Gd.spring * gearK * Math.min(pen, 0.6) - Gd.damper * vn);
      const f = n.clone().scale(Fn);
      // friction: rolling along heading, high lateral
      const vt = vp.clone().addScaled(n, -vn);
      const roll = fwdW.clone().addScaled(n, -fwdW.dot(n)).norm();
      const lat = V3.cross(n, roll).norm();
      const vr = vt.dot(roll), vl = vt.dot(lat);
      const mu = this.brake ? Gd.brakeFriction : Gd.rollFriction;
      const fr = -clamp(vr * 40000, -mu * Fn, mu * Fn);
      const fl = -clamp(vl * 40000, -Gd.sideFriction * Fn, Gd.sideFriction * Fn);
      f.addScaled(roll, fr).addScaled(lat, fl);
      F.add(f);
      tauW.add(V3.cross(r, f));
      this.contactForce += Fn;
    });
    // hull points: hard contact => collision damage
    for (const hp of d.hull) {
      const r = this.q.rotate(new V3(hp.x, hp.y, hp.z));
      const p = this.pos.clone().add(r);
      const h = atm.groundHeight(p.x, p.z);
      const pen = h - p.y;
      if (pen <= 0) continue;
      const n = this.groundNormal(atm, p.x, p.z);
      const vp = V3.cross(this.q.rotate(this.omega), r).add(this.vel);
      const vn = vp.dot(n);
      if (vn < -2) this.events.push({ type: 'collision', speed: -vn, part: hp.z > 3 ? 'tail' : 'nose' });
      const Fn = Math.max(0, 600000 * Math.min(pen, 0.5) - 80000 * vn);
      const f = n.clone().scale(Fn);
      const vt = vp.clone().addScaled(n, -vn);
      f.addScaled(vt, -Math.min(30000, 0.8 * Fn / Math.max(0.1, vt.len())));
      F.add(f); tauW.add(V3.cross(r, f));
    }
    // rotor tip strike
    if (this.omegaR > 3) {
      const R = d.rotor;
      for (let a = 0; a < 8; a++) {
        const ang = a / 8 * Math.PI * 2;
        const tip = this.q.rotate(new V3(Math.cos(ang) * R.radius, R.hubHeight - 0.2, Math.sin(ang) * R.radius)).add(this.pos);
        if (tip.y < atm.groundHeight(tip.x, tip.z)) { this.events.push({ type: 'rotorStrike' }); break; }
      }
    }
    this.onGround = anyContact;
    this.upW = up;
  }

  groundNormal(atm, x, z) {
    const e = 1.5;
    const hx = atm.groundHeight(x + e, z) - atm.groundHeight(x - e, z);
    const hz = atm.groundHeight(x, z + e) - atm.groundHeight(x, z - e);
    return new V3(-hx, 2 * e, -hz).norm();
  }

  // ---------------------------------------------------------------- outputs
  computeOutputs(atm, dmg) {
    const d = this.def;
    const att = attitudeOf(this.q);
    const o = this.out;
    o.heading = att.heading; o.pitch = att.pitch; o.bank = att.bank;
    o.fwd = att.fwd; o.right = att.right; o.up = att.up;
    o.pos = this.pos; o.vel = this.vel;
    o.groundSpeed = this.vel.lenH();
    o.vs = this.vel.y;
    o.altMSL = this.pos.y;
    o.nr = this.omegaR / d.rotor.omega;
    o.torque = this.torqueFrac || 0;
    o.mass = this.mass; o.cg = this.cg;
    o.fuel = this.totalFuel(); o.fuelFlow = this.fuelFlow || 0;
    o.onGround = !!this.onGround;
    o.weightOnWheels = this.contact.some(Boolean) && (this.contactForce || 0) > this.mass * G * 0.25;
    o.gload = this.gload;
    o.vrs = this.vrs;
    o.thrust = this.thrust || 0;
    o.powerReq = this.powerReq || 0;
    // body-frame ground velocity (for hover displays): fwd, right
    const vbg = this.q.invRotate(this.vel);
    o.velBodyFwd = -vbg.z; o.velBodyRight = vbg.x;
    // yaw rate (deg/s, + right)
    o.yawRate = -this.omega.y / DEG;
    if (atm) {
      const wind = atm.wind(this.pos);
      o.wind = wind;
      const vAir = V3.sub(this.vel, wind);
      const vb = this.q.invRotate(vAir);
      const sigma = atm.density(this.pos.y) / RHO0;
      o.tas = vAir.len();
      o.ias = Math.max(0, -vb.z) * Math.sqrt(sigma); // forward indicated airspeed
      o.slip = vb.x;
      o.densityAlt = atm.densityAltitude(this.pos.y);
      o.oat = atm.temperature(this.pos.y);
      // radar altitude: below CG to ground minus gear height
      o.ground = atm.groundHeight(this.pos.x, this.pos.z);
      o.agl = Math.max(0, this.pos.y + d.gear.points[0].y - o.ground);
    } else {
      o.wind = new V3(); o.tas = 0; o.ias = 0; o.slip = 0; o.densityAlt = 0; o.oat = 15; o.ground = 0; o.agl = 0;
    }
  }
}
