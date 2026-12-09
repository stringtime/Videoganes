/**
 * Conversion between Babylon ArcRotateCamera alpha and engine yaw.
 * ArcRotateCamera sits at target + r·(cos α·sin β, cos β, sin α·sin β), so it
 * looks along −(cos α, sin α) on the XZ plane. Engine yaw faces (sin yaw, cos yaw).
 */
export const arcAlphaToYaw = (alpha: number): number => Math.atan2(-Math.cos(alpha), -Math.sin(alpha));

export const yawToArcAlpha = (yaw: number): number => Math.atan2(-Math.cos(yaw), -Math.sin(yaw));

/** Position of an ArcRotateCamera relative to its target. */
export function arcOffset(alpha: number, beta: number, radius: number): { x: number; y: number; z: number } {
  const s = Math.sin(beta);
  return { x: radius * Math.cos(alpha) * s, y: radius * Math.cos(beta), z: radius * Math.sin(alpha) * s };
}

/**
 * Largest beta (polar angle from straight above) that keeps an orbit camera at
 * least `clearance` meters above the ground. Iterates because the ground under
 * the camera changes as beta moves the camera. Never returns more than `beta`.
 */
export function clampBetaAboveGround(
  target: { x: number; y: number; z: number },
  alpha: number,
  beta: number,
  radius: number,
  groundHeight: (x: number, z: number) => number,
  clearance: number,
  minBeta: number,
): number {
  let result = beta;
  for (let i = 0; i < 4; i++) {
    const o = arcOffset(alpha, result, radius);
    const ground = groundHeight(target.x + o.x, target.z + o.z);
    if (target.y + o.y >= ground + clearance - 1e-6) break;
    const cos = (ground + clearance - target.y) / radius;
    const limit = cos >= 1 ? minBeta : Math.acos(cos);
    result = Math.max(minBeta, Math.min(result, limit));
  }
  return result;
}

/**
 * Distance along a ray (from the look-at target toward the camera) at which it
 * comes closer than `clearance` to the ground, or null within `maxDistance`.
 * Samples every `step` meters and interpolates between the last two samples.
 */
export function groundRayDistance(
  origin: { x: number; y: number; z: number },
  direction: { x: number; y: number; z: number },
  maxDistance: number,
  groundHeight: (x: number, z: number) => number,
  clearance: number,
  step = 0.25,
): number | null {
  const gap = (t: number): number =>
    origin.y + direction.y * t - groundHeight(origin.x + direction.x * t, origin.z + direction.z * t) - clearance;
  let previousT = 0;
  let previousGap = gap(0);
  if (previousGap < 0) return 0;
  for (let t = step; ; t += step) {
    const at = Math.min(t, maxDistance);
    const g = gap(at);
    if (g < 0) return previousT + (at - previousT) * (previousGap / (previousGap - g));
    if (at >= maxDistance) return null;
    previousT = at;
    previousGap = g;
  }
}

export interface CameraRadiusOptions {
  /** Distance kept in front of an obstacle. Default 0.3 m. */
  margin?: number;
  /** Closest the camera may come to the target. Default 0.6 m. */
  minRadius?: number;
  /** How fast the camera moves back out once the view is clear (1/s). Default 4. */
  easeOutRate?: number;
}

/**
 * Orbit radius for the next frame when obstacles may block the view: snaps in
 * at once (never show the inside of a wall), eases back out to the preferred
 * radius once clear. `obstacleDistance` is the first hit along the line from
 * the target toward the camera, or null.
 */
export function nextCameraRadius(
  applied: number,
  preferred: number,
  obstacleDistance: number | null,
  frameSeconds: number,
  options: CameraRadiusOptions = {},
): number {
  const margin = options.margin ?? 0.3;
  const minRadius = options.minRadius ?? 0.6;
  const rate = options.easeOutRate ?? 4;
  const allowed = obstacleDistance === null ? preferred : Math.max(minRadius, Math.min(preferred, obstacleDistance - margin));
  if (allowed <= applied) return allowed;
  return applied + (allowed - applied) * (1 - Math.exp(-rate * frameSeconds));
}
