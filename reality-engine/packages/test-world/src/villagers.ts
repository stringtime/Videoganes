import { angleDelta, clamp, createTransform, vec3, type Transform, type Vec3 } from '@reality/engine-core';
import {
  DEFAULT_MOTOR,
  separateCharacters,
  stepCharacter,
  type CharacterBody,
  type CharacterMotor,
  type MovementEnvironment,
  type MoveIntent,
} from '@reality/shared-game-logic';
import { NpcBrain, type NpcProfile, type NpcState, type VillageNav } from '@reality/npc-intelligence';

/** Villagers walk at an everyday pace (the player's walk is a brisk 4.5 m/s). */
export const NPC_MOTOR: Readonly<CharacterMotor> = Object.freeze({
  ...DEFAULT_MOTOR,
  walkSpeed: 1.5,
  runSpeed: 3,
  turnSpeed: 5,
  acceleration: 8,
});
export const NPC_RADIUS = 0.35;
/** Turn rate toward the place's focus while standing (rad/s). */
const FACE_TURN_SPEED = 2.5;

export interface SimNpc {
  readonly brain: NpcBrain;
  readonly transform: Transform;
  readonly body: CharacterBody;
  readonly intent: MoveIntent;
}

export interface NpcInfo {
  id: string;
  name: string;
  role: string;
  state: NpcState;
  /** What the schedule says right now ("verkauft Brot"). */
  activity: string;
  /** Where ("am Markt"). */
  place: string;
  visible: boolean;
  x: number;
  y: number;
  z: number;
}

/** A character body for separation: position (mutated) and radius. */
export interface SeparationBody {
  p: Vec3;
  r: number;
}

/** Push every pair of overlapping bodies apart, half and half. */
export function separateAll(bodies: readonly SeparationBody[]): void {
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) separateCharacters(bodies[i]!.p, bodies[i]!.r, bodies[j]!.p, bodies[j]!.r);
  }
}

/**
 * The villagers without a renderer: per NPC a brain that follows the daily
 * schedule and a body moved by the same movement rules as the players
 * (collisions, ground, turning). Runs in the client (single player) and on
 * the server (multiplayer) alike. NPCs inside a house take no part in
 * collisions.
 */
export class VillagerSim {
  readonly npcs: readonly SimNpc[];

  constructor(nav: VillageNav, profiles: readonly NpcProfile[], hours: number, groundHeight: (x: number, z: number) => number) {
    this.npcs = profiles.map((profile) => {
      const brain = new NpcBrain(profile, nav);
      const start = brain.spawn(hours);
      return {
        brain,
        transform: createTransform(start.x, groundHeight(start.x, start.z), start.z, 0),
        body: { velocity: vec3(), radius: NPC_RADIUS, grounded: true },
        intent: { moveX: 0, moveZ: 0, run: false, jump: false, referenceYaw: 0 },
      };
    });
  }

  /** One fixed step: the brains steer, the movement rules move. */
  step(hours: number, env: Readonly<MovementEnvironment>, dt: number): void {
    for (const npc of this.npcs) {
      const t = npc.transform;
      const s = npc.brain.update(hours, t.position.x, t.position.z, dt);
      npc.intent.moveX = s.moveX;
      npc.intent.moveZ = s.moveZ;
      npc.intent.referenceYaw = 0; // world frame: moveX = +X, moveZ = +Z
      if (s.faceYaw !== null) {
        const maxTurn = FACE_TURN_SPEED * dt;
        t.yaw += clamp(angleDelta(t.yaw, s.faceYaw), -maxTurn, maxTurn);
        t.yaw = Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw));
      }
      stepCharacter(t, npc.body, NPC_MOTOR, npc.intent, env, dt);
    }
  }

  /** Bodies of the visible NPCs, for separation from each other and from players. */
  bodies(): SeparationBody[] {
    return this.npcs.filter((n) => n.brain.visible).map((n) => ({ p: n.transform.position, r: NPC_RADIUS }));
  }

  info(): NpcInfo[] {
    return this.npcs.map(({ brain, transform }) => ({
      id: brain.profile.id,
      name: brain.profile.name,
      role: brain.profile.role,
      state: brain.state,
      activity: brain.entry.activity,
      place: brain.place.label,
      visible: brain.visible,
      x: transform.position.x,
      y: transform.position.y,
      z: transform.position.z,
    }));
  }
}

/** The visible NPC closest to (x, z) within `maxDistance`, or null. */
export function nearestNpc(npcs: readonly NpcInfo[], x: number, z: number, maxDistance: number): NpcInfo | null {
  let best: NpcInfo | null = null;
  let bestD = maxDistance;
  for (const npc of npcs) {
    if (!npc.visible) continue;
    const d = Math.hypot(npc.x - x, npc.z - z);
    if (d <= bestD) {
      bestD = d;
      best = npc;
    }
  }
  return best;
}
