/**
 * Humanoid rig without a renderer: bone hierarchy, rest offsets from the
 * Character DNA and forward kinematics.
 *
 * Conventions match Babylon.js so poses computed here look the same on
 * screen: left-handed, +Y up, the character faces +Z and its right side is
 * +X; row vectors (p' = p · M); a bone's Euler angles (x, y, z) are applied
 * roll (Z) first, then pitch (X), then yaw (Y) – like
 * `Quaternion.RotationYawPitchRoll(y, x, z)`.
 *
 * Sign guide for a bone hanging down (−Y): +X rotation swings it backward
 * (−Z), −X forward; +Z rotation swings it toward +X (the right side).
 */
import type { CharacterDna } from './dna.js';

/** Bone names follow common humanoid naming so a glTF skeleton can be mapped later. */
export const BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'upperArm.L',
  'lowerArm.L',
  'hand.L',
  'upperArm.R',
  'lowerArm.R',
  'hand.R',
  'upperLeg.L',
  'lowerLeg.L',
  'foot.L',
  'upperLeg.R',
  'lowerLeg.R',
  'foot.R',
] as const;

export type BoneName = (typeof BONES)[number];
export const BONE_COUNT = BONES.length;

export const BONE: Readonly<Record<BoneName, number>> = Object.freeze(
  Object.fromEntries(BONES.map((name, i) => [name, i])) as Record<BoneName, number>,
);

/** Parent index per bone (−1 = root). Parents always come before children. */
export const BONE_PARENT: readonly number[] = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15];

/** Body measurements in meters, derived from the DNA. */
export interface RigDimensions {
  height: number;
  /** Height of the hip joints above the soles (rest pose). */
  hipHeight: number;
  pelvis: number;
  spine: number;
  chest: number;
  neck: number;
  head: number;
  headWidth: number;
  /** Half width of the chest box and offset of the shoulder joints from the center line. */
  chestHalfWidth: number;
  shoulderOffset: number;
  hipOffset: number;
  upperArm: number;
  forearm: number;
  hand: number;
  thigh: number;
  shin: number;
  footHeight: number;
  footLength: number;
  /** Cross-section widths. */
  thighWidth: number;
  shinWidth: number;
  upperArmWidth: number;
  forearmWidth: number;
  torsoDepth: number;
}

export function rigDimensions(dna: CharacterDna): RigDimensions {
  const h = dna.height;
  const b = dna.build;
  const leg = 0.48 * h * dna.legRatio;
  const upper = h - leg;
  const head = 0.3 * upper * dna.headScale;
  const trunk = upper - head;
  const chestHalfWidth = 0.1 * h * b;
  const upperArmWidth = 0.058 * h * b;
  return {
    height: leg + trunk + head,
    hipHeight: leg,
    pelvis: trunk * (0.12 / 0.7),
    spine: trunk * (0.2 / 0.7),
    chest: trunk * (0.3 / 0.7),
    neck: trunk * (0.08 / 0.7),
    head,
    headWidth: 0.6 * head,
    chestHalfWidth,
    shoulderOffset: chestHalfWidth + upperArmWidth * 0.55,
    hipOffset: 0.052 * h * b,
    upperArm: 0.19 * h,
    forearm: 0.16 * h,
    hand: 0.085 * h,
    thigh: 0.49 * leg,
    shin: 0.45 * leg,
    footHeight: 0.06 * leg,
    footLength: 0.15 * h,
    thighWidth: 0.085 * h * b,
    shinWidth: 0.062 * h * b,
    upperArmWidth,
    forearmWidth: 0.048 * h * b,
    torsoDepth: 0.11 * h * b,
  };
}

/** Rest offset of each bone from its parent's joint (the hips: from the ground point under the character). */
export function restOffsets(d: RigDimensions): Float32Array {
  const o = new Float32Array(BONE_COUNT * 3);
  const set = (bone: BoneName, x: number, y: number, z: number): void => o.set([x, y, z], BONE[bone] * 3);
  set('hips', 0, d.hipHeight, 0);
  set('spine', 0, d.pelvis, 0);
  set('chest', 0, d.spine, 0);
  set('neck', 0, d.chest, 0);
  set('head', 0, d.neck, 0);
  const shoulderY = d.chest * 0.86;
  set('upperArm.L', -d.shoulderOffset, shoulderY, 0);
  set('lowerArm.L', 0, -d.upperArm, 0);
  set('hand.L', 0, -d.forearm, 0);
  set('upperArm.R', d.shoulderOffset, shoulderY, 0);
  set('lowerArm.R', 0, -d.upperArm, 0);
  set('hand.R', 0, -d.forearm, 0);
  set('upperLeg.L', -d.hipOffset, 0, 0);
  set('lowerLeg.L', 0, -d.thigh, 0);
  set('foot.L', 0, -d.shin, 0);
  set('upperLeg.R', d.hipOffset, 0, 0);
  set('lowerLeg.R', 0, -d.thigh, 0);
  set('foot.R', 0, -d.shin, 0);
  return o;
}

