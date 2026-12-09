/**
 * Procedural poses for each locomotion state and their blending. All angles
 * follow the rig's sign guide: for a bone hanging down, −X swings it forward,
 * +X backward; for an upward bone (spine), +X leans it forward. Left limbs sit
 * at −X, so spreading them outward is −Z (right limbs: +Z).
 */
import { BONE, BONE_COUNT, createPose, solvePose, type Pose, type RigDimensions } from './rig.js';
import { LOCOMOTION_STATES, type Locomotion } from './locomotion.js';

const TAU = Math.PI * 2;

function set(pose: Pose, bone: number, x: number, y = 0, z = 0): void {
  pose.rotations[bone * 3] = x;
  pose.rotations[bone * 3 + 1] = y;
  pose.rotations[bone * 3 + 2] = z;
}

function reset(pose: Pose): Pose {
  pose.rotations.fill(0);
  pose.hipsOffsetY = 0;
  return pose;
}

/** Arms hang slightly away from the body (else they cut into the hips). */
function relaxedArms(pose: Pose, spread = 0.09): void {
  set(pose, BONE['upperArm.L'], 0, 0, -spread);
  set(pose, BONE['upperArm.R'], 0, 0, spread);
  set(pose, BONE['lowerArm.L'], -0.12);
  set(pose, BONE['lowerArm.R'], -0.12);
}

/** Feet stay roughly level: undo the leg's pitch at the ankle. */
function levelFeet(pose: Pose, share = 0.85): void {
  for (const [thigh, shin, foot] of [
    [BONE['upperLeg.L'], BONE['lowerLeg.L'], BONE['foot.L']],
    [BONE['upperLeg.R'], BONE['lowerLeg.R'], BONE['foot.R']],
  ] as const) {
    pose.rotations[foot * 3] = -(pose.rotations[thigh * 3]! + pose.rotations[shin * 3]!) * share;
  }
}

/** Standing: slow breathing and a little weight shift. */
export function idlePose(out: Pose, time: number): Pose {
  reset(out);
  relaxedArms(out);
  const breath = Math.sin((time * TAU) / 4);
  set(out, BONE.chest, 0.025 * breath);
  set(out, BONE.head, -0.02 * breath);
  set(out, BONE.hips, 0, 0, 0.02 * Math.sin((time * TAU) / 7));
  set(out, BONE.spine, 0, 0, -0.02 * Math.sin((time * TAU) / 7));
  return out;
}

interface GaitShape {
  thigh: number;
  kneeBase: number;
  kneeSwing: number;
  arm: number;
  elbow: number;
  lean: number;
  twist: number;
}

const WALK: GaitShape = { thigh: 0.6, kneeBase: 0.08, kneeSwing: 0.95, arm: 0.45, elbow: 0.25, lean: 0.05, twist: 0.08 };
const RUN: GaitShape = { thigh: 0.85, kneeBase: 0.3, kneeSwing: 1.45, arm: 0.65, elbow: 1.35, lean: 0.16, twist: 0.14 };

/**
 * One gait cycle; phase 0..1. The left leg is forward at phase 0.25, the
 * right one at 0.75; a knee bends while its leg swings forward.
 */
function gaitPose(out: Pose, phase: number, g: GaitShape): Pose {
  reset(out);
  const s = Math.sin(phase * TAU);
  const c = Math.cos(phase * TAU);
  set(out, BONE['upperLeg.L'], -g.thigh * s);
  set(out, BONE['upperLeg.R'], g.thigh * s);
  set(out, BONE['lowerLeg.L'], g.kneeBase + g.kneeSwing * Math.max(0, c) ** 1.5);
  set(out, BONE['lowerLeg.R'], g.kneeBase + g.kneeSwing * Math.max(0, -c) ** 1.5);
  levelFeet(out);
  // Arms swing against the legs.
  set(out, BONE['upperArm.L'], g.arm * s, 0, -0.1);
  set(out, BONE['upperArm.R'], -g.arm * s, 0, 0.1);
  set(out, BONE['lowerArm.L'], -g.elbow - 0.25 * Math.max(0, -s));
  set(out, BONE['lowerArm.R'], -g.elbow - 0.25 * Math.max(0, s));
  set(out, BONE.spine, g.lean, g.twist * s);
  set(out, BONE.chest, 0, -g.twist * 2 * s);
  set(out, BONE.head, -g.lean, g.twist * s);
  set(out, BONE.hips, 0, g.twist * s);
  return out;
}

export function walkPose(out: Pose, phase: number): Pose {
  return gaitPose(out, phase, WALK);
}

export function runPose(out: Pose, phase: number): Pose {
  return gaitPose(out, phase, RUN);
}

