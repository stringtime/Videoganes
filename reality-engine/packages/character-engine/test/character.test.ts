import { describe, expect, it } from 'vitest';
import {
  BONE,
  BONE_COUNT,
  BONE_PARENT,
  DNA_LIMITS,
  Locomotion,
  PoseBuffers,
  animate,
  buildBodyGeometry,
  createPose,
  defaultLocomotionOptions,
  dnaFromSeed,
  eulerMatrix,
  idlePose,
  lowestSole,
  parseDna,
  restOffsets,
  rigDimensions,
  runPose,
  solvePose,
  walkPose,
  type LocomotionInput,
} from '../src/index.js';

const dna = dnaFromSeed(42);
const dims = rigDimensions(dna);
const offsets = restOffsets(dims);
const joint = (world: ReturnType<typeof solvePose>, bone: number): [number, number, number] => [
  world.positions[bone * 3]!,
  world.positions[bone * 3 + 1]!,
  world.positions[bone * 3 + 2]!,
];

describe('Character DNA', () => {
  it('is deterministic per seed, varied across seeds and within the limits', () => {
    expect(dnaFromSeed(42)).toEqual(dna);
    const many = Array.from({ length: 60 }, (_, i) => dnaFromSeed(i));
    expect(new Set(many.map((d) => d.height)).size).toBeGreaterThan(40);
    expect(new Set(many.map((d) => d.shirt)).size).toBeGreaterThan(4);
    expect(new Set(many.map((d) => d.hairStyle))).toEqual(new Set(['short', 'long', 'bald']));
    for (const d of many) {
      for (const key of ['height', 'build', 'headScale', 'legRatio'] as const) {
        expect(d[key]).toBeGreaterThanOrEqual(DNA_LIMITS[key][0]);
        expect(d[key]).toBeLessThanOrEqual(DNA_LIMITS[key][1]);
      }
    }
  });

  it('parses its own JSON, clamps numbers, drops unknown fields and rejects bad values', () => {
    expect(parseDna(JSON.parse(JSON.stringify(dna)))).toEqual(dna);
    const tall = parseDna({ ...dna, height: 9, extra: 'ignored' });
    expect(tall.height).toBe(DNA_LIMITS.height[1]);
    expect('extra' in tall).toBe(false);
    expect(() => parseDna({ ...dna, shirt: 'red' })).toThrow(/shirt/);
    expect(() => parseDna({ ...dna, hairStyle: 'mohawk' })).toThrow(/hairStyle/);
    expect(() => parseDna({ ...dna, build: Number.NaN })).toThrow(/build/);
    expect(() => parseDna({ ...dna, version: 2 })).toThrow(/version/);
    expect(() => parseDna(null)).toThrow();
  });
});

describe('rig', () => {
  it('parents come before children; rest pose stands on the ground and reaches the DNA height', () => {
    BONE_PARENT.forEach((p, i) => expect(p).toBeLessThan(i));
    const rest = solvePose(offsets, createPose());
    expect(lowestSole(offsets, dims, createPose())).toBeCloseTo(0, 6);
    expect(joint(rest, BONE.head)[1] + dims.head).toBeCloseTo(dims.height, 6);
    expect(dims.height).toBeCloseTo(dna.height, 2);
    // Left limbs at −X, right at +X.
    expect(joint(rest, BONE['hand.L'])[0]).toBeLessThan(0);
    expect(joint(rest, BONE['foot.R'])[0]).toBeGreaterThan(0);
    // Hands hang around mid-thigh.
    const hand = joint(rest, BONE['hand.L'])[1] - dims.hand;
    expect(hand / dims.height).toBeGreaterThan(0.3);
    expect(hand / dims.height).toBeLessThan(0.45);
  });

  it('euler matrices are rotations; the sign guide holds', () => {
    const m = eulerMatrix(0.3, -0.7, 1.1);
    for (let r = 0; r < 3; r++) {
      expect(Math.hypot(m[r * 3]!, m[r * 3 + 1]!, m[r * 3 + 2]!)).toBeCloseTo(1, 12);
    }
    const pose = createPose();
    pose.rotations[BONE['upperLeg.L'] * 3] = -0.5; // forward
    pose.rotations[BONE['upperLeg.R'] * 3] = 0.5; // backward
    pose.rotations[BONE['upperArm.R'] * 3 + 2] = 0.8; // spread to the right
    const world = solvePose(offsets, pose);
    expect(joint(world, BONE['foot.L'])[2]).toBeGreaterThan(0.2);
    expect(joint(world, BONE['foot.R'])[2]).toBeLessThan(-0.2);
    expect(joint(world, BONE['hand.R'])[0]).toBeGreaterThan(joint(world, BONE['upperArm.R'])[0] + 0.2);
  });
});

