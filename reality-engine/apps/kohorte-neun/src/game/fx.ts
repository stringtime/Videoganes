import {
  Color3,
  Constants,
  CreateBox,
  CreateGround,
  CreatePlane,
  CreateSphere,
  Mesh,
  PointLight,
  StandardMaterial,
  Vector3,
  type Camera,
  type Scene,
  type Texture,
} from '@reality/web-runtime/babylon';
import type { Random } from '@reality/engine-core';
import { dotTexture, scorchTexture, smokeTexture } from './textures.js';

/**
 * Camera-facing particles as thin instances of one quad: a single draw call
 * per pool, updated on the CPU into preallocated typed arrays (no allocation
 * per particle). Colour alpha carries the fade.
 */
class ParticlePool {
  readonly mesh: Mesh;
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly rgb: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size0: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly gravity: Float32Array;
  private readonly grow: Float32Array;
  private next = 0;
  private live = 0;

  constructor(
    scene: Scene,
    name: string,
    private readonly capacity: number,
    texture: Texture,
    additive: boolean,
  ) {
    const mesh = CreatePlane(name, { size: 1 }, scene);
    const material = new StandardMaterial(`${name}-mat`, scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    material.diffuseTexture = texture;
    material.opacityTexture = texture;
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.fogEnabled = !additive;
    material.alphaMode = additive ? Constants.ALPHA_ADD : Constants.ALPHA_COMBINE;
    mesh.material = material;
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    this.mesh = mesh;
    const n = capacity;
    this.matrices = new Float32Array(n * 16);
    this.colors = new Float32Array(n * 4);
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.rgb = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.size0 = new Float32Array(n);
    this.alpha0 = new Float32Array(n);
    this.gravity = new Float32Array(n);
    this.grow = new Float32Array(n);
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
    mesh.thinInstanceCount = 0;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: Color3, alpha = 1, gravity = 9, grow = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    const j = i * 3;
    this.pos[j] = x;
    this.pos[j + 1] = y;
    this.pos[j + 2] = z;
    this.vel[j] = vx;
    this.vel[j + 1] = vy;
    this.vel[j + 2] = vz;
    this.rgb[j] = color.r;
    this.rgb[j + 1] = color.g;
    this.rgb[j + 2] = color.b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size0[i] = size;
    this.alpha0[i] = alpha;
    this.gravity[i] = gravity;
    this.grow[i] = grow;
  }

  clear(): void {
    this.life.fill(0);
  }

  update(dt: number, camera: Camera): void {
    const view = camera.getViewMatrix().m;
    // Camera right and up in world space (rows of the view matrix rotation).
    const rx = view[0]!, ry = view[4]!, rz = view[8]!;
    const ux = view[1]!, uy = view[5]!, uz = view[9]!;
    const fx = view[2]!, fy = view[6]!, fz = view[10]!;
    const drag = Math.max(0, 1 - dt * 1.5);
    let count = 0;
    const m = this.matrices;
    const c = this.colors;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i]! <= 0) continue;
      const life = (this.life[i] = this.life[i]! - dt);
      if (life <= 0) continue;
      const j = i * 3;
      const k = life / this.maxLife[i]!;
      this.vel[j + 1] = this.vel[j + 1]! - this.gravity[i]! * dt;
      this.vel[j] = this.vel[j]! * drag;
      this.vel[j + 2] = this.vel[j + 2]! * drag;
      let px = (this.pos[j] = this.pos[j]! + this.vel[j]! * dt);
      let py = (this.pos[j + 1] = this.pos[j + 1]! + this.vel[j + 1]! * dt);
      const pz = (this.pos[j + 2] = this.pos[j + 2]! + this.vel[j + 2]! * dt);
      if (py < 0.02) {
        py = this.pos[j + 1] = 0.02;
        this.vel[j + 1] = this.vel[j + 1]! * -0.3;
      }
      px = this.pos[j]!;
      const s = this.size0[i]! * (1 + (1 - k) * this.grow[i]!);
      const a = this.alpha0[i]! * Math.min(1, k * 2.5);
      const o = count * 16;
      m[o] = rx * s; m[o + 1] = ry * s; m[o + 2] = rz * s; m[o + 3] = 0;
      m[o + 4] = ux * s; m[o + 5] = uy * s; m[o + 6] = uz * s; m[o + 7] = 0;
      m[o + 8] = fx; m[o + 9] = fy; m[o + 10] = fz; m[o + 11] = 0;
      m[o + 12] = px; m[o + 13] = py; m[o + 14] = pz; m[o + 15] = 1;
      const q = count * 4;
      c[q] = this.rgb[j]!;
      c[q + 1] = this.rgb[j + 1]!;
      c[q + 2] = this.rgb[j + 2]!;
      c[q + 3] = a;
      count++;
    }
    if (count > 0 || this.live > 0) {
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('color');
    }
    this.mesh.thinInstanceCount = count;
    this.live = count;
  }

  get active(): number {
    return this.live;
  }
}

