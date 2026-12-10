import { TransformNode, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import { RenderNodeC, type RenderQuality } from '@reality/web-runtime';
import { PreviousTransformC, TransformC, createTransform, type Entity, type World } from '@reality/engine-core';
import { dnaFromSeed } from '@reality/character-engine';
import type { NpcProfile } from '@reality/npc-intelligence';
import type { VillagerSim } from '@reality/test-world';
import { CharacterView } from './character.js';

/** What a villager does in this frame: drives visibility and the walk animation. */
export interface VillagerMotion {
  visible: boolean;
  /** Horizontal speed (m/s). */
  speed: number;
  verticalSpeed: number;
  grounded: boolean;
}

interface Npc {
  entity: Entity;
  node: TransformNode;
  view: CharacterView;
  motion: VillagerMotion;
}

/**
 * The villagers as the player sees them: per NPC an entity with a
 * transform (drawn interpolated like the player) and a `CharacterView`.
 * Who moves them is up to the caller: the local `VillagerSim` in single
 * player (`copyFromSim` after each fixed step), the server's state in
 * multiplayer (`setPose` every frame).
 */
export class Villagers {
  private readonly npcs: Npc[];

  constructor(
    scene: Scene,
    private readonly world: World,
    profiles: readonly Pick<NpcProfile, 'id' | 'dnaSeed'>[],
    material: PBRMaterial,
    renderQuality: RenderQuality,
  ) {
    this.npcs = profiles.map((profile) => {
      const node = new TransformNode(`npc-${profile.id}`, scene);
      const view = new CharacterView(scene, dnaFromSeed(profile.dnaSeed), `npc-${profile.id}`, material, {
        // Stride for an everyday pace: about 1.8 steps per second at 1.5 m/s.
        walkStride: 0.85,
      });
      view.root.parent = node;
      renderQuality.addShadowCaster(view.mesh);
      const entity = world.createEntity();
      world.add(entity, TransformC, createTransform(0, 0, 0, 0));
      world.add(entity, PreviousTransformC, createTransform(0, 0, 0, 0));
      world.add(entity, RenderNodeC, node);
      node.setEnabled(false);
      return { entity, node, view, motion: { visible: false, speed: 0, verticalSpeed: 0, grounded: true } };
    });
  }

  get count(): number {
    return this.npcs.length;
  }

  /**
   * Set villager `i`'s pose and motion. `snap`: also as the previous pose
   * (no interpolation between fixed steps; for poses set every frame).
   */
  setPose(i: number, x: number, y: number, z: number, yaw: number, motion: VillagerMotion, snap: boolean): void {
    const npc = this.npcs[i];
    if (!npc) return;
    const t = this.world.require(npc.entity, TransformC);
    t.position.x = x;
    t.position.y = y;
    t.position.z = z;
    t.yaw = yaw;
    if (snap) {
      const prev = this.world.require(npc.entity, PreviousTransformC);
      prev.position.x = x;
      prev.position.y = y;
      prev.position.z = z;
      prev.yaw = yaw;
    }
    npc.motion = motion;
  }

  /** Fixed step (single player): take over the simulated villagers. `snap` for the first pose. */
  copyFromSim(sim: VillagerSim, snap = false): void {
    sim.npcs.forEach((n, i) => {
      const p = n.transform.position;
      const v = n.body.velocity;
      this.setPose(i, p.x, p.y, p.z, n.transform.yaw, {
        visible: n.brain.visible,
        speed: Math.hypot(v.x, v.z),
        verticalSpeed: v.y,
        grounded: n.body.grounded,
      }, snap);
    });
  }

  /** Drawn pose of villager `i` (current fixed-step transform) and whether it is outside. */
  poseOf(i: number): { x: number; y: number; z: number; visible: boolean } {
    const npc = this.npcs[i]!;
    const p = this.world.require(npc.entity, TransformC).position;
    return { x: p.x, y: p.y, z: p.z, visible: npc.motion.visible };
  }

  /** Frame step: visibility and animation. */
  update(dt: number): void {
    for (const npc of this.npcs) {
      const { visible } = npc.motion;
      if (npc.node.isEnabled() !== visible) npc.node.setEnabled(visible);
      if (!visible) continue;
      npc.view.update(npc.motion, dt);
    }
  }

  dispose(): void {
    for (const npc of this.npcs) {
      npc.view.dispose();
      npc.node.dispose();
      this.world.destroyEntity(npc.entity);
    }
  }
}
