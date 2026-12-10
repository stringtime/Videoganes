import { describe, expect, it } from 'vitest';
import { BONE, BONE_COUNT, solvePose } from '@reality/character-engine';
import { buildTerrainMeshData, generateTerrain } from '@reality/terrain-engine';
import { SQUAD } from '../src/game/data.js';
import { buildEnemyBody, buildSoldierBody, holdPose, type SkinnedMesh } from '../src/game/soldierBody.js';

type V = [number, number, number];
const at = (m: { positions: ArrayLike<number> }, i: number): V => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
function windingSign(m: { positions: ArrayLike<number>; normals: ArrayLike<number> }, a: number, b: number, c: number): number {
  const [p0, p1, p2] = [at(m, a), at(m, b), at(m, c)];
  const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const x = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const n = [m.normals[a * 3]!, m.normals[a * 3 + 1]!, m.normals[a * 3 + 2]!];
  return Math.sign(x[0]! * n[0]! + x[1]! * n[1]! + x[2]! * n[2]!);
}

function consistent(mesh: SkinnedMesh): void {
  const count = mesh.positions.length / 3;
  expect(count).toBeGreaterThan(0);
  expect(mesh.normals).toHaveLength(count * 3);
  expect(mesh.colors).toHaveLength(count * 4);
  expect(mesh.boneIndices).toHaveLength(count * 4);
  expect(mesh.boneWeights).toHaveLength(count * 4);
  expect(mesh.indices.length % 3).toBe(0);
  expect(Math.max(...mesh.indices)).toBe(count - 1);
  for (let i = 0; i < count; i++) {
    expect(mesh.boneIndices[i * 4]!).toBeLessThan(BONE_COUNT);
    const w = mesh.boneWeights;
    expect(w[i * 4]! + w[i * 4 + 1]! + w[i * 4 + 2]! + w[i * 4 + 3]!).toBeCloseTo(1, 5);
  }
}

describe('soldier bodies', () => {
  const terrain = buildTerrainMeshData(generateTerrain({ seed: 'geo', size: 8, spacing: 2 }));
  const front = windingSign(terrain, terrain.indices[0]!, terrain.indices[1]!, terrain.indices[2]!);

  it('are deterministic, with consistent skinned buffers and outward-facing armour', () => {
    const body = buildSoldierBody(SQUAD.funke, 'antenna');
    expect(buildSoldierBody(SQUAD.funke, 'antenna')).toEqual(body);
    consistent(body.lit);
    expect(body.lit.positions.length).toBe(body.body.positions.length + body.armor.positions.length);
    for (const c of body.lit.colors) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1.0001);
    }
    for (const mesh of [body.armor, body.glow]) {
      consistent(mesh);
      let wrong = 0;
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const s = windingSign(mesh, mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!);
        if (s !== 0 && s !== front) wrong++;
      }
      expect(wrong).toBe(0);
    }
  });

  it('enemies: consistent, outward-facing, the brute larger than the trooper', () => {
    const tops: number[] = [];
    for (const kind of ['trooper', 'brute'] as const) {
      const body = buildEnemyBody(kind);
      consistent(body.lit);
      for (const mesh of [body.armor, body.glow]) {
        consistent(mesh);
        for (let t = 0; t < mesh.indices.length; t += 3) {
          const s = windingSign(mesh, mesh.indices[t]!, mesh.indices[t + 1]!, mesh.indices[t + 2]!);
          expect(s === 0 || s === front).toBe(true);
        }
      }
      let top = 0;
      for (let i = 0; i < body.lit.positions.length / 3; i++) top = Math.max(top, at(body.lit, i)[1]);
      tops.push(top * body.scale);
    }
    expect(tops[1]!).toBeGreaterThan(tops[0]! + 0.25);
    expect(tops[1]!).toBeLessThan(2.7);
  });

  it('differ per squad member and stay human-sized', () => {
    const heights = (['none', 'antenna', 'sniper'] as const).map((extra) => {
      const body = buildSoldierBody(SQUAD.kessel, extra);
      let top = 0;
      for (let i = 0; i < body.armor.positions.length / 3; i++) top = Math.max(top, at(body.armor, i)[1]);
      return top;
    });
    expect(new Set(heights).size).toBe(3);
    for (const top of heights) {
      expect(top).toBeGreaterThan(1.75);
      expect(top).toBeLessThan(2.3);
    }
  });

  it('hold the rifle: both hands in front of the chest at chest height', () => {
    const body = buildSoldierBody(SQUAD.nadel, 'sniper');
    const pose = solvePose(body.body.offsets, holdPose());
    const p = (bone: keyof typeof BONE): V => [pose.positions[BONE[bone] * 3]!, pose.positions[BONE[bone] * 3 + 1]!, pose.positions[BONE[bone] * 3 + 2]!];
    const chest = p('chest');
    for (const hand of ['hand.R', 'hand.L'] as const) {
      const h = p(hand);
      expect(h[2]).toBeGreaterThan(chest[2] + 0.2);
      expect(Math.abs(h[1] - chest[1])).toBeLessThan(0.3);
      expect(Math.abs(h[0])).toBeLessThan(0.35);
    }
  });
});
