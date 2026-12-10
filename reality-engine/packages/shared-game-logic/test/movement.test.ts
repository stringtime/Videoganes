import { describe, expect, it } from 'vitest';
import {
  CoreEngine,
  PreviousTransformC,
  TransformC,
  createTransformSnapshotSystem,
  vec3,
  type Transform,
} from '@reality/engine-core';
import {
  CharacterBodyC,
  CharacterMotorC,
  DEFAULT_MOTOR,
  MoveIntentC,
  StaticBoxC,
  createCharacterMovementSystem,
  emptyIntent,
  intentToWorldDirection,
  resolveCircleBox,
  separateCharacters,
  stepCharacter,
  type CharacterBody,
  type MovementEnvironment,
} from '../src/index.js';

const flatEnv = (obstacles: MovementEnvironment['obstacles'] = []): MovementEnvironment => ({
  gravity: 20,
  groundHeight: () => 0,
  bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
  obstacles,
});

const newTransform = (): Transform => ({ position: vec3(), yaw: 0 });
const newBody = (): CharacterBody => ({ velocity: vec3(), radius: 0.4, grounded: true });

function simulate(seconds: number, intent = emptyIntent(), env = flatEnv()) {
  const t = newTransform();
  const b = newBody();
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds / dt); i++) stepCharacter(t, b, DEFAULT_MOTOR, intent, env, dt);
  return { t, b };
}

describe('intentToWorldDirection', () => {
  it('maps forward to +Z at yaw 0 and to +X at yaw PI/2', () => {
    const f0 = intentToWorldDirection({ ...emptyIntent(), moveZ: 1 });
    expect(f0.x).toBeCloseTo(0);
    expect(f0.z).toBeCloseTo(1);
    const f90 = intentToWorldDirection({ ...emptyIntent(), moveZ: 1, referenceYaw: Math.PI / 2 });
    expect(f90.x).toBeCloseTo(1);
    expect(f90.z).toBeCloseTo(0);
  });

  it('maps strafe right to +X at yaw 0', () => {
    const r = intentToWorldDirection({ ...emptyIntent(), moveX: 1 });
    expect(r.x).toBeCloseTo(1);
    expect(r.z).toBeCloseTo(0);
  });

  it('normalizes diagonal input', () => {
    const d = intentToWorldDirection({ ...emptyIntent(), moveX: 1, moveZ: 1 });
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1);
  });
});

