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
