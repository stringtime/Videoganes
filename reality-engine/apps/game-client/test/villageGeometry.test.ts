import { describe, expect, it } from 'vitest';
import { buildTerrainMeshData, generateTerrain } from '@reality/terrain-engine';
import { houseBounds, planVillage } from '@reality/world-engine';
import { PALETTE, VILLAGE_SURFACES, addPolygon, buildVillageGeometry, type MeshData, type VillageMeshes } from '../src/scene/villageGeometry.js';

type V = [number, number, number];
const vertex = (m: { positions: ArrayLike<number> }, i: number): V => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
const normalOf = (m: { normals: ArrayLike<number> }, i: number): V => [m.normals[i * 3]!, m.normals[i * 3 + 1]!, m.normals[i * 3 + 2]!];
/** Sign of (p1 − p0) × (p2 − p0) · stored normal for one triangle. */
function windingSign(m: { positions: ArrayLike<number>; normals: ArrayLike<number> }, a: number, b: number, c: number): number {
  const [p0, p1, p2] = [vertex(m, a), vertex(m, b), vertex(m, c)];
  const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const x: V = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const n = normalOf(m, a);
  return Math.sign(x[0] * n[0] + x[1] * n[1] + x[2] * n[2]);
}

const center = { x: 0, z: 70 };
const terrain = generateTerrain({ seed: 'geo', flatZones: [{ ...center, radius: 30, blend: 14 }] });
const plan = planVillage(terrain, { seed: 'geo', center, radius: 30 });
const meshes = buildVillageGeometry(plan);
const parts = (m: VillageMeshes): MeshData[] => VILLAGE_SURFACES.map((s) => m[s]);

describe('village geometry', () => {
  it('uses the same front-face winding as the terrain mesh (which renders correctly)', () => {
    const ground = buildTerrainMeshData(generateTerrain({ seed: 'geo', size: 8, spacing: 2 }));
    const expected = windingSign(ground, ground.indices[0]!, ground.indices[1]!, ground.indices[2]!);
    expect(expected).not.toBe(0);
    const quad: MeshData = { positions: [], normals: [], colors: [], indices: [] };
    addPolygon(quad, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, 1, 0], [1, 1, 1]);
    addPolygon(quad, [[0, 0, 0], [0, 0, 1], [1, 0, 1], [1, 0, 0]], [0, 1, 0], [1, 1, 1]);
    for (let t = 0; t < quad.indices.length; t += 3) {
      expect(windingSign(quad, quad.indices[t]!, quad.indices[t + 1]!, quad.indices[t + 2]!)).toBe(expected);
    }
    // Every triangle of the village follows the same convention.
    for (const mesh of parts(meshes)) {
      for (let t = 0; t < mesh.indices.length; t += 3) {
        expect(windingSign(mesh, mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!)).toBe(expected);
      }
    }
  });

  it('produces consistent buffers with unit normals and meter UVs for every surface', () => {
    for (const surface of VILLAGE_SURFACES) {
      const mesh = meshes[surface];
      const count = mesh.positions.length / 3;
      expect(count, surface).toBeGreaterThan(0);
      expect(mesh.normals).toHaveLength(count * 3);
      expect(mesh.colors).toHaveLength(count * 4);
      expect(mesh.uvs).toHaveLength(count * 2);
      expect(mesh.indices.length % 3).toBe(0);
      expect(Math.max(...mesh.indices)).toBe(count - 1);
      for (let i = 0; i < count; i++) expect(Math.hypot(...normalOf(mesh, i))).toBeCloseTo(1, 9);
    }
    // UVs keep real distances: along a wall quad the UV distance equals the edge length.
    const wall = meshes.plaster;
    const d3 = Math.hypot(...[0, 1, 2].map((k) => wall.positions[3 + k]! - wall.positions[k]!));
    const d2 = Math.hypot(wall.uvs![2]! - wall.uvs![0]!, wall.uvs![3]! - wall.uvs![1]!);
    expect(d2).toBeCloseTo(d3, 9);
  });

  it('keeps each house inside its footprint (+ roof overhang) and height range', () => {
    for (const house of plan.houses) {
      const single = buildVillageGeometry({ ...plan, houses: [house], well: { ...plan.well, radius: 0 } });
      const b = houseBounds(house);
      for (const part of parts(single)) for (let i = 0; i < part.positions.length / 3; i++) {
        const [x, y, z] = vertex(part, i);
        if (Math.hypot(x - plan.well.x, z - plan.well.z) < 1e-9) continue; // degenerate well (radius 0)
        expect(x).toBeGreaterThanOrEqual(b.minX - 0.5);
        expect(x).toBeLessThanOrEqual(b.maxX + 0.5);
        expect(z).toBeGreaterThanOrEqual(b.minZ - 0.5);
        expect(z).toBeLessThanOrEqual(b.maxZ + 0.5);
        expect(y).toBeGreaterThanOrEqual(house.y - 0.4 - 1e-9);
        expect(y).toBeLessThanOrEqual(house.y + house.wallHeight + house.roofHeight + 0.6 + 1e-9);
      }
    }
  });

  it('puts the door on the street side', () => {
    const door = PALETTE.door;
    for (const house of plan.houses) {
      const single = buildVillageGeometry({ ...plan, houses: [house] }).wood;
      const front = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] }[house.facing];
      let doorVertices = 0;
      for (let i = 0; i < single.colors.length / 4; i++) {
        if (single.colors[i * 4] !== door[0] || single.colors[i * 4 + 1] !== door[1]) continue;
        const [x, , z] = vertex(single, i);
        // Door lies on the front wall: half the depth from the center toward the street.
        expect((x - house.x) * front[0]! + (z - house.z) * front[1]!).toBeCloseTo(house.depth / 2 + 0.03, 6);
        doorVertices++;
      }
      expect(doorVertices).toBe(4);
    }
  });
});
