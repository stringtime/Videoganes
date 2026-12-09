import {
  Color3,
  CreateCylinder,
  CreateIcoSphere,
  Matrix,
  type Mesh,
  VertexData,
  type Scene,
} from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import type { TreeInstance, TreeKind } from '@reality/world-engine';
import { TiledInstances } from './tiledInstances.js';
import { pbr } from './materials.js';

/** Height of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HEIGHT = 3;
/** Half extent of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HALF = 0.25;
/** Edge length of a forest tile (m): the unit of frustum culling and shadow selection. */
export const FOREST_TILE_SIZE = 48;
/** Tallest tree at scale 1.3 is ~9.5 m; its shadow can reach into the shadow range from that far. */
const SHADOW_MARGIN = 12;

/** One tree part baked to its height and painted with a vertex color (linear space). */
function part(mesh: Mesh, lift: number, color: string): VertexData {
  mesh.bakeTransformIntoVertices(Matrix.Translation(0, lift, 0));
  const data = VertexData.ExtractFromMesh(mesh);
  mesh.dispose();
  const c = Color3.FromHexString(color).toLinearSpace();
  const count = (data.positions?.length ?? 0) / 3;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b, 1], i * 4);
  data.colors = colors;
  return data;
}

/**
 * Low-poly procedural tree with its base at y = 0: trunk and crown merged
 * into one vertex-colored geometry, so a tile costs one draw call per tree kind.
 */
function treeGeometry(scene: Scene, kind: TreeKind): VertexData {
  if (kind === 'conifer') {
    const geometry = part(CreateCylinder('conifer-trunk', { height: 1.6, diameter: 0.36, tessellation: 6 }, scene), 0.8, '#5a4030');
    geometry.merge(
      part(CreateCylinder('conifer-crown', { height: 6, diameterTop: 0, diameterBottom: 3.2, tessellation: 7 }, scene), 4.2, '#2f5a34'),
    );
    return geometry;
  }
  const geometry = part(
    CreateCylinder('broadleaf-trunk', { height: 2.8, diameterTop: 0.3, diameterBottom: 0.45, tessellation: 6 }, scene),
    1.4,
    '#6b5038',
  );
  geometry.merge(
    part(CreateIcoSphere('broadleaf-crown', { radius: 2.3, radiusY: 1.9, subdivisions: 1, flat: true }, scene), 4.3, '#4f7a2e'),
  );
  return geometry;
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

/**
 * Instanced forest split into tiles: one thin-instanced mesh per tree kind
 * per tile; only tiles near the camera cast shadows – the shadow range ends
 * at 60–120 m anyway.
 */
export class Forest extends TiledInstances<TreeInstance, TreeKind> {
  constructor(scene: Scene, trees: readonly TreeInstance[], renderQuality: RenderQuality) {
    super(scene, renderQuality, {
      name: 'trees',
      items: trees,
      kinds: { conifer: treeGeometry(scene, 'conifer'), broadleaf: treeGeometry(scene, 'broadleaf') },
      kindOf: (t) => t.kind,
      matrices: treeMatrices,
      material: pbr(scene, 'tree', '#ffffff', 0.88),
      tileSize: FOREST_TILE_SIZE,
      shadowMargin: SHADOW_MARGIN,
    });
  }
}
