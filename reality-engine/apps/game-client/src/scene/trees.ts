import { CreateCylinder, CreateIcoSphere, Matrix, type Mesh, type Scene } from '@reality/web-runtime/babylon';
import type { TreeInstance, TreeKind } from '@reality/world-engine';
import { pbr } from './materials.js';

/** Height of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HEIGHT = 3;
/** Half extent of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HALF = 0.25;

/**
 * Low-poly procedural tree parts with their base at y = 0. Each part is one
 * mesh drawn with thin instances, so the whole forest costs four draw calls
 * (plus shadow passes).
 */
function createParts(scene: Scene, kind: TreeKind): Mesh[] {
  const lift = (mesh: Mesh, y: number): Mesh => {
    mesh.bakeTransformIntoVertices(Matrix.Translation(0, y, 0));
    return mesh;
  };
  if (kind === 'conifer') {
    const trunk = lift(CreateCylinder('conifer-trunk', { height: 1.6, diameter: 0.36, tessellation: 6 }, scene), 0.8);
    trunk.material = pbr(scene, 'conifer-bark', '#5a4030', 0.9);
    const crown = lift(
      CreateCylinder('conifer-crown', { height: 6, diameterTop: 0, diameterBottom: 3.2, tessellation: 7 }, scene),
      1.2 + 3,
    );
    crown.material = pbr(scene, 'conifer-needles', '#2f5a34', 0.85);
    return [trunk, crown];
  }
  const trunk = lift(
    CreateCylinder('broadleaf-trunk', { height: 2.8, diameterTop: 0.3, diameterBottom: 0.45, tessellation: 6 }, scene),
    1.4,
  );
  trunk.material = pbr(scene, 'broadleaf-bark', '#6b5038', 0.9);
  const crown = lift(CreateIcoSphere('broadleaf-crown', { radius: 2.3, radiusY: 1.9, subdivisions: 1, flat: true }, scene), 4.3);
  crown.material = pbr(scene, 'broadleaf-leaves', '#4f7a2e', 0.8);
  return [trunk, crown];
}

/**
 * Thin-instance matrix buffer: uniform scale, rotation about Y, translation,
 * in Babylon's Matrix layout (row vectors, translation in elements 12–14).
 */
export function treeMatrices(trees: readonly TreeInstance[]): Float32Array {
  const buffer = new Float32Array(trees.length * 16);
  trees.forEach((t, i) => {
    const c = Math.cos(t.yaw) * t.scale;
    const s = Math.sin(t.yaw) * t.scale;
    buffer.set([c, 0, -s, 0, 0, t.scale, 0, 0, s, 0, c, 0, t.x, t.y, t.z, 1], i * 16);
  });
  return buffer;
}

export interface Forest {
  meshes: Mesh[];
  count: number;
}

export function createForest(scene: Scene, trees: readonly TreeInstance[]): Forest {
  const meshes: Mesh[] = [];
  for (const kind of ['conifer', 'broadleaf'] as const) {
    const matrices = treeMatrices(trees.filter((t) => t.kind === kind));
    for (const part of createParts(scene, kind)) {
      part.isPickable = false;
      part.receiveShadows = true;
      part.thinInstanceSetBuffer('matrix', matrices, 16, true);
      part.thinInstanceRefreshBoundingInfo(false);
      part.freezeWorldMatrix();
      meshes.push(part);
    }
  }
  return { meshes, count: trees.length };
}