describe('stepCharacter', () => {
  it('reaches but never exceeds walk speed', () => {
    const { t, b } = simulate(2, { ...emptyIntent(), moveZ: 1 });
    expect(Math.hypot(b.velocity.x, b.velocity.z)).toBeCloseTo(DEFAULT_MOTOR.walkSpeed);
    // ~2 s at 4.5 m/s minus a short acceleration phase
    expect(t.position.z).toBeGreaterThan(8.5);
    expect(t.position.z).toBeLessThan(9.0);
  });

  it('runs faster than it walks', () => {
    const walk = simulate(1, { ...emptyIntent(), moveZ: 1 });
    const run = simulate(1, { ...emptyIntent(), moveZ: 1, run: true });
    expect(run.t.position.z).toBeGreaterThan(walk.t.position.z * 1.5);
  });

  it('comes to rest without input', () => {
    const t = newTransform();
    const b = newBody();
    b.velocity.x = 5;
    for (let i = 0; i < 60; i++) stepCharacter(t, b, DEFAULT_MOTOR, emptyIntent(), flatEnv(), 1 / 60);
    expect(b.velocity.x).toBe(0);
  });

  it('jumps and lands back on the ground', () => {
    const t = newTransform();
    const b = newBody();
    const env = flatEnv();
    stepCharacter(t, b, DEFAULT_MOTOR, { ...emptyIntent(), jump: true }, env, 1 / 60);
    expect(b.grounded).toBe(false);
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      stepCharacter(t, b, DEFAULT_MOTOR, emptyIntent(), env, 1 / 60);
      peak = Math.max(peak, t.position.y);
    }
    // v²/2g = 6.5²/40 ≈ 1.06 m
    expect(peak).toBeGreaterThan(0.95);
    expect(peak).toBeLessThan(1.1);
    expect(t.position.y).toBe(0);
    expect(b.grounded).toBe(true);
  });

  it('cannot jump while airborne', () => {
    const t = newTransform();
    const b = newBody();
    b.grounded = false;
    t.position.y = 5;
    stepCharacter(t, b, DEFAULT_MOTOR, { ...emptyIntent(), jump: true }, flatEnv(), 1 / 60);
    expect(b.velocity.y).toBeLessThan(0);
  });

  it('stays inside world bounds', () => {
    const { t } = simulate(30, { ...emptyIntent(), moveX: 1, run: true });
    expect(t.position.x).toBeCloseTo(50 - 0.4);
  });

  it('is blocked by static boxes', () => {
    const wall = { min: vec3(-5, 0, 3), max: vec3(5, 3, 4) };
    const { t } = simulate(3, { ...emptyIntent(), moveZ: 1 }, flatEnv([wall]));
    expect(t.position.z).toBeLessThanOrEqual(3 - 0.4 + 1e-9);
  });

  it('turns toward the movement direction', () => {
    const { t } = simulate(1, { ...emptyIntent(), moveX: 1 });
    expect(t.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('is deterministic', () => {
    const intent = { ...emptyIntent(), moveX: 0.3, moveZ: 1, run: true, referenceYaw: 0.7 };
    const a = simulate(5, intent);
    const b = simulate(5, intent);
    expect(a.t).toEqual(b.t);
    expect(a.b).toEqual(b.b);
  });
});

describe('resolveCircleBox', () => {
  const box = { min: vec3(0, 0, 0), max: vec3(2, 2, 2) };

  it('pushes a circle out of a box edge', () => {
    const p = vec3(-0.2, 0, 1);
    expect(resolveCircleBox(p, 0.5, box)).toBe(true);
    expect(p.x).toBeCloseTo(-0.5);
  });

  it('pushes a center that is inside the box out along the shortest axis', () => {
    const p = vec3(1.9, 0, 1);
    resolveCircleBox(p, 0.5, box);
    expect(p.x).toBeCloseTo(2.5);
  });

  it('ignores characters standing above the box', () => {
    const p = vec3(1, 2.5, 1);
    expect(resolveCircleBox(p, 0.5, box)).toBe(false);
  });
});

describe('movement systems', () => {
  it('moves entities through the CoreEngine and keeps previous transforms', () => {
    const core = new CoreEngine({ stepSeconds: 1 / 60 });
    core
      .addFixedSystem(createTransformSnapshotSystem())
      .addFixedSystem(
        createCharacterMovementSystem({
          gravity: 20,
          groundHeight: () => 0,
          bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 },
        }),
      );
    const w = core.world;
    const e = w.createEntity();
    w.add(e, TransformC, newTransform());
    w.add(e, PreviousTransformC, newTransform());
    w.add(e, CharacterBodyC, newBody());
    w.add(e, CharacterMotorC, { ...DEFAULT_MOTOR });
    const intent = w.add(e, MoveIntentC, { ...emptyIntent(), moveZ: 1, jump: true });
    const obstacle = w.createEntity();
    w.add(obstacle, StaticBoxC, { min: vec3(-1, 0, 5), max: vec3(1, 2, 6) });

    core.advance(1 / 60);
    expect(intent.jump).toBe(false); // consumed
    core.advance(1);
    const now = w.require(e, TransformC).position;
    const prev = w.require(e, PreviousTransformC).position;
    expect(now.z).toBeGreaterThan(prev.z);
    core.advance(5);
    expect(w.require(e, TransformC).position.z).toBeLessThanOrEqual(5 - 0.4 + 1e-9);
  });
});

describe('stepCharacter on sloped ground', () => {
  // Ground rises 0.5 m per meter toward +Z (≈ 27°), falls toward -Z.
  const slopeEnv = (): MovementEnvironment => ({ ...flatEnv(), groundHeight: (_x, z) => 0.5 * z });
  const dt = 1 / 60;

  it('walks uphill and downhill while staying on the ground every step', () => {
    for (const moveZ of [1, -1]) {
      const t = newTransform();
      const b = newBody();
      const intent = { ...emptyIntent(), moveZ, run: true };
      for (let i = 0; i < 120; i++) {
        stepCharacter(t, b, DEFAULT_MOTOR, intent, slopeEnv(), dt);
        expect(b.grounded).toBe(true);
        expect(t.position.y).toBeCloseTo(0.5 * t.position.z, 9);
      }
      expect(Math.abs(t.position.z)).toBeGreaterThan(10);
    }
  });

  it('still jumps on a slope and lands on it', () => {
    const t = newTransform();
    const b = newBody();
    const env = slopeEnv();
    stepCharacter(t, b, DEFAULT_MOTOR, { ...emptyIntent(), jump: true, moveZ: -1 }, env, dt);
    expect(b.grounded).toBe(false);
    let airborneSteps = 0;
    for (let i = 0; i < 120 && !b.grounded; i++) {
      stepCharacter(t, b, DEFAULT_MOTOR, { ...emptyIntent(), moveZ: -1 }, env, dt);
      airborneSteps++;
    }
    expect(airborneSteps).toBeGreaterThan(20);
    expect(b.grounded).toBe(true);
    expect(t.position.y).toBeCloseTo(0.5 * t.position.z, 9);
  });

  it('falls freely from a drop larger than the ground snap', () => {
    // Cliff: 2 m lower for z < -1.
    const env: MovementEnvironment = { ...flatEnv(), groundHeight: (_x, z) => (z < -1 ? -2 : 0) };
    const t = newTransform();
    const b = newBody();
    let sawAirborne = false;
    for (let i = 0; i < 90; i++) {
      stepCharacter(t, b, DEFAULT_MOTOR, { ...emptyIntent(), moveZ: -1 }, env, dt);
      if (!b.grounded) sawAirborne = true;
    }
    expect(sawAirborne).toBe(true);
    expect(b.grounded).toBe(true);
    expect(t.position.y).toBe(-2);
  });
});

describe('separateCharacters', () => {
  it('pushes overlapping characters apart by their shares, leaves distant ones alone', () => {
    const a = vec3(0, 0, 0);
    const b = vec3(0.5, 0, 0);
    expect(separateCharacters(a, 0.4, b, 0.35, 0.5)).toBe(true);
    expect(b.x - a.x).toBeCloseTo(0.75, 9);
    expect(a.x).toBeCloseTo(-0.125, 9);
    const c = vec3(0, 0, 0);
    const d = vec3(0, 0, 0.5);
    separateCharacters(c, 0.4, d, 0.35, 0);
    expect(c.z).toBe(0); // all of the push went to d
    expect(d.z).toBeCloseTo(0.75, 9);
    expect(separateCharacters(vec3(0, 0, 0), 0.4, vec3(2, 0, 0), 0.35)).toBe(false);
    expect(separateCharacters(vec3(0, 0, 0), 0.4, vec3(0.1, 3, 0), 0.35)).toBe(false); // one stands far above
    const e = vec3(1, 0, 1);
    const f = vec3(1, 0, 1);
    separateCharacters(e, 0.4, f, 0.4);
    expect(e.x - f.x).toBeCloseTo(0.8, 9);
  });
});
