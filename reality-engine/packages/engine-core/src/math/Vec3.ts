/** Plain-data 3D vector. Serializable and renderer independent. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const cloneVec3 = (v: Readonly<Vec3>): Vec3 => ({ x: v.x, y: v.y, z: v.z });

export function copyVec3(target: Vec3, source: Readonly<Vec3>): Vec3 {
  target.x = source.x;
  target.y = source.y;
  target.z = source.z;
  return target;
}

export function lerpVec3(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): Vec3 {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

export const lengthVec3 = (v: Readonly<Vec3>): number => Math.hypot(v.x, v.y, v.z);

export const distanceVec3 = (a: Readonly<Vec3>, b: Readonly<Vec3>): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/** Shortest signed difference between two angles in radians, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  const twoPi = Math.PI * 2;
  let d = (to - from) % twoPi;
  if (d > Math.PI) d -= twoPi;
  if (d <= -Math.PI) d += twoPi;
  return d;
}

/** Interpolate between two angles along the shortest arc. */
export const lerpAngle = (from: number, to: number, t: number): number =>
  from + angleDelta(from, to) * t;