describe('locomotion state machine', () => {
  const run = (loco: Locomotion, input: LocomotionInput, seconds: number, dt = 1 / 60): void => {
    for (let t = 0; t < seconds; t += dt) loco.update(input, dt);
  };
  const ground = (speed: number): LocomotionInput => ({ speed, verticalSpeed: 0, grounded: true });

  it('idle, walk and run by speed; weights always sum to 1', () => {
    const loco = new Locomotion(defaultLocomotionOptions(dims.hipHeight));
    expect(loco.state).toBe('idle');
    run(loco, ground(4.5), 0.5);
    expect(loco.state).toBe('walk');
    expect(loco.weight('walk')).toBeCloseTo(1, 6);
    run(loco, ground(6.25), 0.5);
    expect(loco.weight('walk')).toBeCloseTo(0.5, 2);
    expect(loco.weight('run')).toBeCloseTo(0.5, 2);
    run(loco, ground(8), 0.5);
    expect(loco.state).toBe('run');
    run(loco, ground(0), 0.5);
    expect(loco.state).toBe('idle');
    const sum = Array.from(loco.weights).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 6);
  });

  it('cross-fades instead of popping', () => {
    const loco = new Locomotion(defaultLocomotionOptions(dims.hipHeight));
    loco.update(ground(4.5), 1 / 60);
    expect(loco.weight('walk')).toBeLessThan(0.2);
    expect(loco.weight('idle')).toBeGreaterThan(0.8);
  });

  it('gait phase advances by distance over stride length', () => {
    const options = defaultLocomotionOptions(dims.hipHeight);
    const loco = new Locomotion(options);
    run(loco, ground(4.5), 0.5);
    const start = loco.phase;
    loco.update(ground(4.5), 0.1);
    expect((loco.phase - start + 1) % 1).toBeCloseTo((4.5 * 0.1) / options.walkStride, 6);
  });

  it('jump → fall → land → idle; a short drop off a step does not count as a fall', () => {
    const loco = new Locomotion(defaultLocomotionOptions(dims.hipHeight));
    run(loco, { speed: 0, verticalSpeed: 6, grounded: false }, 0.3);
    expect(loco.state).toBe('jump');
    expect(loco.airWeight).toBeCloseTo(1, 6);
    run(loco, { speed: 0, verticalSpeed: -4, grounded: false }, 0.3);
    expect(loco.state).toBe('fall');
    run(loco, ground(0), 0.12);
    expect(loco.state).toBe('land');
    run(loco, ground(0), 0.6);
    expect(loco.state).toBe('idle');

    const step = new Locomotion(defaultLocomotionOptions(dims.hipHeight));
    run(step, ground(4.5), 0.5);
    run(step, { speed: 4.5, verticalSpeed: -1.5, grounded: false }, 0.08);
    run(step, ground(4.5), 0.1);
    expect(step.weight('fall')).toBe(0);
    expect(step.weight('land')).toBe(0);
    expect(step.state).toBe('walk');
  });
});

describe('poses', () => {
  it('walk: the left foot is ahead at phase 0.25, the right at 0.75; swinging knees bend backward', () => {
    const quarter = solvePose(offsets, walkPose(createPose(), 0.25));
    expect(joint(quarter, BONE['foot.L'])[2]).toBeGreaterThan(joint(quarter, BONE['foot.R'])[2] + 0.4);
    const threeQuarters = solvePose(offsets, walkPose(createPose(), 0.75));
    expect(joint(threeQuarters, BONE['foot.R'])[2]).toBeGreaterThan(joint(threeQuarters, BONE['foot.L'])[2] + 0.4);
    // Phase 0: the left leg swings forward, its knee is bent – the ankle lies behind the hip-knee line.
    const swing = solvePose(offsets, walkPose(createPose(), 0));
    const hip = joint(swing, BONE['upperLeg.L']);
    const knee = joint(swing, BONE['lowerLeg.L']);
    const ankle = joint(swing, BONE['foot.L']);
    const straight = knee[2] + ((knee[2] - hip[2]) / (hip[1] - knee[1])) * (knee[1] - ankle[1]);
    expect(ankle[2]).toBeLessThan(straight - 0.1);
  });

  it('run: elbows bent forward, torso leaning forward', () => {
    const world = solvePose(offsets, runPose(createPose(), 0));
    const elbow = joint(world, BONE['lowerArm.R']);
    const wrist = joint(world, BONE['hand.R']);
    expect(wrist[2]).toBeGreaterThan(elbow[2] + 0.1);
    expect(joint(world, BONE.neck)[2]).toBeGreaterThan(joint(world, BONE.spine)[2] + 0.05);
  });

  it('animate keeps the lowest sole on the ground while grounded, not in the air', () => {
    const loco = new Locomotion(defaultLocomotionOptions(dims.hipHeight));
    const buffers = new PoseBuffers();
    const pose = createPose();
    for (let i = 0; i < 90; i++) {
      loco.update({ speed: 8, verticalSpeed: 0, grounded: true }, 1 / 60);
      animate(loco, offsets, dims, buffers, pose);
      expect(lowestSole(offsets, dims, pose)).toBeCloseTo(0, 6);
    }
    // Running with bent knees: the hips are lower than standing.
    expect(pose.hipsOffsetY).toBeLessThan(0);
    for (let i = 0; i < 30; i++) {
      loco.update({ speed: 0, verticalSpeed: 5, grounded: false }, 1 / 60);
      animate(loco, offsets, dims, buffers, pose);
    }
    expect(pose.hipsOffsetY).toBeCloseTo(0, 6);
  });

  it('idle breathes (changes over time) but stays upright', () => {
    const a = idlePose(createPose(), 0);
    const b = idlePose(createPose(), 1);
    expect(a.rotations).not.toEqual(b.rotations);
    for (const value of b.rotations) expect(Math.abs(value)).toBeLessThan(0.15);
  });
});

