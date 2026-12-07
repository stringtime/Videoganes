import type { Vec3 } from '@reality/engine-core';

/** Maximum look up/down angle (radians). Slightly below 90° to avoid gimbal flips. */
export const MAX_PITCH = 1.48;

export const clampPitch = (pitch: number): number => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));

/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Apply a mouse delta to a first-person view.
 * Engine convention: yaw 0 looks along +Z, positive yaw turns toward +X;
 * positive pitch looks up. Moving the mouse right turns right, moving it up looks up.
 */
export function applyLookDelta(
  yaw: number,
  pitch: number,
  dx: number,
  dy: number,
  sensitivity: number,
): { yaw: number; pitch: number } {
  return { yaw: wrapAngle(yaw + dx * sensitivity), pitch: clampPitch(pitch - dy * sensitivity) };
}

/** Unit view direction for a yaw/pitch pair. */
export function lookDirection(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch);
  return { x: Math.sin(yaw) * c, y: Math.sin(pitch), z: Math.cos(yaw) * c };
}