/** Local rotations (Euler x, y, z per bone) and a vertical offset of the hips. */
export interface Pose {
  rotations: Float32Array;
  hipsOffsetY: number;
}

export function createPose(): Pose {
  return { rotations: new Float32Array(BONE_COUNT * 3), hipsOffsetY: 0 };
}

/** Row-major 3×3 rotation matrix (row vectors) for Euler angles: roll Z, then pitch X, then yaw Y. */
export function eulerMatrix(x: number, y: number, z: number, out = new Float64Array(9)): Float64Array {
  const cx = Math.cos(x);
  const sx = Math.sin(x);
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cz = Math.cos(z);
  const sz = Math.sin(z);
  // Rz · Rx · Ry with Rx = [1 0 0; 0 c s; 0 −s c], Ry = [c 0 −s; 0 1 0; s 0 c], Rz = [c s 0; −s c 0; 0 0 1].
  out[0] = cz * cy + sz * sx * sy;
  out[1] = sz * cx;
  out[2] = -cz * sy + sz * sx * cy;
  out[3] = -sz * cy + cz * sx * sy;
  out[4] = cz * cx;
  out[5] = sz * sy + cz * sx * cy;
  out[6] = cx * sy;
  out[7] = -sx;
  out[8] = cx * cy;
  return out;
}

function multiply(a: Float64Array, b: Float64Array, out: Float64Array): Float64Array {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
    }
  }
  return out;
}

/** World-space result of forward kinematics, in the character's own frame (feet at y = 0, facing +Z). */
export interface WorldPose {
  /** Joint position per bone. */
  positions: Float64Array;
  /** Row-major 3×3 world rotation per bone. */
  rotations: Float64Array;
}

/** Forward kinematics: joint positions and orientations of every bone for a pose. */
export function solvePose(offsets: Float32Array, pose: Pose): WorldPose {
  const positions = new Float64Array(BONE_COUNT * 3);
  const rotations = new Float64Array(BONE_COUNT * 9);
  const local = new Float64Array(9);
  const product = new Float64Array(9);
  for (let i = 0; i < BONE_COUNT; i++) {
    const parent = BONE_PARENT[i]!;
    eulerMatrix(pose.rotations[i * 3]!, pose.rotations[i * 3 + 1]!, pose.rotations[i * 3 + 2]!, local);
    const ox = offsets[i * 3]!;
    const oy = offsets[i * 3 + 1]! + (i === 0 ? pose.hipsOffsetY : 0);
    const oz = offsets[i * 3 + 2]!;
    if (parent < 0) {
      positions.set([ox, oy, oz], 0);
      rotations.set(local, 0);
      continue;
    }
    const pr = rotations.subarray(parent * 9, parent * 9 + 9);
    // Joint = parent joint + offset rotated by the parent's world rotation.
    positions[i * 3] = positions[parent * 3]! + ox * pr[0]! + oy * pr[3]! + oz * pr[6]!;
    positions[i * 3 + 1] = positions[parent * 3 + 1]! + ox * pr[1]! + oy * pr[4]! + oz * pr[7]!;
    positions[i * 3 + 2] = positions[parent * 3 + 2]! + ox * pr[2]! + oy * pr[5]! + oz * pr[8]!;
    rotations.set(multiply(local, pr, product), i * 9);
  }
  return { positions, rotations };
}

/** Transforms a point given in a bone's local frame to the character frame. */
export function boneToWorld(world: WorldPose, bone: number, x: number, y: number, z: number): [number, number, number] {
  const r = world.rotations.subarray(bone * 9, bone * 9 + 9);
  const p = world.positions;
  return [
    p[bone * 3]! + x * r[0]! + y * r[3]! + z * r[6]!,
    p[bone * 3 + 1]! + x * r[1]! + y * r[4]! + z * r[7]!,
    p[bone * 3 + 2]! + x * r[2]! + y * r[5]! + z * r[8]!,
  ];
}