describe('body geometry', () => {
  it('smooth skin with blended two-bone weights, wound for Babylon, standing in the rig', () => {
    for (const seed of [1, 2, 3, 42, 7, 11]) {
      const d = dnaFromSeed(seed);
      const g = buildBodyGeometry(d);
      const vertices = g.positions.length / 3;
      expect(g.indices.length % 3).toBe(0);
      expect(g.normals.length).toBe(g.positions.length);
      expect(g.colors.length).toBe(vertices * 4);
      for (let i = 0; i < g.indices.length; i++) expect(g.indices[i]).toBeLessThan(vertices);
      for (let v = 0; v < vertices; v++) {
        for (let k = 0; k < 4; k++) {
          expect(g.boneIndices[v * 4 + k]).toBeGreaterThanOrEqual(0);
          expect(g.boneIndices[v * 4 + k]).toBeLessThan(BONE_COUNT);
          expect(g.boneWeights[v * 4 + k]).toBeGreaterThanOrEqual(0);
        }
        const sum = g.boneWeights[v * 4]! + g.boneWeights[v * 4 + 1]! + g.boneWeights[v * 4 + 2]! + g.boneWeights[v * 4 + 3]!;
        expect(sum).toBeCloseTo(1, 6);
        const n = Math.hypot(g.normals[v * 3]!, g.normals[v * 3 + 1]!, g.normals[v * 3 + 2]!);
        expect(n).toBeCloseTo(1, 4);
      }
      // Some vertices really are shared by two bones (knees, elbows, hips, shoulders).
      let blended = 0;
      for (let v = 0; v < vertices; v++) if (g.boneWeights[v * 4]! < 1) blended++;
      expect(blended).toBeGreaterThan(100);
      // Winding: (p1 − p0) × (p2 − p0) points against the (smooth) surface normal.
      let wrong = 0;
      const tris = g.indices.length / 3;
      for (let t = 0; t < g.indices.length; t += 3) {
        const [a, b, c] = [g.indices[t]!, g.indices[t + 1]!, g.indices[t + 2]!];
        const p = (i: number): number[] => [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!];
        const [p0, p1, p2] = [p(a), p(b), p(c)];
        const u = [p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!];
        const w = [p2[0]! - p0[0]!, p2[1]! - p0[1]!, p2[2]! - p0[2]!];
        const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
        let dotSum = 0;
        for (const i of [a, b, c]) dotSum += n[0]! * g.normals[i * 3]! + n[1]! * g.normals[i * 3 + 1]! + n[2]! * g.normals[i * 3 + 2]!;
        if (dotSum >= 0) wrong++;
      }
      // A few cap triangles under the chin (hidden inside the neck) disagree with their averaged normals.
      expect(wrong / tris).toBeLessThan(0.005);
      let minY = Infinity;
      let maxY = -Infinity;
      for (let v = 0; v < vertices; v++) {
        minY = Math.min(minY, g.positions[v * 3 + 1]!);
        maxY = Math.max(maxY, g.positions[v * 3 + 1]!);
      }
      expect(minY).toBeCloseTo(0, 3);
      expect(maxY).toBeGreaterThan(g.dimensions.height * 0.97);
      expect(maxY).toBeLessThan(g.dimensions.height * 1.05);
    }
    // Hair adds geometry: bald < short < long (same DNA apart from the hair style).
    const base = dnaFromSeed(1);
    const n = (hairStyle: typeof base.hairStyle): number => buildBodyGeometry({ ...base, hairStyle }).positions.length / 3;
    expect(n('bald')).toBeLessThan(n('short'));
    expect(n('short')).toBeLessThanOrEqual(n('long'));
  });

  it('is deterministic', () => {
    const a = buildBodyGeometry(dnaFromSeed(5));
    const b = buildBodyGeometry(dnaFromSeed(5));
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.indices)).toEqual(Array.from(b.indices));
  });
});
