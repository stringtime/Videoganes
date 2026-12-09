import type { Vec3 } from './Vec3.js';

/**
 * Distance along a ray to an axis-aligned box (slab method), or null if the
 * ray misses it within `maxDistance`. A ray starting inside the box hits at 0.
 * `direction` must be normalized for the result to be in meters.
 */
export function rayAabbDistance(
  origin: Readonly<Vec3>,
  direction: Readonly<Vec3>,
  min: Readonly<Vec3>,
  max: Readonly<Vec3>,
  maxDistance: number,
): number | null {
  let near = 0;
  let far = maxDistance;
  for (const axis of ['x', 'y', 'z'] as const) {
    const o = origin[axis];
    const d = direction[axis];
    if (Math.abs(d) < 1e-12) {
      if (o < min[axis] || o > max[axis]) return null;
      continue;
    }
    let t0 = (min[axis] - o) / d;
    let t1 = (max[axis] - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    near = Math.max(near, t0);
    far = Math.min(far, t1);
    if (near > far) return null;
  }
  return near;
}
