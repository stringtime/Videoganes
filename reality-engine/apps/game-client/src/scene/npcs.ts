import { TransformNode, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import { RenderNodeC, type RenderQuality } from '@reality/web-runtime';
import {
  PreviousTransformC,
  TransformC,
  angleDelta,
  clamp,
  createTransform,
  vec3,
  type Entity,
  type System,
  type Vec3,
  type World,
  type WorldClock,
} from '@reality/engine-core';
import {
  CharacterBodyC,
  CharacterMotorC,
  DEFAULT_MOTOR,
  MoveIntentC,
  separateCharacters,
} from '@reality/shared-game-logic';
import { dnaFromSeed } from '@reality/character-engine';
import { NpcBrain, type NpcProfile, type NpcState, type VillageNav } from '@reality/npc-intelligence';
import { CharacterView } from './character.js';

/** Villagers walk at an everyday pace (the player's walk is a brisk 4.5 m/s). */
const NPC_MOTOR = { ...DEFAULT_MOTOR, walkSpeed: 1.5, runSpeed: 3, turnSpeed: 5, acceleration: 8 };
const NPC_RADIUS = 0.35;
/** Turn rate toward the place's focus while standing (rad/s). */
const FACE_TURN_SPEED = 2.5;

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

interface Npc {
  brain: NpcBrain;
  entity: Entity;
  node: TransformNode;
  view: CharacterView;
}

/**
 * The villagers in the scene: per NPC an entity moved by the same movement
 * rules as the player (collisions, ground, turning), steered by its
 * `NpcBrain` in the fixed step, drawn as a `CharacterView`. NPCs inside a
 * house are hidden and take no part in collisions.
 */
export class Villagers {
  private readonly npcs: Npc[];

  constructor(
    scene: Scene,
    private readonly world: World,
    nav: VillageNav,
    profiles: readonly NpcProfile[],
    private readonly clock: WorldClock,
    groundHeight: (x: number, z: number) => number,
    material: PBRMaterial,
    renderQuality: RenderQuality,
  ) {
    this.npcs = profiles.map((profile) => {
      const brain = new NpcBrain(profile, nav);
      const start = brain.spawn(clock.hours);
      const y = groundHeight(start.x, start.z);
      const node = new TransformNode(`npc-${profile.id}`, scene);
      const view = new CharacterView(scene, dnaFromSeed(profile.dnaSeed), `npc-${profile.id}`, material, {
        // Stride for an everyday pace: about 1.8 steps per second at 1.5 m/s.
        walkStride: 0.85,
      });
      view.root.parent = node;
      renderQuality.addShadowCaster(view.mesh);
      const entity = world.createEntity();
      world.add(entity, TransformC, createTransform(start.x, y, start.z, 0));
      world.add(entity, PreviousTransformC, createTransform(start.x, y, start.z, 0));
      world.add(entity, CharacterBodyC, { velocity: vec3(), radius: NPC_RADIUS, grounded: true });
      world.add(entity, CharacterMotorC, { ...NPC_MOTOR });
      world.add(entity, MoveIntentC, { moveX: 0, moveZ: 0, run: false, jump: false, referenceYaw: 0 });
      world.add(entity, RenderNodeC, node);
      node.position.set(start.x, y, start.z);
      node.setEnabled(start.visible);
      return { brain, entity, node, view };
    });
  }

  get count(): number {
    return this.npcs.length;
  }

  /** Fixed step, before the movement system: the brains set each NPC's move intent. */
  brainSystem(): System {
    return {
      name: 'npc-brains',
      update: ({ dt }) => {
        for (const npc of this.npcs) {
          const t = this.world.require(npc.entity, TransformC);
          const intent = this.world.require(npc.entity, MoveIntentC);
          const s = npc.brain.update(this.clock.hours, t.position.x, t.position.z, dt);
          intent.moveX = s.moveX;
          intent.moveZ = s.moveZ;
          intent.referenceYaw = 0; // world frame: moveX = +X, moveZ = +Z
          if (s.faceYaw !== null) {
            const maxTurn = FACE_TURN_SPEED * dt;
            t.yaw += clamp(angleDelta(t.yaw, s.faceYaw), -maxTurn, maxTurn);
            t.yaw = Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw));
          }
        }
      },
    };
  }

  /**
   * Fixed step, after the movement system: characters do not walk through
   * each other. The player and visible NPCs share the push half and half.
   */
  separationSystem(player: Entity): System {
    return {
      name: 'character-separation',
      update: () => {
        const bodies: { p: Vec3; r: number }[] = [];
        const playerT = this.world.require(player, TransformC);
        bodies.push({ p: playerT.position, r: this.world.require(player, CharacterBodyC).radius });
        for (const npc of this.npcs) {
          if (!npc.brain.visible) continue;
          bodies.push({ p: this.world.require(npc.entity, TransformC).position, r: NPC_RADIUS });
        }
        for (let i = 0; i < bodies.length; i++) {
          for (let j = i + 1; j < bodies.length; j++) separateCharacters(bodies[i]!.p, bodies[i]!.r, bodies[j]!.p, bodies[j]!.r);
        }
      },
    };
  }

  /** Frame step: visibility and animation from what the simulation did. */
  update(dt: number): void {
    for (const npc of this.npcs) {
      const visible = npc.brain.visible;
      if (npc.node.isEnabled() !== visible) npc.node.setEnabled(visible);
      if (!visible) continue;
      const body = this.world.require(npc.entity, CharacterBodyC);
      npc.view.update({ speed: Math.hypot(body.velocity.x, body.velocity.z), verticalSpeed: body.velocity.y, grounded: body.grounded }, dt);
    }
  }

  info(): NpcInfo[] {
    return this.npcs.map(({ brain, entity }) => {
      const p = this.world.require(entity, TransformC).position;
      return {
        id: brain.profile.id,
        name: brain.profile.name,
        role: brain.profile.role,
        state: brain.state,
        activity: brain.entry.activity,
        place: brain.place.label,
        visible: brain.visible,
        x: p.x,
        y: p.y,
        z: p.z,
      };
    });
  }

  /** The visible NPC closest to (x, z) within `maxDistance`, or null. */
  nearest(x: number, z: number, maxDistance: number): NpcInfo | null {
    let best: NpcInfo | null = null;
    let bestD = maxDistance;
    for (const npc of this.info()) {
      if (!npc.visible) continue;
      const d = Math.hypot(npc.x - x, npc.z - z);
      if (d <= bestD) {
        bestD = d;
        best = npc;
      }
    }
    return best;
  }

  dispose(): void {
    for (const npc of this.npcs) {
      npc.view.dispose();
      npc.node.dispose();
      this.world.destroyEntity(npc.entity);
    }
  }
}
