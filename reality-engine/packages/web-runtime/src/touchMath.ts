/**
 * Map a finger offset from the stick center (screen pixels, +y down) to a
 * movement vector: x = right, y = forward, both in [-1, 1], length ≤ 1.
 * Inside the dead zone the result is zero; outside it is rescaled so the
 * output still starts at 0 at the dead-zone edge (no jump in speed).
 */
export function stickVector(
  dx: number,
  dy: number,
  radius: number,
  deadZone = 0.12,
): { x: number; y: number; magnitude: number } {
  if (!(radius > 0)) return { x: 0, y: 0, magnitude: 0 };
  const len = Math.hypot(dx, dy) / radius;
  if (!Number.isFinite(len) || len <= deadZone) return { x: 0, y: 0, magnitude: 0 };
  const magnitude = Math.min(1, (len - deadZone) / (1 - deadZone));
  const nx = dx / (len * radius);
  const ny = dy / (len * radius);
  return { x: nx * magnitude, y: -ny * magnitude, magnitude };
}
