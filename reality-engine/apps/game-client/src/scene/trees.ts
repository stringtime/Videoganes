import {
  Color3,
  CreateCylinder,
  CreateIcoSphere,
  Matrix,
  Mesh,
  VertexData,
  type Scene,
} from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import { distanceToTile, groupIntoTiles, type TreeInstance, type TreeKind } from '@reality/world-engine';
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

interface ForestTile {
  minX: number;
  minZ: number;
  size: number;
  meshes: Mesh[];
}

/**
 * Instanced forest split into tiles. Each tile holds one thin-instanced mesh
 * per tree kind (own small geometry: thin-instance buffers live on the
 * geometry), so the camera frustum and far plane cull whole tiles. Only tiles
 * near the camera cast shadows – the shadow range ends at 60–120 m anyway.
 */
export class Forest {
  readonly meshes: Mesh[] = [];
  private readonly tiles: ForestTile[] = [];
  private shadowTiles = 0;
  /** Number of trees. */
  readonly count: number;

  constructor(
    scene: Scene,
    trees: readonly TreeInstance[],
    private readonly renderQuality: RenderQuality,
  ) {
    this.count = trees.length;
    const material = pbr(scene, 'tree', '#ffffff', 0.88);
    const geometry = { conifer: treeGeometry(scene, 'conifer'), broadleaf: treeGeometry(scene, 'broadleaf') };
    for (const tile of groupIntoTiles(trees, FOREST_TILE_SIZE)) {
      const meshes: Mesh[] = [];
      for (const kind of ['conifer', 'broadleaf'] as const) {
        const kindTrees = tile.items.filter((t) => t.kind === kind);
        if (kindTrees.length === 0) continue;
        const mesh = new Mesh(`trees-${kind}-${tile.column}:${tile.row}`, scene);
        geometry[kind].applyToMesh(mesh);
        mesh.material = material;
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        mesh.thinInstanceSetBuffer('matrix', treeMatrices(kindTrees), 16, true);
        mesh.thinInstanceRefreshBoundingInfo(false);
        mesh.freezeWorldMatrix();
        meshes.push(mesh);
        this.meshes.push(mesh);
      }
      this.tiles.push({ minX: tile.minX, minZ: tile.minZ, size: tile.size, meshes });
    }
  }

  get tileCount(): number {
    return this.tiles.length;
  }

  /** Tiles currently casting shadows. */
  get shadowTileCount(): number {
    return this.shadowTiles;
  }

  /** Per frame: tiles within the shadow range of the camera cast shadows, the rest do not. */
  update(cameraX: number, cameraZ: number): void {
    const shadows = this.renderQuality.profile?.shadows;
    const range = shadows?.enabled ? shadows.distance + SHADOW_MARGIN : -1;
    let casting = 0;
    for (const tile of this.tiles) {
      const cast = distanceToTile(tile, cameraX, cameraZ) <= range;
      if (cast) casting++;
      for (const mesh of tile.meshes) {
        if (cast) this.renderQuality.addShadowCaster(mesh);
        else this.renderQuality.removeShadowCaster(mesh);
      }
    }
    this.shadowTiles = casting;
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose();
  }
}
