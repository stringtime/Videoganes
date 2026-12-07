import { defineComponent } from '../ecs/World.js';
import { copyVec3, vec3, type Vec3 } from '../math/Vec3.js';
import type { System } from '../CoreEngine.js';

/**
 * Authoritative position and heading of an entity.
 * Yaw is in radians; yaw 0 faces +Z, positive yaw turns toward +X
 * (matches Babylon.js' left-handed, Y-up convention).
 */
export interface Transform {
  position: Vec3;
  yaw: number;
}

/** Copy of Transform at the start of the latest fixed step (for render interpolation). */
export type PreviousTransform = Transform;

export const TransformC = defineComponent<Transform>('Transform');
export const PreviousTransformC = defineComponent<PreviousTransform>('PreviousTransform');

export const createTransform = (x = 0, y = 0, z = 0, yaw = 0): Transform => ({
  position: vec3(x, y, z),
  yaw,
});

/**
 * Stores the pre-step transform so renderers can interpolate between steps.
 * Register it as the first fixed system.
 */
export function createTransformSnapshotSystem(): System {
  return {
    name: 'transform-snapshot',
    update: ({ world }) => {
      for (const [, current, previous] of world.query(TransformC, PreviousTransformC)) {
        copyVec3(previous.position, current.position);
        previous.yaw = current.yaw;
      }
    },
  };
}
