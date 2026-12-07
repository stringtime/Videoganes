import type { Vec3 } from '@reality/engine-core';
import type { StaticBox } from './components.js';

/**
 * Does the segment a→b on the XZ plane intersect the box footprint?
 * (Liang–Barsky clipping.)
 */
export function segmentHitsBoxXZ(ax: number, az: number, bx: number, bz: number, box: Readonly<StaticBox>): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dz = bz - az;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - box.min.x, box.max.x - ax, az - box.min.z, box.max.z - az];
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (pi === 0) {
      if (qi < 0) return false;
      continue;
    }
    const t = qi / pi;
    if (pi < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

/**
 * Line of sight between two points on the XZ plane. Boxes lower than
 * `minHeight` (crates, bushes) do not block sight.
 */
export function hasLineOfSight(
  a: Readonly<{ x: number; z: number }>,
  b: Readonly<{ x: number; z: number }>,
  boxes: readonly StaticBox[],
  minHeight = 1.5,
): boolean {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const z0 = Math.min(a.z, b.z);
  const z1 = Math.max(a.z, b.z);
  for (const box of boxes) {
    if (box.max.y < minHeight) continue;
    if (box.min.x > x1 || box.max.x < x0 || box.min.z > z1 || box.max.z < z0) continue;
    if (segmentHitsBoxXZ(a.x, a.z, b.x, b.z, box)) return false;
  }
  return true;
}

/** Is the point inside the box (3D)? */
export const pointInBox = (p: Readonly<Vec3>, box: Readonly<StaticBox>): boolean =>
  p.x > box.min.x && p.x < box.max.x && p.y > box.min.y && p.y < box.max.y && p.z > box.min.z && p.z < box.max.z;

/** Distance along a ray (unit `dir`) to an AABB, or null if missed. */
export function rayBox(origin: Readonly<Vec3>, dir: Readonly<Vec3>, box: Readonly<StaticBox>): number | null {
  let tMin = 0;
  let tMax = Number.POSITIVE_INFINITY;
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = origin[axis];
    const d = dir[axis];
    const lo = box.min[axis];
    const hi = box.max[axis];
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Distance along a ray (unit `dir`) to a sphere surface, or null if missed or behind. */
export function raySphere(
  origin: Readonly<Vec3>,
  dir: Readonly<Vec3>,
  center: Readonly<Vec3>,
  radius: number,
): number | null {
  const cx = center.x - origin.x;
  const cy = center.y - origin.y;
  const cz = center.z - origin.z;
  const tca = cx * dir.x + cy * dir.y + cz * dir.z;
  const d2 = cx * cx + cy * cy + cz * cz - tca * tca;
  const r2 = radius * radius;
  if (d2 > r2) return null;
  const thc = Math.sqrt(r2 - d2);
  const t = tca - thc >= 0 ? tca - thc : tca + thc;
  return t >= 0 ? t : null;
}