/** Rising: one knee pulled up, arms lifted. */
export function jumpPose(out: Pose): Pose {
  reset(out);
  set(out, BONE['upperLeg.L'], -0.75);
  set(out, BONE['lowerLeg.L'], 1.1);
  set(out, BONE['upperLeg.R'], -0.15);
  set(out, BONE['lowerLeg.R'], 0.45);
  levelFeet(out, 0.6);
  set(out, BONE['upperArm.L'], -0.35, 0, -0.75);
  set(out, BONE['upperArm.R'], -0.35, 0, 0.75);
  set(out, BONE['lowerArm.L'], -0.5);
  set(out, BONE['lowerArm.R'], -0.5);
  set(out, BONE.spine, 0.06);
  return out;
}

/** Falling: legs reaching for the ground, arms out for balance (slight flailing). */
export function fallPose(out: Pose, time: number): Pose {
  reset(out);
  const flail = 0.12 * Math.sin(time * 9);
  set(out, BONE['upperLeg.L'], -0.35);
  set(out, BONE['lowerLeg.L'], 0.55);
  set(out, BONE['upperLeg.R'], -0.1);
  set(out, BONE['lowerLeg.R'], 0.3);
  levelFeet(out, 0.7);
  set(out, BONE['upperArm.L'], -0.2, 0, -1.15 - flail);
  set(out, BONE['upperArm.R'], -0.2, 0, 1.15 + flail);
  set(out, BONE['lowerArm.L'], -0.3);
  set(out, BONE['lowerArm.R'], -0.3);
  set(out, BONE.spine, -0.05);
  return out;
}

/** Touch-down: knees give way, torso leans forward, arms come forward. */
export function landPose(out: Pose): Pose {
  reset(out);
  for (const side of ['L', 'R'] as const) {
    set(out, BONE[`upperLeg.${side}`], -0.75);
    set(out, BONE[`lowerLeg.${side}`], 1.25);
  }
  levelFeet(out, 1);
  set(out, BONE.spine, 0.3);
  set(out, BONE.head, -0.25);
  set(out, BONE['upperArm.L'], -0.45, 0, -0.25);
  set(out, BONE['upperArm.R'], -0.45, 0, 0.25);
  set(out, BONE['lowerArm.L'], -0.6);
  set(out, BONE['lowerArm.R'], -0.6);
  return out;
}

/** Weighted sum of poses (angles are small, so summing Euler angles is adequate). */
export function blendPoses(out: Pose, poses: readonly Pose[], weights: readonly number[]): Pose {
  reset(out);
  for (let p = 0; p < poses.length; p++) {
    const w = weights[p]!;
    if (w <= 0) continue;
    const source = poses[p]!;
    for (let i = 0; i < BONE_COUNT * 3; i++) out.rotations[i] = out.rotations[i]! + source.rotations[i]! * w;
    out.hipsOffsetY += source.hipsOffsetY * w;
  }
  return out;
}

/**
 * Lowest point of both soles relative to the ground (y = 0) for a pose: the
 * ankle joint minus the foot height, plus the toe tip when the foot tilts.
 */
export function lowestSole(offsets: Float32Array, dims: RigDimensions, pose: Pose): number {
  const world = solvePose(offsets, pose);
  let lowest = Infinity;
  for (const foot of [BONE['foot.L'], BONE['foot.R']]) {
    const r = world.rotations.subarray(foot * 9, foot * 9 + 9);
    const p = world.positions;
    // Heel and toe on the sole, in the foot's local frame.
    for (const z of [-0.25 * dims.footLength, 0.75 * dims.footLength]) {
      const y = p[foot * 3 + 1]! + -dims.footHeight * r[4]! + z * r[7]!;
      lowest = Math.min(lowest, y);
    }
  }
  return lowest;
}

/** Scratch poses for `animate`, one per locomotion state. */
export class PoseBuffers {
  readonly states = LOCOMOTION_STATES.map(() => createPose());
  readonly weights = new Array<number>(LOCOMOTION_STATES.length).fill(0);
}

/**
 * Pose for the current locomotion state: evaluates every state with a weight,
 * blends them and, while on the ground, lowers or raises the hips so that the
 * lowest sole touches the ground (bent knees then really crouch).
 */
export function animate(
  locomotion: Locomotion,
  offsets: Float32Array,
  dims: RigDimensions,
  buffers: PoseBuffers,
  out: Pose,
): Pose {
  const [idle, walk, run, jump, fall, land] = buffers.states as [Pose, Pose, Pose, Pose, Pose, Pose];
  const w = locomotion.weights;
  for (let i = 0; i < w.length; i++) buffers.weights[i] = w[i]!;
  if (w[0]! > 0) idlePose(idle, locomotion.time);
  if (w[1]! > 0) walkPose(walk, locomotion.phase);
  if (w[2]! > 0) runPose(run, locomotion.phase);
  if (w[3]! > 0) jumpPose(jump);
  if (w[4]! > 0) fallPose(fall, locomotion.time);
  if (w[5]! > 0) landPose(land);
  blendPoses(out, buffers.states, buffers.weights);
  const grounding = 1 - locomotion.airWeight;
  if (grounding > 0) out.hipsOffsetY = -lowestSole(offsets, dims, out) * grounding;
  return out;
}