/** Glowing projectiles and tracers: stretched boxes oriented along their path. */
class StreakRenderer {
  readonly mesh: Mesh;
  private readonly matrices: Float32Array;
  private count = 0;

  constructor(scene: Scene, name: string, color: string, private readonly capacity: number) {
    const mesh = CreateBox(name, { size: 1 }, scene);
    const material = new StandardMaterial(`${name}-mat`, scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString(color);
    material.fogEnabled = false;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    this.mesh = mesh;
    this.matrices = new Float32Array(capacity * 16);
    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceCount = 0;
  }

  begin(): void {
    this.count = 0;
  }

  /** Box from (x,y,z) along unit direction (dx,dy,dz) with the given length and thickness. */
  add(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, thickness: number): void {
    if (this.count >= this.capacity) return;
    // Basis: forward = d, side = normalize(up × d), up' = d × side.
    let sx = dz;
    let sz = -dx;
    const sl = Math.hypot(sx, sz);
    if (sl < 1e-5) {
      sx = 1;
      sz = 0;
    } else {
      sx /= sl;
      sz /= sl;
    }
    const upx = dy * sz;
    const upy = dz * sx - dx * sz;
    const upz = -dy * sx;
    const o = this.count * 16;
    const m = this.matrices;
    m[o] = sx * thickness; m[o + 1] = 0; m[o + 2] = sz * thickness; m[o + 3] = 0;
    m[o + 4] = upx * thickness; m[o + 5] = upy * thickness; m[o + 6] = upz * thickness; m[o + 7] = 0;
    m[o + 8] = dx * length; m[o + 9] = dy * length; m[o + 10] = dz * length; m[o + 11] = 0;
    m[o + 12] = x + (dx * length) / 2; m[o + 13] = y + (dy * length) / 2; m[o + 14] = z + (dz * length) / 2; m[o + 15] = 1;
    this.count++;
  }

  end(): void {
    this.mesh.thinInstanceCount = this.count;
    this.mesh.thinInstanceBufferUpdated('matrix');
  }
}

interface Fireball {
  mesh: Mesh;
  material: StandardMaterial;
  t: number;
}

const color = (hex: string): Color3 => Color3.FromHexString(hex);

export class Effects {
  readonly sparks: ParticlePool;
  readonly smokePool: ParticlePool;
  readonly ambient: ParticlePool;
  readonly friendlyBolts: StreakRenderer;
  readonly enemyBolts: StreakRenderer;
  readonly muzzleLight: PointLight;
  readonly blastLight: PointLight;
  private readonly fireballs: Fireball[] = [];
  private readonly scorches: Mesh[] = [];
  private fireballIndex = 0;
  private scorchIndex = 0;
  private readonly tracers: Array<{ ax: number; ay: number; az: number; bx: number; by: number; bz: number; t: number }> = [];

  constructor(
    private readonly scene: Scene,
    private readonly rng: Random,
  ) {
    const dot = dotTexture(scene);
    this.sparks = new ParticlePool(scene, 'fx-sparks', 1800, dot, true);
    this.smokePool = new ParticlePool(scene, 'fx-smoke', 500, smokeTexture(scene, rng.fork('smoke')), false);
    this.ambient = new ParticlePool(scene, 'fx-spores', 420, dot, true);
    this.friendlyBolts = new StreakRenderer(scene, 'bolts-friendly', '#cfefff', 320);
    this.enemyBolts = new StreakRenderer(scene, 'bolts-enemy', '#ff9a5a', 320);

    this.muzzleLight = new PointLight('muzzle-light', Vector3.Zero(), scene);
    this.muzzleLight.diffuse = color('#bfe8ff');
    this.muzzleLight.range = 14;
    this.muzzleLight.intensity = 0;
    this.blastLight = new PointLight('blast-light', Vector3.Zero(), scene);
    this.blastLight.diffuse = color('#ffa040');
    this.blastLight.range = 22;
    this.blastLight.intensity = 0;

    for (let i = 0; i < 5; i++) {
      const mesh = CreateSphere(`fireball-${i}`, { diameter: 2, segments: 12 }, scene);
      const material = new StandardMaterial(`fireball-${i}`, scene);
      material.disableLighting = true;
      material.emissiveColor = color('#ffd27a');
      material.alphaMode = Constants.ALPHA_ADD;
      material.alpha = 0;
      material.disableDepthWrite = true;
      mesh.material = material;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.fireballs.push({ mesh, material, t: 9 });
    }
    const scorchMat = new StandardMaterial('scorch', scene);
    scorchMat.diffuseTexture = scorchTexture(scene, rng.fork('scorch'));
    scorchMat.diffuseTexture.hasAlpha = true;
    scorchMat.useAlphaFromDiffuseTexture = true;
    scorchMat.specularColor = Color3.Black();
    scorchMat.zOffset = -2;
    scorchMat.disableDepthWrite = true;
    for (let i = 0; i < 16; i++) {
      const mesh = CreateGround(`scorch-${i}`, { width: 1, height: 1 }, scene);
      mesh.material = scorchMat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.scorches.push(mesh);
    }
  }

