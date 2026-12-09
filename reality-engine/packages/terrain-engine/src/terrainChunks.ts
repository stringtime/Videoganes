import type { HeightField } from './HeightField.js';
import type { TerrainColorFunction, TerrainMeshData } from './terrainMesh.js';

/** One square piece of the height field, drawn every `step` samples. */
export interface ChunkSpec {
  /** First sample row / column of the chunk. */
  row0: number;
  column0: number;
  /** Cells per side at full resolution. */
  cells: number;
  /** Sample stride: 1 = full resolution, 2, 4, … (must divide `cells`). */
  step: number;
}

export interface ChunkBuildOptions {
  colorAt?: TerrainColorFunction;
  /** Depth of the vertical skirt along the chunk's border (m); 0 = no skirt. */
  skirtDepth?: number;
}

/** Splits a field into square chunks of `chunkCells` cells; row-major. */
export function terrainChunkGrid(field: HeightField, chunkCells: number): { row0: number; column0: number }[] {
  if (!Number.isInteger(chunkCells) || chunkCells < 1 || field.cells % chunkCells !== 0) {
    throw new RangeError(`chunkCells ${chunkCells} must divide the field's ${field.cells} cells`);
  }
  const perSide = field.cells / chunkCells;
  const chunks: { row0: number; column0: number }[] = [];
  for (let r = 0; r < perSide; r++) {
    for (let c = 0; c < perSide; c++) chunks.push({ row0: r * chunkCells, column0: c * chunkCells });
  }
  return chunks;
}

/** World-space rectangle of a chunk (for culling and distance checks). */
export function chunkBounds(field: HeightField, spec: Pick<ChunkSpec, 'row0' | 'column0' | 'cells'>): { minX: number; minZ: number; size: number } {
  return {
    minX: field.columnX(spec.column0),
    minZ: field.rowZ(spec.row0 + spec.cells),
    size: spec.cells * field.spacing,
  };
}

/**
 * Largest vertical gap along the chunk's border between the full-resolution
 * surface and the same border drawn at `step`: the widest crack that can open
 * toward a neighbor drawn at another detail level.
 */
export function chunkEdgeError(field: HeightField, spec: ChunkSpec): number {
  const { row0, column0, cells, step } = spec;
  let max = 0;
  const along = (sample: (i: number) => number): void => {
    for (let i = 0; i < cells; i += step) {
      const a = sample(i);
      const b = sample(i + step);
      for (let k = 1; k < step; k++) max = Math.max(max, Math.abs(sample(i + k) - (a + ((b - a) * k) / step)));
    }
  };
  along((i) => field.sample(row0, column0 + i));
  along((i) => field.sample(row0 + cells, column0 + i));
  along((i) => field.sample(row0 + i, column0));
  along((i) => field.sample(row0 + i, column0 + cells));
  return max;
}

/**
 * Mesh of one chunk at a detail level. Vertices sit exactly on field samples,
 * UVs run across the whole field (seamless texture) and the triangles split
 * each (coarse) cell along the same diagonal as `buildTerrainMeshData` – at
 * step 1 the chunk is exactly that mesh's piece, so `heightAt` matches it.
 * An optional skirt hangs down from the border and hides cracks toward
 * neighbors drawn at another level.
 */
export function buildTerrainChunkData(field: HeightField, spec: ChunkSpec, options: ChunkBuildOptions = {}): TerrainMeshData {
  const { row0, column0, cells, step } = spec;
  if (!Number.isInteger(step) || step < 1 || cells % step !== 0) {
    throw new RangeError(`step ${step} must divide the chunk's ${cells} cells`);
  }
  if (row0 < 0 || column0 < 0 || row0 + cells > field.cells || column0 + cells > field.cells) {
    throw new RangeError('chunk lies outside the field');
  }
  const n = cells / step + 1;
  const skirt = (options.skirtDepth ?? 0) > 0;
  const border = 4 * (n - 1);
  const vertexCount = n * n + (skirt ? border : 0);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = options.colorAt ? new Float32Array(vertexCount * 4) : undefined;

  const writeVertex = (i: number, row: number, column: number, drop: number): void => {
    const h = field.sample(row, column);
    const x = field.columnX(column);
    const z = field.rowZ(row);
    positions[i * 3] = x;
    positions[i * 3 + 1] = h - drop;
    positions[i * 3 + 2] = z;
    const normal = field.normalAtSample(row, column);
    normals.set(normal, i * 3);
    uvs[i * 2] = column / field.cells;
    uvs[i * 2 + 1] = 1 - row / field.cells;
    if (colors && options.colorAt) {
      const [r, g, b] = options.colorAt(h, normal[1], x, z);
      colors.set([r, g, b, 1], i * 4);
    }
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) writeVertex(r * n + c, row0 + r * step, column0 + c * step, 0);
  }

  const quads = (n - 1) * (n - 1);
  const indices = new Uint32Array(quads * 6 + (skirt ? border * 12 : 0));
  let k = 0;
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const a = r * n + c;
      const b = a + 1;
      const d = a + n + 1;
      const e = a + n;
      indices.set([d, b, a, e, d, a], k);
      k += 6;
    }
  }

  if (skirt) {
    const depth = options.skirtDepth!;
    // Border loop of top vertices (grid indices), walking around the chunk.
    const loop: [number, number][] = [];
    for (let c = 0; c < n - 1; c++) loop.push([0, c]);
    for (let r = 0; r < n - 1; r++) loop.push([r, n - 1]);
    for (let c = n - 1; c > 0; c--) loop.push([n - 1, c]);
    for (let r = n - 1; r > 0; r--) loop.push([r, 0]);
    loop.forEach(([r, c], i) => writeVertex(n * n + i, row0 + r * step, column0 + c * step, depth));
    for (let i = 0; i < border; i++) {
      const j = (i + 1) % border;
      const t0 = loop[i]![0] * n + loop[i]![1];
      const t1 = loop[j]![0] * n + loop[j]![1];
      const b0 = n * n + i;
      const b1 = n * n + j;
      // Both windings: a skirt is seen from whichever side a crack opens.
      indices.set([t0, t1, b1, t0, b1, b0, t1, t0, b1, b1, t0, b0], k);
      k += 12;
    }
  }
  return colors ? { positions, normals, uvs, indices, colors } : { positions, normals, uvs, indices };
}

/**
 * Detail level for a chunk at `distance` (m) from the camera: index into
 * `limits` (upper distance of each finer level), or `limits.length` for the
 * coarsest. With `current`, a chunk becomes coarser only `hysteresis` meters
 * past a limit, so it does not flicker between two levels at the boundary.
 */
export function chooseChunkLevel(distance: number, limits: readonly number[], current?: number, hysteresis = 10): number {
  let level = limits.findIndex((limit) => distance < limit);
  if (level === -1) level = limits.length;
  if (current !== undefined && level > current && distance < limits[current]! + hysteresis) return current;
  return level;
}
