import { angleDelta, clamp, type Transform, type Vec3 } from '@reality/engine-core';
import type { CharacterBody, CharacterMotor, MoveIntent, StaticBox } from './components.js';

export interface MovementEnvironment {
  gravity: number;
  /** Ground height at (x, z). */
  groundHeight(x: number, z: number): number;
  /** Playable area on the XZ plane (inclusive). */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  obstacles: readonly StaticBox[];
}

/**
 * Convert an intent in the reference (camera) frame to a world-space
 * direction on the XZ plane. Diagonal input is normalized, so moving
 * diagonally is not faster.
 *
 * Convention: yaw 0 looks along +Z, positive yaw rotates toward +X.
 */
export function intentToWorldDirection(intent: Readonly<MoveIntent>): { x: number; z: number } {
  let { moveX, moveZ } = intent;
  const len = Math.hypot(moveX, moveZ);
  if (len < 1e-6) return { x: 0, z: 0 };
  if (len > 1) {
    moveX /= len;
    moveZ /= len;
  }
  const sin = Math.sin(intent.referenceYaw);
  const cos = Math.cos(intent.referenceYaw);
  return { x: moveZ * sin + moveX * cos, z: moveZ * cos - moveX * sin };
}

/**
 * Push a vertical cylinder (center, radius) out of an AABB on the XZ plane.
 * Only applies if the cylinder's feet are below the box top.
 * Returns true if the position was corrected.
 */
export function resolveCircleBox(position: Vec3, radius: number, box: Readonly<StaticBox>): boolean {
  if (position.y >= box.max.y || position.y + 1.8 <= box.min.y) return false;
  const closestX = clamp(position.x, box.min.x, box.max.x);
  const closestZ = clamp(position.z, box.min.z, box.max.z);
  const dx = position.x - closestX;
  const dz = position.z - closestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return false;

  if (distSq > 1e-12) {
    const dist = Math.sqrt(distSq);
    position.x = closestX + (dx / dist) * radius;
    position.z = closestZ + (dz / dist) * radius;
    return true;
  }
  // Center is inside the box: push out along the axis of least penetration.
  const pushes = [
    { axis: 'x' as const, value: box.min.x - radius, depth: position.x - box.min.x },
    { axis: 'x' as const, value: box.max.x + radius, depth: box.max.x - position.x },
    { axis: 'z' as const, value: box.min.z - radius, depth: position.z - box.min.z },
    { axis: 'z' as const, value: box.max.z + radius, depth: box.max.z - position.z },
  ];
  pushes.sort((a, b) => a.depth - b.depth);
  const best = pushes[0]!;
  position[best.axis] = best.value;
  return true;
}

/**
 * Push two characters (vertical cylinders of height 1.8 m) apart on the XZ
 * plane. `shareA` of the overlap moves `a`, the rest moves `b`.
 * Returns true if they overlapped.
 */
export function separateCharacters(a: Vec3, radiusA: number, b: Vec3, radiusB: number, shareA = 0.5): boolean {
  if (Math.abs(a.y - b.y) >= 1.8) return false;
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const min = radiusA + radiusB;
  const distSq = dx * dx + dz * dz;
  if (distSq >= min * min) return false;
  const dist = Math.sqrt(distSq);
  // Exactly on top of each other: separate along +X (deterministic).
  const nx = dist > 1e-9 ? dx / dist : 1;
  const nz = dist > 1e-9 ? dz / dist : 0;
  const overlap = min - dist;
  a.x += nx * overlap * shareA;
  a.z += nz * overlap * shareA;
  b.x -= nx * overlap * (1 - shareA);
  b.z -= nz * overlap * (1 - shareA);
  return true;
}

/**
 * Advance one character by one fixed step. Mutates `transform` and `body`.
 * Pure with respect to its inputs: same inputs → same result (deterministic),
 * which is what server authority and client prediction require.
 */
export function stepCharacter(
  transform: Transform,
  body: CharacterBody,
  motor: Readonly<CharacterMotor>,
  intent: Readonly<MoveIntent>,
  env: Readonly<MovementEnvironment>,
  dt: number,
): void {
  const dir = intentToWorldDirection(intent);
  const moving = dir.x !== 0 || dir.z !== 0;
  const wasGrounded = body.grounded;
  const speed = intent.run ? motor.runSpeed : motor.walkSpeed;
  const targetVx = dir.x * speed;
  const targetVz = dir.z * speed;

  // Accelerate horizontal velocity toward the target (limited per step).
  const accel = motor.acceleration * (body.grounded ? 1 : motor.airControl) * dt;
  const dvx = targetVx - body.velocity.x;
  const dvz = targetVz - body.velocity.z;
  const dvLen = Math.hypot(dvx, dvz);
  if (dvLen <= accel) {
    body.velocity.x = targetVx;
    body.velocity.z = targetVz;
  } else if (dvLen > 0) {
    body.velocity.x += (dvx / dvLen) * accel;
    body.velocity.z += (dvz / dvLen) * accel;
  }

  // Jump & gravity.
  if (intent.jump && body.grounded) {
    body.velocity.y = motor.jumpSpeed;
    body.grounded = false;
  }
  body.velocity.y -= env.gravity * dt;

  const p = transform.position;
  p.x += body.velocity.x * dt;
  p.y += body.velocity.y * dt;
  p.z += body.velocity.z * dt;

  // Static obstacles, then world bounds.
  for (const box of env.obstacles) resolveCircleBox(p, body.radius, box);
  const b = env.bounds;
  p.x = clamp(p.x, b.minX + body.radius, b.maxX - body.radius);
  p.z = clamp(p.z, b.minZ + body.radius, b.maxZ - body.radius);

  // Ground. Downhill, a character that stood on the ground and is not moving
  // upward stays glued to it (ground snap) instead of hopping down the slope.
  const ground = env.groundHeight(p.x, p.z);
  const snap = wasGrounded && body.velocity.y <= 0 && p.y - ground <= motor.groundSnap;
  if (p.y <= ground || snap) {
    p.y = ground;
    if (body.velocity.y < 0) body.velocity.y = 0;
    body.grounded = true;
  } else {
    body.grounded = false;
  }

  // Turn toward movement direction.
  if (moving) {
    const targetYaw = Math.atan2(dir.x, dir.z);
    const delta = angleDelta(transform.yaw, targetYaw);
    const maxTurn = motor.turnSpeed * dt;
    transform.yaw += clamp(delta, -maxTurn, maxTurn);
    // Keep yaw in (-PI, PI].
    transform.yaw = Math.atan2(Math.sin(transform.yaw), Math.cos(transform.yaw));
  }
}
