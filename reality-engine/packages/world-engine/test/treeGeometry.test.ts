import { describe, expect, it } from 'vitest';
import { buildTerrainMeshData, generateTerrain } from '@reality/terrain-engine';
import { FOLIAGE_ATLAS_SIZE, FOLIAGE_REGIONS, buildTreeGeometry, buildTropicalTreeGeometry, regionUv, type TreeMesh as MeshData } from '../src/treeGeometry.js';

type V = [number, number, number];
const at = (m: { positions: ArrayLike<number> }, i: number): V => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
const normalOf = (m: { normals: ArrayLike<number> }, i: number): V => [m.normals[i * 3]!, m.normals[i * 3 + 1]!, m.normals[i * 3 + 2]!];
function windingSign(m: { positions: ArrayLike<number>; normals: ArrayLike<number> }, a: number, b: number, c: number): number {
  const [p0, p1, p2] = [at(m, a), at(m, b), at(m, c)];
  const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const x = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const n = normalOf(m, a);
  return Math.sign(x[0]! * n[0] + x[1]! * n[1] + x[2]! * n[2]);
}

function consistent(mesh: MeshData): void {
  const count = mesh.positions.length / 3;
  expect(count).toBeGreaterThan(0);
  expect(mesh.normals).toHaveLength(count * 3);
  expect(mesh.colors).toHaveLength(count * 4);
  expect(mesh.uvs).toHaveLength(count * 2);
  expect(mesh.indices.length % 3).toBe(0);
  expect(Math.max(...mesh.indices)).toBe(count - 1);
  for (let i = 0; i < count; i++) expect(Math.hypot(...normalOf(mesh, i))).toBeCloseTo(1, 6);
}

describe('tree geometry', () => {
  const terrain = buildTerrainMeshData(generateTerrain({ seed: 'geo', size: 8, spacing: 2 }));
  const expected = windingSign(terrain, terrain.indices[0]!, terrain.indices[1]!, terrain.indices[2]!);

  for (const kind of ['conifer', 'broadleaf'] as const) {
    it(`${kind}: deterministic, consistent buffers, trunk faces outward like the terrain`, () => {
      const g = buildTreeGeometry(kind);
      expect(buildTreeGeometry(kind)).toEqual(g);
      consistent(g.trunk);
      consistent(g.crown);
      for (let t = 0; t < g.trunk.indices.length; t += 3) {
        expect(windingSign(g.trunk, g.trunk.indices[t]!, g.trunk.indices[t + 1]!, g.trunk.indices[t + 2]!)).toBe(expected);
      }
    });

    it(`${kind}: crown UVs stay inside the foliage atlas and the tree inside its size`, () => {
      const g = buildTreeGeometry(kind);
      const uvs = g.crown.uvs!;
      for (let i = 0; i < uvs.length; i++) {
        expect(uvs[i]!).toBeGreaterThan(0);
        expect(uvs[i]!).toBeLessThan(1);
      }
      for (const mesh of [g.trunk, g.crown]) {
        for (let i = 0; i < mesh.positions.length / 3; i++) {
          const [x, y, z] = at(mesh, i);
          expect(Math.hypot(x, z)).toBeLessThan(3.3); // crown radius 2.3 + card half diagonal
          expect(y).toBeGreaterThan(-0.3);
          expect(y).toBeLessThan(7.6);
        }
      }
    });
  }
});

describe('foliage atlas regions', () => {
  it('do not overlap and map to UV rectangles with v up', () => {
    const regions = Object.values(FOLIAGE_REGIONS);
    for (const r of regions) {
      expect(r.x + r.w).toBeLessThanOrEqual(FOLIAGE_ATLAS_SIZE);
      expect(r.y + r.h).toBeLessThanOrEqual(FOLIAGE_ATLAS_SIZE);
    }
    for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        const a = regions[i]!;
        const b = regions[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
    }
    // The top-left region (canvas rows 0…511) lies in the upper half of UV space.
    const leaves = regionUv('broadleaf');
    expect(leaves.v0).toBeGreaterThan(0.5);
    expect(leaves.v1).toBeLessThan(1);
    expect(leaves.u0).toBeGreaterThan(0);
    expect(leaves.u1).toBeLessThan(0.5);
  });
});

describe('tropical tree geometry', () => {
  const terrain = buildTerrainMeshData(generateTerrain({ seed: 'geo', size: 8, spacing: 2 }));
  const expected = windingSign(terrain, terrain.indices[0]!, terrain.indices[1]!, terrain.indices[2]!);
  const limits = { canopy: { reach: 8, top: 15, minTop: 12 }, understory: { reach: 4.5, top: 8, minTop: 5.5 } } as const;

  for (const kind of ['canopy', 'understory'] as const) {
    it(`${kind}: deterministic, consistent buffers, trunk faces outward`, () => {
      const g = buildTropicalTreeGeometry(kind);
      expect(buildTropicalTreeGeometry(kind)).toEqual(g);
      consistent(g.trunk);
      consistent(g.crown);
      for (let t = 0; t < g.trunk.indices.length; t += 3) {
        expect(windingSign(g.trunk, g.trunk.indices[t]!, g.trunk.indices[t + 1]!, g.trunk.indices[t + 2]!)).toBe(expected);
      }
    });

    it(`${kind}: wide crown on top, inside its bounds, atlas UVs`, () => {
      const g = buildTropicalTreeGeometry(kind);
      let top = -Infinity;
      let reach = 0;
      let lowest = Infinity;
      for (let i = 0; i < g.crown.positions.length / 3; i++) {
        const [x, y, z] = at(g.crown, i);
        top = Math.max(top, y);
        lowest = Math.min(lowest, y);
        reach = Math.max(reach, Math.hypot(x, z));
      }
      expect(top).toBeGreaterThan(limits[kind].minTop);
      expect(top).toBeLessThan(limits[kind].top);
      expect(reach).toBeLessThan(limits[kind].reach);
      // Umbrella: the crown is clearly wider than it is deep.
      expect(reach * 2).toBeGreaterThan((top - lowest) * 1.5);
      for (const uv of g.crown.uvs!) {
        expect(uv).toBeGreaterThan(0);
        expect(uv).toBeLessThan(1);
      }
    });
  }

  it('far detail: same height and crown extent, at most half the crown triangles, a lighter trunk', () => {
    for (const kind of ['canopy', 'understory'] as const) {
      const full = buildTropicalTreeGeometry(kind);
      const far = buildTropicalTreeGeometry(kind, 'far');
      const top = (m: MeshData): number => Math.max(...m.positions.filter((_, i) => i % 3 === 1));
      consistent(far.crown);
      consistent(far.trunk);
      expect(far.trunk.indices.length).toBeLessThan(full.trunk.indices.length * 0.75);
      expect(Math.abs(top(far.trunk) - top(full.trunk))).toBeLessThan(0.05);
      expect(far.crown.indices.length).toBeLessThan(full.crown.indices.length * 0.5);
      expect(Math.abs(top(far.crown) - top(full.crown))).toBeLessThan(0.6);
    }
  });

  it('the canopy tree has buttress roots reaching out at the base', () => {
    const g = buildTropicalTreeGeometry('canopy');
    let flare = 0;
    for (let i = 0; i < g.trunk.positions.length / 3; i++) {
      const [x, y, z] = at(g.trunk, i);
      if (y < 0) flare = Math.max(flare, Math.hypot(x, z));
    }
    expect(flare).toBeGreaterThan(0.9);
  });
});