  burst(x: number, y: number, z: number, hex: string, n: number, speed = 5, up = 0, size = 0.12): void {
    const c = color(hex);
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      const a = r.range(0, Math.PI * 2);
      const b = r.range(-1, 1);
      const s = r.range(0.3, 1) * speed;
      const q = Math.sqrt(1 - b * b);
      this.sparks.emit(x, y, z, Math.cos(a) * s * q, b * s + up, Math.sin(a) * s * q, r.range(0.25, 0.7), size * r.range(0.6, 1.4), c, 1, 9, 0);
    }
  }

  smoke(x: number, y: number, z: number, n: number, hex = '#3a3632', size = 1.4): void {
    const c = color(hex);
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      this.smokePool.emit(x + r.range(-0.4, 0.4), y + r.range(0, 0.5), z + r.range(-0.4, 0.4), r.range(-0.8, 0.8), r.range(0.6, 2), r.range(-0.8, 0.8), r.range(1.2, 2.6), size * r.range(0.7, 1.3), c, 0.55, -0.3, 1.6);
    }
  }

  muzzle(x: number, y: number, z: number, hex: string): void {
    this.sparks.emit(x, y, z, 0, 0, 0, 0.06, 0.6, color(hex), 1, 0, 0);
  }

  tracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    this.tracers.push({ ax, ay, az, bx, by, bz, t: 0.06 });
  }

  explosion(x: number, y: number, z: number): void {
    this.burst(x, y, z, '#ffe0a0', 50, 11, 3, 0.2);
    this.burst(x, y, z, '#ff6a2a', 40, 7, 2, 0.28);
    this.smoke(x, 0.4, z, 18, '#3a3632', 2);
    this.blastLight.position.set(x, y + 1.5, z);
    this.blastLight.intensity = 60;
    const fireball = this.fireballs[this.fireballIndex++ % this.fireballs.length]!;
    fireball.mesh.position.set(x, y, z);
    fireball.t = 0;
    fireball.mesh.setEnabled(true);
    const scorch = this.scorches[this.scorchIndex++ % this.scorches.length]!;
    scorch.position.set(x, 0.02 + (this.scorchIndex % 16) * 0.0005, z);
    const s = this.rng.range(4, 5.5);
    scorch.scaling.set(s, 1, s);
    scorch.rotation.y = this.rng.range(0, 6);
    scorch.setEnabled(true);
  }

  /** Theme ambience around the viewer: jungle spores, bunker dust or camp embers. */
  ambience(kind: 'spore' | 'dust' | 'ember', cx: number, cy: number, cz: number): void {
    const r = this.rng;
    for (let k = 0; k < 3; k++) {
      const x = cx + r.range(-22, 22);
      const z = cz + r.range(-22, 22);
      if (kind === 'spore') {
        const bright = r.chance(0.2);
        this.ambient.emit(x, cy + r.range(0.3, 4), z, r.range(-0.2, 0.2), r.range(-0.05, 0.15), r.range(-0.2, 0.2), r.range(3, 6), bright ? 0.09 : 0.05, bright ? SPORE_BRIGHT : SPORE, bright ? 1 : 0.5, 0, 0);
      } else if (kind === 'dust') {
        this.ambient.emit(x, cy + r.range(0.3, 4.6), z, r.range(-0.1, 0.1), r.range(-0.04, 0.04), r.range(-0.1, 0.1), r.range(4, 7), 0.035, DUST, 0.45, 0, 0);
      } else if (r.chance(0.5)) {
        this.ambient.emit(x, cy + r.range(0.2, 2), z, r.range(0.2, 0.8), r.range(0.3, 0.8), r.range(-0.3, 0.3), r.range(2, 4), r.range(0.03, 0.06), EMBER, 1, -0.05, 0);
      }
    }
  }

  /** Flames and sparks from a burning barrel; call every frame. */
  flame(x: number, z: number, dt: number): void {
    const r = this.rng;
    const n = Math.min(4, Math.round(dt * 90));
    for (let k = 0; k < n; k++) {
      const c = r.chance(0.5) ? FLAME_HOT : FLAME;
      this.sparks.emit(x + r.range(-0.22, 0.22), 1.05, z + r.range(-0.22, 0.22), r.range(-0.2, 0.2), r.range(1.2, 2.4), r.range(-0.2, 0.2), r.range(0.3, 0.6), r.range(0.22, 0.4), c, 0.8, -1, -0.5);
    }
    if (r.chance(dt * 6)) this.sparks.emit(x, 1.4, z, r.range(-0.5, 0.5), r.range(2, 4), r.range(-0.5, 0.5), r.range(1, 1.8), 0.05, EMBER, 1, -0.4, 0);
    if (r.chance(dt * 3)) this.smokePool.emit(x, 1.8, z, r.range(-0.2, 0.2), r.range(0.8, 1.4), r.range(-0.2, 0.2), r.range(2, 3), 0.9, SMOKE_DARK, 0.35, -0.2, 1.2);
  }

  /**
   * Draw bolts for this frame and advance timed effects.
   * @param bolts flat list of projectiles to draw (position + unit direction)
   */
  update(dt: number, camera: Camera, bolts: ReadonlyArray<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; team: 'f' | 'e' }>): void {
    this.friendlyBolts.begin();
    this.enemyBolts.begin();
    for (const b of bolts) {
      const l = Math.hypot(b.vx, b.vy, b.vz) || 1;
      const target = b.team === 'f' ? this.friendlyBolts : this.enemyBolts;
      target.add(b.x, b.y, b.z, b.vx / l, b.vy / l, b.vz / l, 0.8, 0.07);
    }
    for (const t of this.tracers) {
      t.t -= dt;
      if (t.t <= 0) continue;
      const dx = t.bx - t.ax, dy = t.by - t.ay, dz = t.bz - t.az;
      const len = Math.hypot(dx, dy, dz) || 1;
      this.friendlyBolts.add(t.ax, t.ay, t.az, dx / len, dy / len, dz / len, len, 0.012);
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) if (this.tracers[i]!.t <= 0) this.tracers.splice(i, 1);
    this.friendlyBolts.end();
    this.enemyBolts.end();

    this.sparks.update(dt, camera);
    this.smokePool.update(dt, camera);
    this.ambient.update(dt, camera);

    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 400);
    this.blastLight.intensity = Math.max(0, this.blastLight.intensity - dt * 150);
    for (const f of this.fireballs) {
      if (!f.mesh.isEnabled()) continue;
      f.t += dt;
      f.mesh.scaling.setAll(0.6 + f.t * 9);
      f.material.alpha = Math.max(0, 0.5 - f.t * 1.9);
      if (f.t > 0.3) f.mesh.setEnabled(false);
    }
  }

  get particleCount(): number {
    return this.sparks.active + this.smokePool.active + this.ambient.active;
  }

  reset(): void {
    this.sparks.clear();
    this.smokePool.clear();
    this.tracers.length = 0;
    for (const s of this.scorches) s.setEnabled(false);
    for (const f of this.fireballs) f.mesh.setEnabled(false);
  }

  dispose(): void {
    for (const mesh of this.scene.meshes.filter((m) => m.name.startsWith('fx-') || m.name.startsWith('bolts-') || m.name.startsWith('fireball-') || m.name.startsWith('scorch-'))) mesh.dispose();
    this.muzzleLight.dispose();
    this.blastLight.dispose();
  }
}

const SPORE = Color3.FromHexString('#c8d8a0');
const SPORE_BRIGHT = Color3.FromHexString('#e8ff7a');
const DUST = Color3.FromHexString('#b8c4be');
const EMBER = Color3.FromHexString('#ffa040');
const FLAME = Color3.FromHexString('#ff6a1a');
const FLAME_HOT = Color3.FromHexString('#ffd070');
const SMOKE_DARK = Color3.FromHexString('#2a2420');
