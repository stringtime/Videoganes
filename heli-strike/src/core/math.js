// Pure math helpers for the simulation. No dependency on Three.js, so the
// flight model runs unchanged in the browser and in Node tests.
//
// Coordinate convention (identical to Three.js world space):
//   world: +X east, +Y up, -Z north
//   body:  +X right, +Y up, -Z forward (nose)
//   body angular rates (rad/s): x = pitch (positive nose up),
//   y = yaw (positive nose LEFT), z = roll (positive right side UP = roll left)

export const DEG = Math.PI / 180;
export const G = 9.80665;
export const KT = 0.514444; // m/s per knot

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
export const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export const wrap360 = (a) => ((a % 360) + 360) % 360;
export const approach = (cur, target, maxStep) => (cur < target ? Math.min(target, cur + maxStep) : Math.max(target, cur - maxStep));

export class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new V3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  scale(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  addScaled(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) { const { x, y, z } = this; return this.set(y * v.z - z * v.y, z * v.x - x * v.z, x * v.y - y * v.x); }
  len() { return Math.hypot(this.x, this.y, this.z); }
  lenH() { return Math.hypot(this.x, this.z); }
  norm() { const l = this.len(); return l > 1e-9 ? this.scale(1 / l) : this; }
  static sub(a, b) { return new V3(a.x - b.x, a.y - b.y, a.z - b.z); }
  static cross(a, b) { return new V3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
}

export class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
  clone() { return new Quat(this.x, this.y, this.z, this.w); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z, this.w) || 1; this.x /= l; this.y /= l; this.z /= l; this.w /= l; return this; }
  // this = this * q
  mul(q) {
    const ax = this.x, ay = this.y, az = this.z, aw = this.w;
    this.x = ax * q.w + aw * q.x + ay * q.z - az * q.y;
    this.y = ay * q.w + aw * q.y + az * q.x - ax * q.z;
    this.z = az * q.w + aw * q.z + ax * q.y - ay * q.x;
    this.w = aw * q.w - ax * q.x - ay * q.y - az * q.z;
    return this;
  }
  // Integrate body angular velocity w (rad/s) over dt
  integrate(w, dt) {
    const a = Math.hypot(w.x, w.y, w.z) * dt;
    if (a < 1e-12) return this;
    const s = Math.sin(a / 2) / (a / dt);
    return this.mul(new Quat(w.x * s, w.y * s, w.z * s, Math.cos(a / 2))).normalize();
  }
  // Rotate vector from body to world (out may equal v)
  rotate(v, out = new V3()) {
    const { x: qx, y: qy, z: qz, w: qw } = this;
    const ix = qw * v.x + qy * v.z - qz * v.y;
    const iy = qw * v.y + qz * v.x - qx * v.z;
    const iz = qw * v.z + qx * v.y - qy * v.x;
    const iw = -qx * v.x - qy * v.y - qz * v.z;
    return out.set(
      ix * qw + iw * -qx + iy * -qz - iz * -qy,
      iy * qw + iw * -qy + iz * -qx - ix * -qz,
      iz * qw + iw * -qz + ix * -qy - iy * -qx,
    );
  }
  // Rotate vector from world to body
  invRotate(v, out = new V3()) {
    const c = new Quat(-this.x, -this.y, -this.z, this.w);
    return c.rotate(v, out);
  }
  // Euler YXZ (heading, pitch, roll) as used by Three.js 'YXZ' order.
  // yaw: positive = nose left (counter-clockwise from above), pitch: nose up, roll: right side up.
  setFromEuler(yaw, pitch, roll) {
    const c1 = Math.cos(yaw / 2), s1 = Math.sin(yaw / 2);
    const c2 = Math.cos(pitch / 2), s2 = Math.sin(pitch / 2);
    const c3 = Math.cos(roll / 2), s3 = Math.sin(roll / 2);
    // YXZ order: q = qy * qx * qz
    this.x = s2 * c1 * c3 + c2 * s1 * s3;
    this.y = c2 * s1 * c3 - s2 * c1 * s3;
    this.z = c2 * c1 * s3 - s2 * s1 * c3;
    this.w = c2 * c1 * c3 + s2 * s1 * s3;
    return this;
  }
}

// Flight attitude from a quaternion: heading (deg, 0 = north, clockwise),
// pitch (rad, + nose up), bank (rad, + right wing down).
export function attitudeOf(q) {
  const f = q.rotate(new V3(0, 0, -1));
  const r = q.rotate(new V3(1, 0, 0));
  const u = q.rotate(new V3(0, 1, 0));
  const pitch = Math.asin(clamp(f.y, -1, 1));
  const heading = wrap360(Math.atan2(f.x, -f.z) / DEG);
  // bank: angle of right axis below horizon, using up vector to resolve inverted flight
  const bank = Math.atan2(-r.y, u.y);
  return { heading, pitch, bank, fwd: f, right: r, up: u };
}

// Deterministic smooth 1D value noise (for turbulence / gusts)
export function smoothNoise1(seed) {
  const h = (i) => { let x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
  return (t) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(h(i), h(i + 1), u); };
}
