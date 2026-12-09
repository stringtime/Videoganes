import type { HeightField } from './HeightField.js';

/** Renderer-agnostic triangle mesh (Babylon: VertexData, three.js: BufferGeometry, …). */
export interface TerrainMeshData {
  positions: Float32Array;
  normals: Float32Array;
  /** 0..1 across the whole field. */
  uvs: Float32Array;
  indices: Uint32Array;
  /** RGBA per vertex, if a color function was given. */
  colors?: Float32Array;
}

/** Vertex color from height and upward normal component (1 = flat, 0 = vertical). */
/** Vertex color (linear RGB) from height, normal and world position (x, z). */
export type TerrainColorFunction = (
  height: number,
  normalY: number,
  x: number,
  z: number,
) => readonly [number, number, number];

/**
 * Builds the render mesh of a height field. Triangles and winding match
 * Babylon's CreateGround, so `HeightField.heightAt` equals the drawn surface.
 */
export function buildTerrainMeshData(field: HeightField, colorAt?: TerrainColorFunction): TerrainMeshData {
  const n = field.samplesPerSide;
  const cells = field.cells;
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  const colors = colorAt ? new Float32Array(n * n * 4) : undefined;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      positions[i * 3] = field.columnX(c);
      positions[i * 3 + 1] = field.sample(r, c);
      positions[i * 3 + 2] = field.rowZ(r);
      const normal = field.normalAtSample(r, c);
      normals[i * 3] = normal[0];
      normals[i * 3 + 1] = normal[1];
      normals[i * 3 + 2] = normal[2];
      uvs[i * 2] = c / cells;
      uvs[i * 2 + 1] = 1 - r / cells;
      if (colors && colorAt) {
        const [cr, cg, cb] = colorAt(field.sample(r, c), normal[1], field.columnX(c), field.rowZ(r));
        colors[i * 4] = cr;
        colors[i * 4 + 1] = cg;
        colors[i * 4 + 2] = cb;
        colors[i * 4 + 3] = 1;
      }
    }
  }
  const indices = new Uint32Array(cells * cells * 6);
  let k = 0;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const a = r * n + c; // (r, c)
      const b = a + 1; // (r, c + 1)
      const d = a + n + 1; // (r + 1, c + 1)
      const e = a + n; // (r + 1, c)
      indices[k++] = d;
      indices[k++] = b;
      indices[k++] = a;
      indices[k++] = e;
      indices[k++] = d;
      indices[k++] = a;
    }
  }
  return colors ? { positions, normals, uvs, indices, colors } : { positions, normals, uvs, indices };
}
