import { TransformNode, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import { RenderNodeC, type RenderQuality } from '@reality/web-runtime';
import { PreviousTransformC, TransformC, createTransform, type Entity, type World } from '@reality/engine-core';
import { dnaFromSeed } from '@reality/character-engine';
import type { RemotePlayer } from '../net/session.js';
import { CharacterView, lookSeed } from './character.js';

interface Avatar {
  entity: Entity;
  node: TransformNode;
  view: CharacterView;
  look: number;
}

/**
 * The other players: per remote player an entity and a `CharacterView` in
 * its look, posed every frame from its interpolated track (drawn a little
 * in the past, between two states the server sent).
 */
export class RemotePlayers {
  private readonly avatars = new Map<string, Avatar>();

  constructor(
    private readonly scene: Scene,
    private readonly world: World,
    private readonly material: PBRMaterial,
    private readonly renderQuality: RenderQuality,
  ) {}

  get count(): number {
    return this.avatars.size;
  }

  /** Create, rebuild (new look) and remove avatars to match `players`. */
  sync(players: ReadonlyMap<string, RemotePlayer>): void {
    for (const [id, avatar] of this.avatars) {
      const player = players.get(id);
      if (!player || player.look !== avatar.look) this.remove(id);
    }
    for (const player of players.values()) {
      if (this.avatars.has(player.id)) continue;
      const node = new TransformNode(`remote-${player.id}`, this.scene);
      const view = new CharacterView(this.scene, dnaFromSeed(lookSeed(player.look)), `remote-${player.id}`, this.material);
      view.root.parent = node;
      this.renderQuality.addShadowCaster(view.mesh);
      node.setEnabled(false); // until its first state is drawn
      const entity = this.world.createEntity();
      this.world.add(entity, TransformC, createTransform(0, 0, 0, 0));
      this.world.add(entity, PreviousTransformC, createTransform(0, 0, 0, 0));
      this.world.add(entity, RenderNodeC, node);
      this.avatars.set(player.id, { entity, node, view, look: player.look });
    }
  }

  /** Frame step, before render sync: pose every avatar at server time `renderTime`. */
  update(players: ReadonlyMap<string, RemotePlayer>, renderTime: number, dt: number): void {
    for (const [id, avatar] of this.avatars) {
      const sample = players.get(id)?.track.sample(renderTime);
      if (!sample) continue;
      if (!avatar.node.isEnabled()) avatar.node.setEnabled(true);
      for (const component of [TransformC, PreviousTransformC]) {
        const t = this.world.require(avatar.entity, component);
        t.position.x = sample.x;
        t.position.y = sample.y;
        t.position.z = sample.z;
        t.yaw = sample.yaw;
      }
      avatar.view.update({ speed: sample.speed, verticalSpeed: sample.vy, grounded: sample.grounded }, dt);
    }
  }

  /** Drawn positions (for diagnostics and tests). */
  positions(): { id: string; x: number; y: number; z: number; look: number }[] {
    return [...this.avatars].map(([id, a]) => {
      const p = this.world.require(a.entity, TransformC).position;
      return { id, x: p.x, y: p.y, z: p.z, look: a.look };
    });
  }

  dispose(): void {
    for (const id of [...this.avatars.keys()]) this.remove(id);
  }

  private remove(id: string): void {
    const avatar = this.avatars.get(id);
    if (!avatar) return;
    avatar.view.dispose();
    avatar.node.dispose();
    this.world.destroyEntity(avatar.entity);
    this.avatars.delete(id);
  }
}
