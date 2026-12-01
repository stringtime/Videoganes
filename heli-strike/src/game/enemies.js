// Ground units for Operation Mountain Strike: AAA (ZU-23), MANPADS teams,
// trucks / APC on the road, radar, compound structures, friendly JTAC.
import * as THREE from 'three';
import { clamp } from '../core/math.js';

const MAT = {
  green: new THREE.MeshStandardMaterial({ color: 0x4d5238, roughness: 0.85 }),
  tan: new THREE.MeshStandardMaterial({ color: 0x8b7d5a, roughness: 0.9 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x23251f, roughness: 0.8 }),
  wreck: new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 1 }),
  mud: new THREE.MeshStandardMaterial({ color: 0x9a8a68, roughness: 1 }),
  blue: new THREE.MeshStandardMaterial({ color: 0x3b5c7a, roughness: 0.8 }),
};

function mesh(geo, mat, x, y, z, parent) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }

const TYPES = {
  zu23: { name: 'ZU-23 FLAK', hp: 120, radius: 3, threat: true, range: 2300, build(g) { mesh(new THREE.BoxGeometry(2.4, 0.8, 3.2), MAT.green, 0, 0.4, 0, g); const t = new THREE.Group(); t.position.y = 1; g.add(t); mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), MAT.dark, 0, 0.2, 0, t); mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), MAT.dark, -0.25, 0.4, -1.4, t).rotation.x = Math.PI / 2; mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), MAT.dark, 0.25, 0.4, -1.4, t).rotation.x = Math.PI / 2; return t; } },
  manpads: { name: 'MANPADS', hp: 40, radius: 2, threat: true, range: 4200, build(g) { mesh(new THREE.BoxGeometry(0.5, 1.7, 0.4), MAT.tan, 0, 0.85, 0, g); mesh(new THREE.BoxGeometry(0.5, 1.7, 0.4), MAT.tan, 1.2, 0.85, 0.4, g); mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6), MAT.green, 0, 1.6, 0, g).rotation.x = 1.2; return null; } },
  truck: { name: 'LKW', hp: 90, radius: 3.5, threat: false, build(g) { mesh(new THREE.BoxGeometry(2.3, 2.0, 2.2), MAT.green, 0, 1.4, -2.6, g); mesh(new THREE.BoxGeometry(2.4, 2.4, 4.6), MAT.tan, 0, 1.6, 1.0, g); for (const z of [-2.6, 0, 2.2]) for (const x of [-1.1, 1.1]) mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.4, 10), MAT.dark, x, 0.5, z, g).rotation.z = Math.PI / 2; return null; } },
  btr: { name: 'BTR SPW', hp: 220, radius: 4, threat: true, range: 1400, build(g) { mesh(new THREE.BoxGeometry(2.8, 1.8, 7.2), MAT.green, 0, 1.4, 0, g); const t = new THREE.Group(); t.position.set(0, 2.5, -1); g.add(t); mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.5, 10), MAT.green, 0, 0, 0, t); mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), MAT.dark, 0, 0.05, -1, t).rotation.x = Math.PI / 2; return t; } },
  technical: { name: 'PICKUP MG', hp: 60, radius: 3, threat: true, range: 1200, build(g) { mesh(new THREE.BoxGeometry(2, 1.3, 4.8), MAT.mud, 0, 1.0, 0, g); const t = new THREE.Group(); t.position.set(0, 2.0, 1.2); g.add(t); mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), MAT.dark, 0, 0, -0.7, t).rotation.x = Math.PI / 2; return t; } },
  radar: { name: 'RADAR', hp: 160, radius: 5, threat: false, build(g) { mesh(new THREE.BoxGeometry(3, 2.5, 5), MAT.green, 0, 1.25, 0, g); const t = new THREE.Group(); t.position.y = 3.5; g.add(t); mesh(new THREE.BoxGeometry(5, 2, 0.3), MAT.dark, 0, 1, 0, t); return t; } },
  bunker: { name: 'BUNKER', hp: 600, radius: 6, threat: false, build(g) { mesh(new THREE.BoxGeometry(9, 3.2, 7), MAT.mud, 0, 1.6, 0, g); mesh(new THREE.BoxGeometry(10, 0.5, 8), MAT.tan, 0, 3.3, 0, g); return null; } },
  house: { name: 'GEBÄUDE', hp: 400, radius: 6, threat: false, build(g) { mesh(new THREE.BoxGeometry(8, 4, 7), MAT.mud, 0, 2, 0, g); return null; } },
  jtac: { name: 'JTAC BRAVO', hp: 1e9, radius: 2, threat: false, friendly: true, build(g) { for (let i = 0; i < 4; i++) mesh(new THREE.BoxGeometry(0.5, 1.7, 0.4), MAT.blue, i * 1.1, 0.85, (i % 2) * 0.8, g); mesh(new THREE.BoxGeometry(2.4, 2, 5), MAT.tan, -4, 1, 0, g); return null; } },
};

