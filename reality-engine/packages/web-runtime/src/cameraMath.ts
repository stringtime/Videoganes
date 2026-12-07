/**
 * Conversion between Babylon ArcRotateCamera alpha and engine yaw.
 * ArcRotateCamera sits at target + r·(cos α·sin β, cos β, sin α·sin β), so it
 * looks along −(cos α, sin α) on the XZ plane. Engine yaw faces (sin yaw, cos yaw).
 */
export const arcAlphaToYaw = (alpha: number): number => Math.atan2(-Math.cos(alpha), -Math.sin(alpha));

export const yawToArcAlpha = (yaw: number): number => Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
