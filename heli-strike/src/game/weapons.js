// Weapons: M230 30 mm chain gun (slaved to the helmet sight or fixed to the
// TADS boresight), Hydra 70 rockets, AGM-114 Hellfire (laser, lock before
// launch), countermeasure flares; enemy AAA rounds and IR missiles.
import * as THREE from 'three';
import { clamp, DEG } from '../core/math.js';

const BURSTS = [10, 20, 50, Infinity];

export class Weapons {
  constructor(game) {
    this.g = game;
    this.selected = 'gun';
    this.sight = 'HMD';
    this.burstIdx = 1; this.salvo = 1;
    this.lock = null;
    this.projectiles = []; this.missiles = []; this.flares = [];
    this.cool = 0; this.burstLeft = 0; this.triggerWas = false;
    this.missileWarning = false;
    this.laserCode = 1688;
    this.group = new THREE.Group(); game.scene.add(this.group);
    this.rocketGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.4, 6).rotateX(Math.PI / 2);
    this.msGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.6, 8).rotateX(Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: 0x777777 });
    this.flareMat = new THREE.SpriteMaterial({ color: 0xfff2b0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
  }

  reset() {
    for (const m of [...this.missiles, ...this.projectiles, ...this.flares]) if (m.mesh) this.group.remove(m.mesh);
    this.projectiles = []; this.missiles = []; this.flares = []; this.lock = null; this.selected = 'gun';
  }

  select(w) { if (['gun', 'rkt', 'msl'].includes(w)) { this.selected = w; this.g.audio.burst('click'); } }
  next() { this.select({ gun: 'rkt', rkt: 'msl', msl: 'gun' }[this.selected]); }
  cycleBurst() { this.burstIdx = (this.burstIdx + 1) % BURSTS.length; }
  cycleSalvo() { this.salvo = { 1: 2, 2: 4, 4: 1 }[this.salvo]; }
  toggleSight() { this.sight = this.sight === 'HMD' ? 'TADS' : 'HMD'; }

  count(type) { return this.g.sim.phys.stations.reduce((a, s) => a + (s.type === type && !s.jettisoned ? s.count : 0), 0); }

  take(type) {
    const st = this.g.sim.phys.stations.filter((s) => s.type === type && !s.jettisoned && s.count > 0);
    if (!st.length) return null;
    // alternate sides for balance: take from the fullest station
    st.sort((a, b) => b.count - a.count);
    st[0].count--; this.g.sim.phys.updateMass();
    return st[0];
  }

  // sight line in world space (origin = eye, dir = HMD or TADS boresight)
  sightLine() {
    const g = this.g;
    const dirB = this.sight === 'HMD' && g.camera3.mode === 'cockpit' ? g.camera3.headDirBody(this._w) : this._w.set(0, -0.035, -1).normalize();
    const q = g.heli.quaternion;
    const dir = dirB.clone().applyQuaternion(q);
    const eye = g.sim.toWorld(g.coop?.eyeLocal || g.sim.def.cockpit.eye);
    return { origin: new THREE.Vector3(eye.x, eye.y, eye.z), dir, dirBody: dirB.clone() };
  }

  aimPoint() {
    const { origin, dir } = this.sightLine();
    const d = this.g.terrain.raycast(origin, dir, 6000);
    return origin.clone().addScaledVector(dir, d ?? 3000);
  }

  // find target near the sight line
  pick(maxAngle = 4 * DEG, maxRange = 8000) {
    const { origin, dir } = this.sightLine();
    let best = null, bestA = maxAngle;
    for (const u of this.g.units) {
      if (!u.alive || u.friendly) continue;
      const c = u.center(this._v).sub(origin); const dist = c.length();
      if (dist > maxRange) continue;
      const a = Math.acos(clamp(c.dot(dir) / dist, -1, 1)) - Math.atan(u.radius / dist);
      if (a < bestA && this.g.terrain.lineOfSight(origin, u.center(new THREE.Vector3()), 1)) { best = u; bestA = a; }
    }
    return best;
  }

  // touch aim help: enemies in a wide cone around the view, best (smallest angle) first
  candidates(maxAngle = 40 * DEG, maxRange = 4000) {
    const { origin, dir } = this.sightLine();
    const out = [];
    for (const u of this.g.units) {
      if (!u.alive || u.friendly) continue;
      const c = u.center(new THREE.Vector3()), to = c.clone().sub(origin), dist = to.length();
      if (dist > maxRange || dist < 30) continue;
      const a = to.angleTo(dir);
      if (a > maxAngle || !this.g.terrain.lineOfSight(origin, c, 1)) continue;
      out.push({ u, score: a + dist / 8000 });
    }
    return out.sort((x, y) => x.score - y.score).map((x) => x.u);
  }

  autoLock(quiet = false) {
    const t = this.candidates()[0] || null;
    if (t) { this.lock = t; t.known = true; if (!quiet) this.g.audio.beep(1500, 0.1); }
    return t;
  }

  toggleLock() {
    if (this.autoAim) {
      // tap ZIEL: next target; nothing else in view: release
      const list = this.candidates(60 * DEG, 6000);
      const i = this.lock ? list.indexOf(this.lock) : -1;
      const next = list.length ? list[(i + 1) % list.length] : null;
      if (next && next !== this.lock) { this.lock = next; next.known = true; this.g.audio.beep(1500, 0.1); }
      else if (this.lock) { this.lock = null; this.g.audio.beep(600, 0.08); }
      else this.g.audio.beep(400, 0.12);
      return;
    }
    if (this.lock) { this.lock = null; this.g.audio.beep(600, 0.08); return; }
    const t = this.pick(this.g.input.helpers.aimAssist ? 5 * DEG : 2 * DEG);
    if (t) { this.lock = t; t.known = true; this.g.audio.beep(1500, 0.1); } else this.g.audio.beep(400, 0.12);
  }

  displayState() {
    const L = this.lock;
    let lock = null;
    if (L) {
      const r = L.pos.distanceTo(this.g.playerPos);
      const los = this.g.terrain.lineOfSight(this.g.playerPos, L.center(new THREE.Vector3()), 1);
      lock = { name: L.name, range: r, lased: los && L.alive, inEnvelope: r < 8000 && r > 500, alive: L.alive };
    }
    return {
      selected: this.selected, selectedLabel: { gun: '30MM KANONE', rkt: 'HYDRA 70', msl: 'HELLFIRE' }[this.selected],
      sight: this.sight, burstLabel: BURSTS[this.burstIdx] === Infinity ? '∞' : BURSTS[this.burstIdx], salvo: this.salvo,
      rockets: this.count('rockets'), missiles: this.count('missiles'), lock, laserCode: this.laserCode, missileWarning: this.missileWarning,
    };
  }

  // ------------------------------------------------------------- firing
  update(dt, st, firing) {
    const g = this.g, sim = g.sim;
    this.cool -= dt;
    if (this.lock && !this.lock.alive) { this.lock = null; if (this.autoAim) this.autoLock(true); } // touch: next target
    if (this.autoAim && firing && !this.lock && !this.triggerWas) this.autoLock();
    const armed = sim.sys.masterArm && !g.player.dead;
    const trigger = firing && armed;
    if (firing && !armed && !this.triggerWas) { g.hudMessage('MASTER ARM: SAFE', 1.5); g.audio.beep(300, 0.1); }
    if (trigger && !this.triggerWas) this.burstLeft = BURSTS[this.burstIdx];
    if (!trigger) this.burstLeft = 0;
    if (this.selected === 'gun' && trigger && this.burstLeft > 0 && this.cool <= 0) this.fireGun();
    if (this.selected === 'rkt' && trigger && !this.triggerWas) this.fireRockets();
    if (this.selected === 'msl' && trigger && !this.triggerWas) this.fireMissile();
    this.triggerWas = trigger;
    this.updateProjectiles(dt);
    this.updateMissiles(dt);
    this.updateFlares(dt);
  }

  fireGun() {
    const g = this.g, sim = g.sim, W = sim.def.weapons.gun;
    if (sim.phys.gunRounds <= 0) return;
    let { dirBody } = this.sightLine();
    const muzzle0 = sim.toWorld(W.offset);
    let autoAim = null;
    if (this.autoAim && this.lock) {
      // touch aim help: the gun lays onto the locked target by itself (with lead)
      const c = this.lock.center(new THREE.Vector3());
      const mzv = new THREE.Vector3(muzzle0.x, muzzle0.y, muzzle0.z);
      autoAim = c.addScaledVector(this.lock.vel, c.distanceTo(mzv) / W.muzzle);
      dirBody = autoAim.clone().sub(mzv).normalize().applyQuaternion(g.heli.quaternion.clone().invert());
    }
    // gun limits in body frame
    const az = Math.atan2(dirBody.x, -dirBody.z) / DEG, el = Math.asin(clamp(dirBody.y, -1, 1)) / DEG;
    if (Math.abs(az) > W.azLimit || el > W.elUp || el < W.elDown) {
      this.gunLimit = true;
      if (autoAim && !(this.limitMsgAt > performance.now() - 2500)) {
        this.limitMsgAt = performance.now();
        g.hudMessage(el > W.elUp ? 'ZIEL ZU HOCH FÜR DIE KANONE – STEIGEN' : el < W.elDown ? 'ZIEL ZU STEIL UNTER DIR – ABSTAND GEWINNEN' : 'ZIEL ZU WEIT SEITLICH – IN ZIELRICHTUNG DREHEN', 2.2);
      }
      return;
    }
    this.gunLimit = false;
    this.cool = 1 / W.rate; this.burstLeft--;
    sim.phys.gunRounds--;
    const muzzle = sim.toWorld(W.offset);
    const mz = new THREE.Vector3(muzzle.x, muzzle.y, muzzle.z);
    let aim = autoAim || this.aimPoint();
    if (!autoAim && this.lock && g.input.helpers.aimAssist) {
      const c = this.lock.center(new THREE.Vector3());
      const { origin, dir } = this.sightLine();
      const toC = c.clone().sub(origin).normalize();
      if (toC.angleTo(dir) < 3 * DEG) aim = c.addScaledVector(this.lock.vel, c.distanceTo(mz) / W.muzzle);
    }
    const dist = aim.distanceTo(mz);
    const dir = aim.sub(mz).normalize();
    dir.y += 0.5 * 9.81 * (dist / W.muzzle) / W.muzzle; // ballistic drop compensation
    dir.x += (Math.random() - 0.5) * W.spread; dir.y += (Math.random() - 0.5) * W.spread; dir.z += (Math.random() - 0.5) * W.spread;
    dir.normalize();
    const vel = dir.multiplyScalar(W.muzzle).add(g.heliVel);
    this.projectiles.push({ pos: mz.clone(), vel, owner: 'player', dmg: W.dmg, splash: W.splash, life: 4, tracer: sim.phys.gunRounds % 4 === 0 });
    g.coop?.recordShot(0, mz, vel); g.coop?.use(0);
    g.effects.muzzle(mz);
    g.audio.burst('gun', 0.9);
    g.camera3.shake = Math.max(g.camera3.shake, 0.5);
    g.input.rumble(0.25, 40);
    g.stats.shots++;
  }

  fireRockets() {
    const g = this.g, sim = g.sim, W = sim.def.weapons.rockets;
    for (let k = 0; k < this.salvo; k++) {
      const st = this.take('rockets');
      if (!st) { g.hudMessage('KEINE RAKETEN', 1.5); return; }
      const p = sim.toWorld({ x: st.x, y: st.y - 0.25, z: st.z - 1 });
      const pos = new THREE.Vector3(p.x, p.y, p.z);
      const aim = this.lock ? this.lock.center(new THREE.Vector3()) : this.aimPoint();
      const dist = aim.distanceTo(pos);
      const dir = aim.sub(pos).normalize();
      dir.y += 0.5 * 9.81 * (dist / W.speed) / W.speed;
      dir.x += (Math.random() - 0.5) * W.spread * 2; dir.z += (Math.random() - 0.5) * W.spread * 2; dir.normalize();
      const mesh = new THREE.Mesh(this.rocketGeo, this.mat); mesh.position.copy(pos); this.group.add(mesh);
      const rv = dir.multiplyScalar(W.speed).add(g.heliVel);
      this.projectiles.push({ pos, vel: rv, owner: 'player', dmg: W.dmg, splash: W.splash, life: 8, mesh, rocket: true, delay: k * 0.12 });
      g.coop?.recordShot(1, pos, rv); g.coop?.use(1);
      g.audio.burst('rocket', 0.9);
    }
    g.camera3.shake = Math.max(g.camera3.shake, 1);
  }

  fireMissile() {
    const g = this.g, sim = g.sim, W = sim.def.weapons.missiles;
    if (!this.lock) { g.hudMessage('KEIN ZIEL ERFASST', 1.5); g.audio.beep(400, 0.12); return; }
    const r = this.lock.pos.distanceTo(g.playerPos);
    if (r < W.minRange || r > W.range) { g.hudMessage(r < W.minRange ? 'ZU NAH' : 'AUSSER REICHWEITE', 1.5); return; }
    const st = this.take('missiles');
    if (!st) { g.hudMessage('KEINE HELLFIRE', 1.5); return; }
    const p = sim.toWorld({ x: st.x, y: st.y - 0.25, z: st.z - 1 });
    const pos = new THREE.Vector3(p.x, p.y, p.z);
    const fwd = new THREE.Vector3(0, 0.08, -1).applyQuaternion(g.heli.quaternion).normalize();
    const mesh = new THREE.Mesh(this.msGeo, this.mat); mesh.position.copy(pos); this.group.add(mesh);
    const mv = fwd.multiplyScalar(60).add(g.heliVel);
    this.missiles.push({ pos, vel: mv, target: this.lock, owner: 'player', life: 30, mesh, speed: W.speed, turn: W.turn, dmg: W.dmg, splash: W.splash, lastAim: this.lock.center(new THREE.Vector3()) });
    g.coop?.recordShot(2, pos, mv, this.lock); g.coop?.use(2);
    g.audio.burst('missile', 1);
    g.stats.missiles++;
  }

  dropFlares() {
    const g = this.g, sim = g.sim;
    if (sim.phys.flares <= 0) return false;
    if (g.coop?.isGunner) { g.coop.use(3); g.audio.burst('flare', 0.5); return true; } // the pilot releases them
    sim.phys.flares = Math.max(0, sim.phys.flares - 2);
    const p = sim.toWorld({ x: 0, y: -0.5, z: 2 });
    this.spawnFlaresAt(new THREE.Vector3(p.x, p.y, p.z), g.heli.quaternion, g.heliVel);
    if (g.coop?.active) { g.coop.flareCount++; g.coop.recordShot(4, new THREE.Vector3(p.x, p.y, p.z), g.heliVel); }
    g.audio.burst('flare', 0.8);
    return true;
  }

  spawnFlaresAt(pos, quat, vel) {
    for (const s of [-1, 1]) {
      const v = new THREE.Vector3(s * 18, -6, 8).applyQuaternion(quat).add(vel);
      const sp = new THREE.Sprite(this.flareMat); sp.scale.setScalar(3); sp.position.copy(pos).add(new THREE.Vector3(s * 0.8, 0, 0).applyQuaternion(quat)); this.group.add(sp);
      this.flares.push({ pos: sp.position, vel: v, life: 4, mesh: sp });
    }
  }

  // ------------------------------------------------------------- co-op: other players' shots as effects only
  spawnFx(kind, pos, vel, target, red = false) {
    const g = this.g, dist = pos.distanceTo(g.playerPos);
    if (kind === 0) {
      this.projectiles.push({ pos, vel, owner: 'fx', fx: true, dmg: 0, splash: 0, life: 4, tracer: Math.random() < 0.3 });
      if (dist < 1500) { g.effects.muzzle(pos); g.audio.burst('gun', 0.6, dist); }
    } else if (kind === 1) {
      const mesh = new THREE.Mesh(this.rocketGeo, this.mat); mesh.position.copy(pos); this.group.add(mesh);
      this.projectiles.push({ pos, vel, owner: 'fx', fx: true, dmg: 0, splash: 12, life: 8, mesh, rocket: true });
      g.audio.burst('rocket', 0.6, dist);
    } else if (kind === 2) {
      const mesh = new THREE.Mesh(this.msGeo, this.mat); mesh.position.copy(pos); this.group.add(mesh);
      this.missiles.push({ pos, vel, target, owner: 'fx', fx: true, life: 30, mesh, speed: 420, turn: 2.4, dmg: 0, splash: 9, lastAim: target ? target.center(new THREE.Vector3()) : pos.clone().addScaledVector(vel, 20) });
      g.audio.burst('missile', 0.7, dist);
    } else if (kind === 3) {
      this.projectiles.push({ pos, vel, owner: 'fxe', fx: true, dmg: 0, splash: 0, life: 4, tracer: true, red });
      if (dist < 2500) g.audio.burst('gun', 0.3, dist);
    } else if (kind === 4) {
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), vel.lengthSq() > 1 ? vel.clone().setY(0).normalize() : new THREE.Vector3(0, 0, -1));
      this.spawnFlaresAt(pos, q, vel);
    }
  }

  // co-op clients: enemy IR missiles as the host simulates them
  syncEnemyMissiles(list, myHeli) {
    this.net = this.net || new Map();
    const alive = new Set();
    let warn = false;
    for (const e of list) {
      if (!Array.isArray(e)) continue;
      alive.add(e[0]);
      let m = this.net.get(e[0]);
      if (!m) { const mesh = new THREE.Mesh(this.msGeo, this.mat); this.group.add(mesh); m = { mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3() }; this.net.set(e[0], m); }
      m.pos.set(e[1], e[2], e[3]); m.vel.set(e[4], e[5], e[6]);
      if (e[7] === myHeli) warn = true;
    }
    for (const [id, m] of this.net) if (!alive.has(id)) { this.g.effects.explosion(m.pos, 0.7); this.group.remove(m.mesh); this.net.delete(id); }
    this.netWarning = warn;
  }

  // ------------------------------------------------------------- enemy fire
  enemyBullet(unit, from, dist, tgt = null) {
    const g = this.g;
    const T = tgt || { pos: g.playerPos, vel: g.heliVel, local: true };
    const tFlight = dist / 900;
    const aim = T.pos.clone().addScaledVector(T.vel, tFlight);
    const err = (unit.type === 'zu23' ? 0.012 : 0.02) * (1 + T.vel.length() / 40);
    const dir = aim.sub(from).normalize();
    dir.x += (Math.random() - 0.5) * err * 2; dir.y += (Math.random() - 0.5) * err * 2 + 0.5 * 9.81 * tFlight / 900; dir.z += (Math.random() - 0.5) * err * 2;
    dir.normalize();
    const p = { pos: from, vel: dir.multiplyScalar(900), owner: 'enemy', dmg: unit.type === 'zu23' ? 14 : unit.type === 'tank' ? 34 : unit.type === 'hind' ? 9 : 7, splash: 0, life: 4, tracer: Math.random() < 0.35, red: true, tgtHeli: T.local ? null : T.id };
    this.projectiles.push(p);
    if (p.tracer && g.coop?.isHost) g.coop.enemyShot(from, p.vel, T.id, true);
    g.audio.burst('gun', 0.35, from.distanceTo(g.playerPos));
  }

  enemyMissile(unit, from, tgt = null) {
    const g = this.g;
    const T = tgt || { pos: g.playerPos, vel: g.heliVel, local: true };
    const dir = T.pos.clone().sub(from).normalize();
    const mesh = new THREE.Mesh(this.msGeo, this.mat); mesh.position.copy(from); this.group.add(mesh);
    this.nid = (this.nid || 0) + 1;
    this.missiles.push({ pos: from.clone(), vel: dir.multiplyScalar(80), target: 'player', owner: 'enemy', life: 14, mesh, speed: 520, turn: 3.2, dmg: 260, splash: 12, seduced: null, nid: this.nid, tgtHeli: T.local ? null : T.id, tgtId: T.id });
    g.radioMessage('AWACS', 'MAGIC: RAKETENSTART! TÄUSCHKÖRPER!', 3);
    g.audio.burst('missile', 0.8, from.distanceTo(g.playerPos));
  }

  // ------------------------------------------------------------- simulation
  updateProjectiles(dt) {
    const g = this.g;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life -= dt;
      const prev = p.pos.clone();
      p.vel.y -= 9.81 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.mesh) { p.mesh.position.copy(p.pos); p.mesh.lookAt(p.pos.clone().add(p.vel)); if (p.rocket) g.effects.trail(p.pos); }
      if (p.tracer) g.effects.tracer(prev, p.pos.clone().addScaledVector(p.vel, -0.02), p.red);
      let hit = false;
      if (p.owner === 'player' || p.owner === 'fx') {
        for (const u of g.units) {
          if (!u.alive || u.friendly) continue;
          if (segDist(prev, p.pos, u.center(this._v)) < u.radius) { this.explode(p, p.pos, u); hit = true; break; }
        }
      } else if (p.owner === 'fxe') {
        // effect only
      } else if (p.tgtHeli) {
        const r = g.coop?.remote[p.tgtHeli];
        if (r && !r.dead && segDist(prev, p.pos, r.sample.pos) < 3.2) {
          const local = p.pos.clone().sub(r.sample.pos).applyQuaternion(r.sample.q.clone().invert());
          g.coop.enemyHitRemote(p.tgtHeli, local, p.dmg, 'Beschuss');
          hit = true;
        }
      } else if (!g.player.dead && !g.coop?.isGunner) {
        const hp = g.playerPos;
        if (segDist(prev, p.pos, hp) < 3.2) {
          const local = g.sim.toLocal(p.pos);
          g.playerHit(local, p.dmg, 'Beschuss');
          hit = true;
        }
      }
      if (!hit && p.pos.y < g.terrain.height(p.pos.x, p.pos.z)) { this.explode(p, p.pos, null); hit = true; }
      if (hit || p.life <= 0) { if (p.mesh) this.group.remove(p.mesh); this.projectiles.splice(i, 1); }
    }
  }

  explode(p, pos, direct) {
    const g = this.g;
    if (direct && !p.fx) direct.damage(p.dmg, g);
    if (p.splash > 0 && !p.fx) {
      for (const u of g.units) {
        if (!u.alive || u === direct || u.friendly) continue;
        const d = u.center(this._v).distanceTo(pos);
        if (d < p.splash) u.damage(p.dmg * (1 - d / p.splash) * 0.8, g);
      }
      if (p.owner === 'player' && pos.distanceTo(g.playerPos) < p.splash) g.playerHit(g.sim.toLocal(pos), p.dmg * 0.3, 'eigene Splitter');
    }
    if (p.splash > 6) { g.effects.explosion(pos, p.splash / 10); g.audio.burst('explosion', 0.9, pos.distanceTo(g.playerPos)); }
    else g.effects.impact(pos, !direct);
  }

  updateMissiles(dt) {
    const g = this.g;
    let warning = false, localWarning = false;
    if (this.net) for (const m of this.net.values()) { m.pos.addScaledVector(m.vel, dt); m.mesh.position.copy(m.pos); m.mesh.lookAt(m.pos.clone().add(m.vel)); g.effects.trail(m.pos, 0xcccccc); }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      let target = null;
      if (m.owner === 'fx') {
        if (m.target && m.target.alive) m.lastAim = m.target.center(new THREE.Vector3());
        target = m.lastAim;
        const d = target.distanceTo(m.pos);
        if (d > 700) target = target.clone().setY(target.y + Math.min(300, d * 0.12));
      } else if (m.owner === 'player') {
        // laser guidance: needs line of sight from the aircraft to the target (designation)
        if (m.target && m.target.alive && g.terrain.lineOfSight(g.playerPos, m.target.center(this._v), 1) && !g.player.dead) m.lastAim = m.target.center(new THREE.Vector3());
        target = m.lastAim;
        // top-attack: loft while far
        const d = target.distanceTo(m.pos);
        if (d > 700) target = target.clone().setY(target.y + Math.min(300, d * 0.12));
      } else {
        warning = true;
        // IR seeker: flares can seduce
        if (!m.seduced) for (const f of this.flares) if (f.pos.distanceTo(m.pos) < 900 && Math.random() < dt * 2.2) { m.seduced = f; break; }
        const rh = m.tgtHeli ? g.coop?.remote[m.tgtHeli] : null;
        if (!m.tgtHeli) localWarning = true;
        target = m.seduced ? m.seduced.pos : rh ? rh.sample.pos.clone().addScaledVector(rh.sample.vel, 0.3) : g.playerPos.clone().addScaledVector(g.heliVel, 0.3);
      }
      const want = target.clone().sub(m.pos).normalize().multiplyScalar(m.speed);
      m.vel.lerp(want, clamp(m.turn * dt, 0, 1));
      const sp = m.vel.length(); if (sp < m.speed) m.vel.multiplyScalar(Math.min(m.speed / sp, 1 + dt * 2));
      const prev = m.pos.clone();
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos); m.mesh.lookAt(m.pos.clone().add(m.vel));
      g.effects.trail(m.pos, m.owner === 'player' ? 0xeeeeee : 0xcccccc);
      let boom = false;
      if (m.owner === 'player' || m.owner === 'fx') {
        if (m.target && m.target.alive && segDist(prev, m.pos, m.target.center(this._v)) < m.target.radius + 2) { this.explode({ ...m }, m.pos, m.target); boom = true; }
        else if (m.fx && m.lastAim && m.pos.distanceTo(m.lastAim) < 4) { this.explode({ ...m }, m.pos, null); boom = true; }
      } else if (m.tgtHeli) {
        const rh = g.coop?.remote[m.tgtHeli];
        if (!m.seduced && rh && !rh.dead && segDist(prev, m.pos, rh.sample.pos) < 6) {
          g.coop.enemyHitRemote(m.tgtHeli, m.pos.clone().sub(rh.sample.pos).applyQuaternion(rh.sample.q.clone().invert()), m.dmg, 'Rakete');
          g.effects.explosion(m.pos, 1); boom = true;
        } else if (m.seduced && m.pos.distanceTo(m.seduced.pos) < 8) { g.effects.explosion(m.pos, 0.6); boom = true; }
      } else if (!m.seduced && !g.player.dead && segDist(prev, m.pos, g.playerPos) < 6) {
        g.playerHit(g.sim.toLocal(m.pos), m.dmg, 'Rakete'); g.effects.explosion(m.pos, 1); boom = true;
      } else if (m.seduced && m.pos.distanceTo(m.seduced.pos) < 8) { g.effects.explosion(m.pos, 0.6); boom = true; }
      if (!boom && m.pos.y < g.terrain.height(m.pos.x, m.pos.z)) { this.explode({ ...m }, m.pos, null); boom = true; }
      if (boom || m.life <= 0) { this.group.remove(m.mesh); this.missiles.splice(i, 1); }
    }
    this.missileWarning = localWarning || !!this.netWarning;
  }

  updateFlares(dt) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i]; f.life -= dt;
      f.vel.y -= 9.81 * dt * 0.5; f.vel.multiplyScalar(Math.exp(-dt * 0.8));
      f.pos.addScaledVector(f.vel, dt);
      f.mesh.material.opacity = Math.min(1, f.life);
      this.g.effects.trail(f.pos.clone(), 0xbbbbbb);
      if (f.life <= 0) { this.group.remove(f.mesh); this.flares.splice(i, 1); }
    }
  }
}

export function segDist(a, b, p) {
  const ab = b.clone().sub(a), ap = p.clone().sub(a);
  const t = clamp(ap.dot(ab) / Math.max(1e-9, ab.lengthSq()), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}