let NEXT_ID = 1;

export class Unit {
  constructor(scene, terrain, type, x, z, opts = {}) {
    const T = TYPES[type];
    this.id = NEXT_ID++; this.type = type; this.name = opts.name || T.name;
    this.hp = T.hp; this.maxHp = T.hp; this.radius = T.radius; this.threat = T.threat; this.range = T.range || 0; this.friendly = !!T.friendly;
    this.alive = true; this.known = !!opts.known; this.group = opts.group || null;
    this.terrain = terrain;
    this.pos = new THREE.Vector3(x, terrain.height(x, z), z);
    this.vel = new THREE.Vector3();
    this.root = new THREE.Group(); this.root.position.copy(this.pos); this.root.rotation.y = opts.heading || 0;
    this.turret = T.build(this.root);
    scene.add(this.root);
    this.cool = 1 + Math.random() * 3;
    this.burst = 0;
    this.path = opts.path || null; this.pathT = opts.pathT || 0; this.speed = opts.speed || 0;
    this.aimPoint = new THREE.Vector3();
  }

  center(out = new THREE.Vector3()) { return out.copy(this.pos).setY(this.pos.y + this.radius * 0.5); }

  damage(n, game) {
    if (!this.alive || this.friendly) return;
    this.hp -= n;
    if (this.hp <= 0) {
      this.alive = false;
      this.root.traverse((o) => { if (o.isMesh) o.material = MAT.wreck; });
      if (this.turret) this.turret.rotation.x = 0.4;
      game.effects.explosion(this.center(), this.radius > 4 ? 1.6 : 1.1);
      game.effects.addBurning(this.pos, 30);
      game.audio.burst('explosion', 1, game.distToPlayer(this.pos));
      game.onUnitKilled(this);
    }
  }

  update(dt, game) {
    if (!this.alive) return;
    if (this.path && this.speed > 0 && !this.stopped) {
      this.pathT += (this.speed * dt) / this.pathLen();
      if (this.pathT >= 1) { this.pathT = 1; this.arrived = true; }
      const p = this.terrain.roadPoint(this.path, this.pathT);
      this.vel.set(p.x - this.pos.x, 0, p.z - this.pos.z).divideScalar(Math.max(dt, 1e-3));
      this.pos.set(p.x, this.terrain.height(p.x, p.z), p.z);
      this.root.position.copy(this.pos); this.root.rotation.y = p.dir + Math.PI;
    }
    if (!this.threat) return;
    const pl = game.playerPos;
    const d = this.pos.distanceTo(pl);
    if (d > this.range || game.player.dead) { this.engaged = false; return; }
    const eye = this.center(this.aimPoint);
    const los = this.terrain.lineOfSight(eye, pl, 1.5);
    this.engaged = los;
    if (!los) return;
    this.known = true;
    // aim turret
    if (this.turret) { const dx = pl.x - this.pos.x, dz = pl.z - this.pos.z; this.turret.rotation.y = Math.atan2(-dx, -dz) - this.root.rotation.y; }
    this.cool -= dt;
    if (this.type === 'manpads') {
      if (this.cool <= 0 && d > 600) { this.cool = 14 + Math.random() * 6; game.weapons.enemyMissile(this, eye.clone()); }
      return;
    }
    if (this.cool <= 0) { this.burst = this.type === 'zu23' ? 1.4 : 1.0; this.cool = 3 + Math.random() * 3; }
    if (this.burst > 0) {
      this.burst -= dt;
      this.fireAcc = (this.fireAcc || 0) + dt * (this.type === 'zu23' ? 16 : 9);
      while (this.fireAcc >= 1) { this.fireAcc -= 1; game.weapons.enemyBullet(this, eye.clone(), d); }
    }
  }

  pathLen() {
    if (this._len) return this._len;
    let L = 0; for (let i = 0; i < this.path.length - 1; i++) L += Math.hypot(this.path[i + 1][0] - this.path[i][0], this.path[i + 1][1] - this.path[i][1]);
    return (this._len = L);
  }
}

export function makeUnit(scene, terrain, type, x, z, opts) { return new Unit(scene, terrain, type, x, z, opts); }
export { TYPES, clamp };
