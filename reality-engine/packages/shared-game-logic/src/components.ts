import { defineComponent, type Vec3 } from '@reality/engine-core';

export interface CharacterBody {
  velocity: Vec3;
  /** Collision radius on the XZ plane (meters). */
  radius: number;
  grounded: boolean;
}

export interface CharacterMotor {
  walkSpeed: number;
  runSpeed: number;
  jumpSpeed: number;
  /** Horizontal acceleration toward the desired velocity (m/s²). */
  acceleration: number;
  /** Fraction of acceleration available while airborne (0..1). */
  airControl: number;
  /** Max turn rate toward the movement direction (rad/s). */
  turnSpeed: number;
  /**
   * Max drop (m) per step that still keeps a grounded character on the ground
   * when walking downhill, instead of becoming airborne for a few frames.
   */
  groundSnap: number;
}

/**
 * What a controller (local player, network input, NPC brain) wants this step.
 * moveX/moveZ are in the frame given by `referenceYaw` (camera yaw for players).
 */
export interface MoveIntent {
  moveX: number;
  moveZ: number;
  run: boolean;
  jump: boolean;
  referenceYaw: number;
}

/** Axis-aligned static obstacle used by the prototype collision resolver. */
export interface StaticBox {
  min: Vec3;
  max: Vec3;
}

export const CharacterBodyC = defineComponent<CharacterBody>('CharacterBody');
export const CharacterMotorC = defineComponent<CharacterMotor>('CharacterMotor');
export const MoveIntentC = defineComponent<MoveIntent>('MoveIntent');
export const StaticBoxC = defineComponent<StaticBox>('StaticBox');

export const DEFAULT_MOTOR: Readonly<CharacterMotor> = Object.freeze({
  walkSpeed: 4.5,
  runSpeed: 8,
  jumpSpeed: 6.5,
  acceleration: 40,
  airControl: 0.35,
  turnSpeed: 12,
  groundSnap: 0.5,
});

export const emptyIntent = (): MoveIntent => ({
  moveX: 0,
  moveZ: 0,
  run: false,
  jump: false,
  referenceYaw: 0,
});
