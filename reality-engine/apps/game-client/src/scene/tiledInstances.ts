import { Mesh, type PBRMaterial, type Scene, type VertexData } from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import { distanceToTile, groupIntoTiles } from '@reality/world-engine';

interface InstanceTile {
  minX: number;
  minZ: number;
  size: number;
  meshes: Mesh[];
}

/** One drawn part of a kind (e.g. a tree's trunk or crown): its geometry and material. */
export interface InstancePart {
  name: string;
  geometry: VertexData;
  material: PBRMaterial;
}

export interface TiledInstancesOptions<T extends { x: number; z: number }, K extends string> {
  /** Mesh name prefix, e.g. "trees". */
  name: string;
  items: readonly T[];
  /** Parts per kind; every part is one thin-instanced mesh per tile sharing the kind's matrices. */
  kinds: Record<K, readonly InstancePart[]>;
  kindOf: (item: T) => K;
  /** Thin-instance matrix buffer (16 floats per item, Babylon layout). */
  matrices: (items: readonly T[]) => Float32Array;
  tileSize: number;
  /** How far beyond the shadow range a tile may still throw a shadow into it (tallest item, m). */
  shadowMargin: number;
}

/**
 * Static instanced props (trees, boulders, …) split into square tiles: one
 * thin-instanced mesh per kind and part per tile (own small geometry –
 * thin-instance buffers live on the geometry), so the frustum and the far
 * plane cull whole tiles. Only tiles near the camera cast shadows.
 */
export class TiledInstances<T extends { x: number; z: number }, K extends string> {
  readonly meshes: Mesh[] = [];
  readonly count: number;
  private readonly tiles: InstanceTile[] = [];
  private shadowTiles = 0;

  constructor(
    scene: Scene,
    private readonly renderQuality: RenderQuality,
    private readonly options: TiledInstancesOptions<T, K>,
  ) {
    this.count = options.items.length;
    const kinds = Object.keys(options.kinds) as K[];
    for (const tile of groupIntoTiles(options.items, options.tileSize)) {
      const meshes: Mesh[] = [];
      for (const kind of kinds) {
        const items = tile.items.filter((item) => options.kindOf(item) === kind);
        if (items.length === 0) continue;
        const matrices = options.matrices(items);
        for (const part of options.kinds[kind]) {
          const mesh = new Mesh(`${options.name}-${kind}-${part.name}-${tile.column}:${tile.row}`, scene);
          part.geometry.applyToMesh(mesh);
          mesh.material = part.material;
          mesh.isPickable = false;
          mesh.receiveShadows = true;
          mesh.thinInstanceSetBuffer('matrix', matrices.slice(), 16, true);
          mesh.thinInstanceRefreshBoundingInfo(false);
          mesh.freezeWorldMatrix();
          meshes.push(mesh);
          this.meshes.push(mesh);
        }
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
    const range = shadows?.enabled ? shadows.distance + this.options.shadowMargin : -1;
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
