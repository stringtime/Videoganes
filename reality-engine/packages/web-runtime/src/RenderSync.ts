import type { TransformNode } from '@babylonjs/core';
import {
  PreviousTransformC,
  TransformC,
  defineComponent,
  lerpAngle,
  type System,
} from '@reality/engine-core';

/** Links an entity to the Babylon node that visualizes it (client only). */
export const RenderNodeC = defineComponent<TransformNode>('RenderNode');

/**
 * Frame system: copies simulation transforms to render nodes, interpolating
 * between the previous and current fixed step for smooth motion at any refresh rate.
 */
export function createRenderSyncSystem(): System {
  return {
    name: 'render-sync',
    update: ({ world, alpha }) => {
      for (const [entity, transform, node] of world.query(TransformC, RenderNodeC)) {
        const prev = world.get(entity, PreviousTransformC);
        const p = transform.position;
        if (prev) {
          const q = prev.position;
          node.position.set(q.x + (p.x - q.x) * alpha, q.y + (p.y - q.y) * alpha, q.z + (p.z - q.z) * alpha);
          node.rotation.y = lerpAngle(prev.yaw, transform.yaw, alpha);
        } else {
          node.position.set(p.x, p.y, p.z);
          node.rotation.y = transform.yaw;
        }
      }
    },
  };
}
