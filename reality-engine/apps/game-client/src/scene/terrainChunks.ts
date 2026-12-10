import { Mesh, VertexData, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import { photoUvScale, scaleUvs } from './photoMaterials.js';
import type { RenderOrder } from '@reality/web-runtime';
import {
  buildTerrainChunkData,
  chooseChunkLevel,
  chunkBounds,
  chunkEdgeError,
  terrainChunkGrid,
  type HeightField,
  type TerrainColorFunction,
} from '@reality/terrain-engine';
import { distanceToTile } from '@reality/world-engine';

export interface TerrainChunkOptions {
  /** Cells per chunk side (must divide the field's cells). Default 40 (80 m at 2 m spacing). */
  chunkCells?: number;
  /** Sample stride per detail level, finest first. Default [1, 2, 4, 8]. */
  steps?: readonly number[];
  /** Upper camera distance (m) of each level but the coarsest. Default [50, 120, 220]. */
  limits?: readonly number[];
  /** Chunk meshes rebuilt per frame at most (the first update builds all). Default 2. */
  rebuildsPerFrame?: number;
}

interface Chunk {
  row0: number;
  column0: number;
  minX: number;
  minZ: number;
  size: number;
  /** Skirt depth: crack toward the coarsest level + a margin. */
  skirtDepth: number;
  mesh: Mesh | null;
  level: number;
  vertices: number;
}

/**
 * The terrain as square chunks, each drawn at a detail level chosen by its
 * distance to the camera. Chunks near the camera are always full resolution,
 * so the player stands exactly on the drawn surface (`HeightField.heightAt`);
 * far chunks use fewer vertices. Skirts along chunk borders hide cracks
 * between neighbors at different levels. Level changes are rebuilt a few
 * chunks per frame, nearest first.
 */
export class TerrainChunks {
  private readonly chunks: Chunk[] = [];
  private readonly chunkCells: number;
  private readonly steps: readonly number[];
  private readonly limits: readonly number[];
  private readonly rebuildsPerFrame: number;
  /** Photo texture repeats per terrain UV unit (baked into the UVs, see `photoUvScale`). */
  private readonly uvScale: number;
  private first = true;

  constructor(
    private readonly scene: Scene,
    private readonly field: HeightField,
    private readonly material: PBRMaterial,
    private readonly renderOrder: RenderOrder,
    private readonly colorAt: TerrainColorFunction,
    options: TerrainChunkOptions = {},
  ) {
    this.chunkCells = options.chunkCells ?? 40;
    this.steps = options.steps ?? [1, 2, 4, 8];
    this.limits = options.limits ?? [50, 120, 220];
    this.rebuildsPerFrame = options.rebuildsPerFrame ?? 2;
    this.uvScale = photoUvScale(material);
    if (this.limits.length !== this.steps.length - 1) throw new RangeError('limits must have one entry less than steps');
    const coarsest = this.steps[this.steps.length - 1]!;
    for (const c of terrainChunkGrid(field, this.chunkCells)) {
      const spec = { ...c, cells: this.chunkCells };
      this.chunks.push({
        ...c,
        ...chunkBounds(field, spec),
        skirtDepth: chunkEdgeError(field, { ...spec, step: coarsest }) + 0.3,
        mesh: null,
        level: -1,
        vertices: 0,
      });
    }
  }

  /** Per frame with the camera position: pick levels, rebuild the nearest changed chunks. */
  update(cameraX: number, cameraZ: number): void {
    const pending: { chunk: Chunk; level: number; distance: number }[] = [];
    for (const chunk of this.chunks) {
      const distance = distanceToTile(chunk, cameraX, cameraZ);
      const level = chooseChunkLevel(distance, this.limits, chunk.level >= 0 ? chunk.level : undefined);
      if (level !== chunk.level) pending.push({ chunk, level, distance });
    }
    pending.sort((a, b) => a.distance - b.distance);
    const budget = this.first ? pending.length : this.rebuildsPerFrame;
    this.first = false;
    for (const { chunk, level } of pending.slice(0, budget)) this.build(chunk, level);
  }

  private build(chunk: Chunk, level: number): void {
    const data = buildTerrainChunkData(
      this.field,
      { row0: chunk.row0, column0: chunk.column0, cells: this.chunkCells, step: this.steps[level]! },
      { colorAt: this.colorAt, skirtDepth: chunk.skirtDepth },
    );
    const vertexData = new VertexData();
    vertexData.positions = data.positions;
    vertexData.normals = data.normals;
    vertexData.uvs = this.uvScale === 1 ? data.uvs : scaleUvs(data.uvs, this.uvScale);
    vertexData.indices = data.indices;
    if (data.colors) vertexData.colors = data.colors;
    if (!chunk.mesh) {
      const mesh = new Mesh(`terrain-${chunk.row0}:${chunk.column0}`, this.scene);
      mesh.material = this.material;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      this.renderOrder.setLayer(mesh, 1);
      chunk.mesh = mesh;
    }
    vertexData.applyToMesh(chunk.mesh, false);
    chunk.mesh.freezeWorldMatrix();
    chunk.level = level;
    chunk.vertices = data.positions.length / 3;
  }

  get meshes(): Mesh[] {
    return this.chunks.flatMap((c) => (c.mesh ? [c.mesh] : []));
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  /** Number of chunks per detail level, finest first. */
  get levelCounts(): number[] {
    const counts = this.steps.map(() => 0);
    for (const c of this.chunks) if (c.level >= 0) counts[c.level]!++;
    return counts;
  }

  /** Vertices of all chunk meshes (skirts included). */
  get vertexCount(): number {
    return this.chunks.reduce((sum, c) => sum + c.vertices, 0);
  }

  /** Detail level (index into steps) of the chunk containing (x, z), or -1 outside. */
  levelAt(x: number, z: number): number {
    const chunk = this.chunks.find((c) => x >= c.minX && x <= c.minX + c.size && z >= c.minZ && z <= c.minZ + c.size);
    return chunk?.level ?? -1;
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh?.dispose();
  }
}
