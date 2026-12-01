// Particle effects: explosions, smoke, fire, rotor downwash dust, muzzle
// flash, impacts and tracers. Pooled sprites to keep allocations low.
import * as THREE from 'three';

// Procedural billowing puff textures (value-noise fbm, soft round mask)
function puffTex(kind, seed = 1) {
  const N = 128; const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lat = []; const P = 8; for (let i = 0; i < 4; i++) { const L = []; const n = P << i; for (let k = 0; k < n * n; k++) L.push(rnd()); lat.push([n, L]); }
  const vn = (u, v) => { let a = 0, amp = 0.5, tot = 0; for (const [n, L] of lat) { const fx = u * n, fy = v * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy; const g = (i, j) => L[((iy + j) % n) * n + ((ix + i) % n)]; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty); a += amp * ((g(0, 0) * (1 - sx) + g(1, 0) * sx) * (1 - sy) + (g(0, 1) * (1 - sx) + g(1, 1) * sx) * sy); tot += amp; amp *= 0.5; } return a / tot; };
  const img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = i / N, v = j / N, dx = u - 0.5, dy = v - 0.5, r = Math.hypot(dx, dy) * 2;
    const n = vn(u, v);
    const mask = Math.max(0, 1 - Math.pow(r / (0.75 + n * 0.35), 2.2));
    let a = Math.max(0, Math.min(1, mask * (0.55 + n * 0.9) - 0.05));
    let R, G, B;
    if (kind === 'fire') {
      const core = Math.max(0, 1 - r * 1.6) * (0.6 + n * 0.6);
      R = 255; G = Math.min(255, 120 + core * 160); B = Math.min(255, 30 + core * 170); a = Math.min(1, a * 1.1);
    } else {
      const shade = 0.72 + 0.28 * (1 - dy * 1.2) * (0.7 + n * 0.5); // lit from above
      R = G = B = Math.round(Math.min(1, shade) * 255);
    }
    const k = (j * N + i) * 4; img.data[k] = R; img.data[k + 1] = G; img.data[k + 2] = B; img.data[k + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Sprites are unlit: scale colours into the scene's HDR range (sunlit ~2x)
const LIT = 2.1;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.smokeTex = puffTex('smoke', 7);
    this.fireTex = puffTex('fire', 13);
    this.light = 1;
    this.parts = [];
    this.pool = [];
    this.tracers = [];
    this.burning = [];
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 6), 3));
    this.tracerLines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: new THREE.Color(9, 5.5, 2.2), transparent: true, opacity: 0.9, fog: false }));
    this.tracerLines.frustumCulled = false; scene.add(this.tracerLines);
    this.flash = new THREE.PointLight(0xffaa55, 0, 60, 2); scene.add(this.flash);
  }

  spawn(pos, vel, { tex = 'smoke', color = 0xffffff, size = 2, grow = 2, life = 2, opacity = 0.8, drag = 0.5, lift = 0, blending = THREE.NormalBlending, glow = 0 }) {
    let s = this.pool.pop();
    if (!s) { s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })); }
    const fire = tex === 'fire';
    const m = s.material;
    if (m.map !== (fire ? this.fireTex : this.smokeTex) || m.blending !== blending) { m.map = fire ? this.fireTex : this.smokeTex; m.blending = blending; m.needsUpdate = true; }
    m.color.setHex(color).multiplyScalar(fire ? (glow || 3.5) : LIT * this.light); m.opacity = opacity;
    m.rotation = Math.random() * Math.PI * 2;
    s.position.copy(pos); s.scale.setScalar(size);
    this.scene.add(s);
    this.parts.push({ s, vel: vel.clone(), size, grow, life, age: 0, opacity, drag, lift });
  }

  explosion(pos, scale = 1) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 14 * scale; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(18 * scale);
      this.spawn(pos, v, { tex: 'fire', size: 3 * scale, grow: 6 * scale, life: 0.7 + Math.random() * 0.4, opacity: 1, drag: 2.5, blending: THREE.AdditiveBlending });
    }
    for (let i = 0; i < 10 * scale; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.6 + 0.3, Math.random() - 0.5).multiplyScalar(8 * scale);
      this.spawn(pos, v, { color: 0x3a3632, size: 4 * scale, grow: 8 * scale, life: 3 + Math.random() * 2, opacity: 0.75, drag: 1.2, lift: 2 });
    }
    this.flash.position.copy(pos); this.flash.intensity = 9000 * scale; this.flash.distance = 160 * scale;
    this.spawn(pos, v.set(0, 0, 0), { tex: 'fire', size: 9 * scale, grow: 14 * scale, life: 0.18, opacity: 1, blending: THREE.AdditiveBlending, glow: 8 });
  }

  impact(pos, dirt = true) {
    const v = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      v.set(Math.random() - 0.5, Math.random() + 0.5, Math.random() - 0.5).multiplyScalar(6);
      this.spawn(pos, v, { color: dirt ? 0x7a6a50 : 0x999999, size: 1.2, grow: 3, life: 1.2, opacity: 0.7, drag: 2 });
    }
    this.spawn(pos, v.set(0, 0, 0), { tex: 'fire', size: 1.5, grow: 2, life: 0.12, opacity: 1, blending: THREE.AdditiveBlending });
  }

  muzzle(pos) { this.spawn(pos, new THREE.Vector3(), { tex: 'fire', size: 1.1, grow: 1.6, life: 0.05, opacity: 1, blending: THREE.AdditiveBlending, glow: 7 }); this.spawn(pos, new THREE.Vector3(0, 0.5, 0), { color: 0x9a948a, size: 0.6, grow: 2.5, life: 0.9, opacity: 0.35, drag: 1.5, lift: 0.4 }); }

  smoke(pos, vel, amount = 1, color = 0x2c2a28) {
    if (Math.random() > amount) return;
    this.spawn(pos, vel, { color, size: 1.5, grow: 5, life: 2.5, opacity: 0.6, drag: 0.8, lift: 1.5 });
  }

  trail(pos, color = 0xdddddd) { this.spawn(pos, new THREE.Vector3(), { color, size: 0.8, grow: 3, life: 1.6, opacity: 0.5, drag: 0.5, lift: 0.4 }); }

  downwash(groundPos, strength, wind) {
    if (Math.random() > strength * 1.4) return;
    const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 6;
    const p = groundPos.clone(); p.x += Math.cos(a) * r; p.z += Math.sin(a) * r; p.y += 0.4;
    const v = new THREE.Vector3(Math.cos(a) * 14, 1.5, Math.sin(a) * 14).add(wind);
    this.spawn(p, v, { color: 0xa89a7a, size: 2, grow: 7, life: 1.4, opacity: 0.35 * strength, drag: 1.5 });
  }

  addBurning(pos, time = 25) { this.burning.push({ pos: pos.clone(), t: time }); }

  tracer(from, to) { this.tracers.push({ a: from.clone(), b: to.clone(), t: 0.06 }); }

  update(dt, wind) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.age += dt;
      if (p.age >= p.life) { this.scene.remove(p.s); this.pool.push(p.s); this.parts.splice(i, 1); continue; }
      p.vel.multiplyScalar(Math.exp(-p.drag * dt)); p.vel.y += p.lift * dt;
      if (wind) p.s.position.addScaledVector(wind, dt * 0.6);
      p.s.position.addScaledVector(p.vel, dt);
      const f = p.age / p.life;
      p.s.scale.setScalar(p.size + p.grow * f);
      p.s.material.opacity = p.opacity * (1 - f);
    }
    for (let i = this.burning.length - 1; i >= 0; i--) {
      const b = this.burning[i]; b.t -= dt;
      if (b.t <= 0) { this.burning.splice(i, 1); continue; }
      if (Math.random() < 0.5) this.spawn(b.pos, new THREE.Vector3((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2), { tex: 'fire', size: 2, grow: 2, life: 0.6, opacity: 0.9, blending: THREE.AdditiveBlending });
      if (Math.random() < 0.3) this.smoke(b.pos, new THREE.Vector3(0, 4, 0), 1, 0x1e1c1a);
    }
    const arr = this.tracerLines.geometry.attributes.position.array;
    let n = 0;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i]; t.t -= dt;
      if (t.t <= 0 || n >= 600) { this.tracers.splice(i, 1); continue; }
      arr.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], n * 6); n++;
    }
    this.tracerLines.geometry.setDrawRange(0, n * 2);
    this.tracerLines.geometry.attributes.position.needsUpdate = true;
    this.flash.intensity *= Math.exp(-dt * 12);
  }
}
