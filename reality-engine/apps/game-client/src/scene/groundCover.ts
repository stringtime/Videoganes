import { Mesh, VertexData, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import type { HeightField } from '@reality/terrain-engine';
import { distanceToTile, planGroundCover, type BiomeMap, type GroundCoverKind, type Rect } from '@reality/world-engine';
import { pbr } from './materials.js';
import { flowerClumpGeometry, grassClumpGeometry, groundCoverBuffers, visibleCount } from './groundCoverGeometry.js';
import type { MeshData } from './villageGeometry.js';

/** Edge length of a ground-cover patch (m): the unit of streaming and culling. */
export const GROUND_COVER_TILE_SIZE = 16;
/** Patches planned and uploaded per frame at most (≈ 1 ms each), so walking never stalls a frame. */
const BUILDS_PER_FRAME = 2;

interface Patch {
  column: number;
  row: number;
  minX: number;
  minZ: number;
  size: number;
  meshes: { mesh: Mesh; total: number }[];
}

function vertexData(mesh: MeshData): VertexData {
  const data = new VertexData();
  data.positions = mesh.positions;
  data.normals = mesh.normals;
  data.colors = mesh.colors;
  data.indices = mesh.indices;
  return data;
}

export interface GroundCoverOptions {
  seed: string;
  biomes: BiomeMap;
  /** 0 … 1 density multiplier: 0 on roads, under houses, … */
  mask: (x: number, z: number) => number;
}

/**
 * Grass and flowers streamed in 16 m patches around the camera. Each patch is
 * planned on demand from the seed (identical whenever it is rebuilt) and drawn
 * as one thin-instanced mesh per kind. The quality tier sets range and
 * density; toward the edge of the range patches thin out smoothly instead of
 * popping. Ground cover casts no shadows.
 */
export class GroundCover {
  private readonly patches = new Map<string, Patch>();
  private readonly geometry: Record<GroundCoverKind, VertexData>;
  private readonly material: PBRMaterial;
  private enabledByUser = true;
  private drawn = 0;

  constructor(
    private readonly scene: Scene,
    private readonly terrain: HeightField,
    private readonly renderQuality: RenderQuality,
    private readonly options: GroundCoverOptions,
  ) {
    this.geometry = { grass: vertexData(grassClumpGeometry()), flowers: vertexData(flowerClumpGeometry()) };
    this.material = pbr(scene, 'ground-cover', '#ffffff', 0.92);
    this.material.backFaceCulling = false;
  }

  get enabled(): boolean {
    return this.enabledByUser;
  }

  /** Toggle for A/B performance checks (key G / touch button). */
  setEnabled(enabled: boolean): void {
    this.enabledByUser = enabled;
    if (!enabled) this.clear();
  }

  /** Patches currently built. */
  get patchCount(): number {
    return this.patches.size;
  }

  /** Clumps drawn in the last update. */
  get drawnCount(): number {
    return this.drawn;
  }

  /** Per frame, with the camera position: build/drop patches, set per-patch thinning. */
  update(cameraX: number, cameraZ: number): void {
    const settings = this.renderQuality.profile?.groundCover;
    if (!this.enabledByUser || !settings || settings.distance <= 0 || settings.density <= 0) {
      if (this.patches.size > 0) this.clear();
      this.drawn = 0;
      return;
    }
    const range = settings.distance;
    const size = GROUND_COVER_TILE_SIZE;

    // Drop patches well outside the range (one patch of hysteresis).
    for (const [key, patch] of this.patches) {
      if (distanceToTile(patch, cameraX, cameraZ) > range + size) this.dropPatch(key, patch);
    }

    // Build missing patches in range, nearest first, a few per frame.
    const missing: { column: number; row: number; distance: number }[] = [];
    const c0 = Math.floor((cameraX - range) / size);
    const c1 = Math.floor((cameraX + range) / size);
    const r0 = Math.floor((cameraZ - range) / size);
    const r1 = Math.floor((cameraZ + range) / size);
    for (let row = r0; row <= r1; row++) {
      for (let column = c0; column <= c1; column++) {
        if (this.patches.has(`${column}:${row}`)) continue;
        const distance = distanceToTile({ minX: column * size, minZ: row * size, size }, cameraX, cameraZ);
        if (distance < range) missing.push({ column, row, distance });
      }
    }
    missing.sort((a, b) => a.distance - b.distance);
    for (const m of missing.slice(0, BUILDS_PER_FRAME)) this.buildPatch(m.column, m.row);

    let drawn = 0;
    for (const patch of this.patches.values()) {
      const distance = distanceToTile(patch, cameraX, cameraZ);
      for (const { mesh, total } of patch.meshes) {
        const count = visibleCount(total, settings.density, distance, range);
        mesh.setEnabled(count > 0);
        if (count > 0) mesh.thinInstanceCount = count;
        drawn += count;
      }
    }
    this.drawn = drawn;
  }

  private buildPatch(column: number, row: number): void {
    const size = GROUND_COVER_TILE_SIZE;
    const rect: Rect = { minX: column * size, minZ: row * size, maxX: (column + 1) * size, maxZ: (row + 1) * size };
    const instances = planGroundCover(this.terrain, rect, { seed: this.options.seed, mask: this.options.mask, biomes: this.options.biomes });
    const patch: Patch = { column, row, minX: rect.minX, minZ: rect.minZ, size, meshes: [] };
    for (const kind of ['grass', 'flowers'] as const) {
      const list = instances.filter((g) => g.kind === kind);
      if (list.length === 0) continue;
      const mesh = new Mesh(`ground-${kind}-${column}:${row}`, this.scene);
      this.geometry[kind].applyToMesh(mesh, false);
      mesh.material = this.material;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      const { matrices, colors } = groundCoverBuffers(list);
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
      mesh.thinInstanceSetBuffer('color', colors, 4, true);
      mesh.thinInstanceRefreshBoundingInfo(false);
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      patch.meshes.push({ mesh, total: list.length });
    }
    this.patches.set(`${column}:${row}`, patch);
  }

  private dropPatch(key: string, patch: Patch): void {
    for (const { mesh } of patch.meshes) mesh.dispose(false, false);
    this.patches.delete(key);
  }

  private clear(): void {
    for (const [key, patch] of this.patches) this.dropPatch(key, patch);
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
  }
}
