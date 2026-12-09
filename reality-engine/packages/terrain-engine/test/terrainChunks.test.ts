import { describe, expect, it } from 'vitest';
import { HeightField } from '../src/HeightField.js';
import { buildTerrainMeshData, type TerrainMeshData } from '../src/terrainMesh.js';
import { generateTerrain } from '../src/terrainGenerator.js';
import {
  buildTerrainChunkData,
  chooseChunkLevel,
  chunkBounds,
  chunkEdgeError,
  terrainChunkGrid,
} from '../src/terrainChunks.js';

const field = generateTerrain({ seed: 'chunks', size: 160, spacing: 2 }); // 80 cells

/** Triangles as sorted vertex-position keys, with the sign of the face normal's Y. */
function triangles(mesh: TerrainMeshData, count = mesh.indices.length / 3): string[] {
  const out: string[] = [];
  for (let t = 0; t < count; t++) {
    const p = [0, 1, 2].map((k) => {
      const i = mesh.indices[t * 3 + k]!;
      return [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!];
    });
    const [p0, p1, p2] = p as [number[], number[], number[]];
    const ux = p1[0]! - p0[0]!, uz = p1[2]! - p0[2]!, vx = p2[0]! - p0[0]!, vz = p2[2]! - p0[2]!;
    const crossY = uz * vx - ux * vz;
    out.push(`${Math.sign(crossY)}|${p.map((q) => q.map((v) => v.toFixed(4)).join(',')).sort().join(';')}`);
  }
  return out.sort();
}

describe('terrain chunks', () => {
  it('splits the field into a row-major grid and rejects sizes that do not divide it', () => {
    expect(terrainChunkGrid(field, 20)).toHaveLength(16);
    expect(terrainChunkGrid(field, 20)[5]).toEqual({ row0: 20, column0: 20 });
    expect(() => terrainChunkGrid(field, 30)).toThrow(RangeError);
    expect(chunkBounds(field, { row0: 0, column0: 0, cells: 20 })).toEqual({ minX: -80, minZ: 40, size: 40 });
  });

  it('at full resolution the chunks are exactly the whole mesh (same triangles, same winding)', () => {
    const whole = triangles(buildTerrainMeshData(field));
    const pieces = terrainChunkGrid(field, 20).flatMap((c) =>
      triangles(buildTerrainChunkData(field, { ...c, cells: 20, step: 1 })),
    );
    expect(pieces.sort()).toEqual(whole);
  });

  it('coarser levels keep vertices on field samples, use fewer triangles and keep the winding', () => {
    for (const step of [2, 4, 5, 10]) {
      const mesh = buildTerrainChunkData(field, { row0: 20, column0: 40, cells: 20, step });
      expect(mesh.indices.length / 3).toBe(2 * (20 / step) ** 2);
      for (let i = 0; i < mesh.positions.length / 3; i++) {
        const x = mesh.positions[i * 3]!;
        const z = mesh.positions[i * 3 + 2]!;
        expect(mesh.positions[i * 3 + 1]).toBeCloseTo(field.heightAt(x, z), 4);
      }
      const signs = new Set(triangles(mesh).map((t) => t.split('|')[0]));
      expect([...signs]).toEqual([triangles(buildTerrainMeshData(field), 1)[0]!.split('|')[0]]);
    }
    expect(() => buildTerrainChunkData(field, { row0: 0, column0: 0, cells: 20, step: 3 })).toThrow(RangeError);
    expect(() => buildTerrainChunkData(field, { row0: 70, column0: 0, cells: 20, step: 1 })).toThrow(RangeError);
  });

  it('measures the border crack and hangs a skirt of that depth', () => {
    const plane = HeightField.fromFunction(40, 20, (x, z) => 0.3 * x - 0.2 * z);
    expect(chunkEdgeError(plane, { row0: 0, column0: 0, cells: 20, step: 4 })).toBeCloseTo(0, 5); // planes have no cracks
    const error = chunkEdgeError(field, { row0: 20, column0: 20, cells: 20, step: 4 });
    expect(error).toBeGreaterThan(0);

    const spec = { row0: 20, column0: 20, cells: 20, step: 4 };
    const plain = buildTerrainChunkData(field, spec);
    const skirted = buildTerrainChunkData(field, spec, { skirtDepth: error + 0.5 });
    const n = 20 / 4 + 1;
    const border = 4 * (n - 1);
    expect(skirted.positions.length / 3).toBe(n * n + border);
    expect(skirted.indices.length).toBe(plain.indices.length + border * 12);
    // Skirt vertices hang straight below border vertices.
    for (let i = n * n; i < n * n + border; i++) {
      const x = skirted.positions[i * 3]!;
      const z = skirted.positions[i * 3 + 2]!;
      expect(skirted.positions[i * 3 + 1]).toBeCloseTo(field.heightAt(x, z) - error - 0.5, 4);
    }
  });

  it('chooses detail levels by distance with hysteresis toward coarser levels', () => {
    const limits = [50, 120, 220];
    expect(chooseChunkLevel(0, limits)).toBe(0);
    expect(chooseChunkLevel(60, limits)).toBe(1);
    expect(chooseChunkLevel(500, limits)).toBe(3);
    expect(chooseChunkLevel(55, limits, 0)).toBe(0); // within 10 m past the limit: stay fine
    expect(chooseChunkLevel(61, limits, 0)).toBe(1);
    expect(chooseChunkLevel(40, limits, 2)).toBe(0); // finer at once
  });
});
