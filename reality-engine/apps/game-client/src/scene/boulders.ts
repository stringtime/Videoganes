import { VertexData, type Scene } from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import { Random } from '@reality/engine-core';
import type { BoulderInstance } from '@reality/world-engine';
import { TINT_GAIN, photoMaterial, photoUvScale, planarUv, scaleUvs } from './photoMaterials.js';
import { TiledInstances } from './tiledInstances.js';
import type { MeshData } from './villageGeometry.js';

/** Edge length of a boulder tile (m). */
export const BOULDER_TILE_SIZE = 48;
/** The unit rock fills this share of its box (it is rounder than the box). */
export const BOULDER_COLLIDER_SHRINK = 0.85;

function linear(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const ch = (v: number): number => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255)];
}

/** Icosahedron subdivided once (42 vertices, 80 faces) on the unit sphere. */
function icosphere(): { vertices: [number, number, number][]; faces: [number, number, number][] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const vertices: [number, number, number][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const midpoints = new Map<string, number>();
  const mid = (a: number, b: number): number => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const known = midpoints.get(key);
    if (known !== undefined) return known;
    const p = vertices[a]!;
    const q = vertices[b]!;
    vertices.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]);
    midpoints.set(key, vertices.length - 1);
    return vertices.length - 1;
  };
  faces = faces.flatMap(([a, b, c]) => {
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]] as [number, number, number][];
  });
  for (const v of vertices) {
    const l = Math.hypot(v[0], v[1], v[2]);
    v[0] /= l;
    v[1] /= l;
    v[2] /= l;
  }
  return { vertices, faces };
}

/**
 * Unit boulder: a dented icosphere with flat-shaded faces, base at y = 0,
 * x/z within ±0.5 and top at y = 1 (instance matrices scale it to size).
 * Grey with slight per-face variation and a mossy tint on upward faces;
 * planar UVs per face (unit space) for the rock photo texture.
 */
export function rockGeometry(): MeshData {
  const rng = new Random('boulder');
  const { vertices, faces } = icosphere();
  // Dent every shared vertex along its direction (shared → no cracks), flatten the bottom.
  const dented = vertices.map(([x, y, z]) => {
    const r = rng.range(0.78, 1.08);
    return [x * r, Math.max(y * r, -0.55), z * r] as [number, number, number];
  });
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const v of dented) for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k]!, v[k]!)), (max[k] = Math.max(max[k]!, v[k]!));
  const unit = dented.map(
    ([x, y, z]) =>
      [
        (x - (min[0]! + max[0]!) / 2) / (max[0]! - min[0]!),
        (y - min[1]!) / (max[1]! - min[1]!),
        (z - (min[2]! + max[2]!) / 2) / (max[2]! - min[2]!),
      ] as [number, number, number],
  );

  const stone = linear('#8a8680');
  const moss = linear('#6f7d55');
  const mesh: MeshData = { positions: [], normals: [], colors: [], indices: [], uvs: [] };
  for (const [a, b, c] of faces) {
    const p0 = unit[a]!;
    const p1 = unit[b]!;
    const p2 = unit[c]!;
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    // Outward normal (icosphere faces wind counter-clockwise seen from outside).
    let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const centre = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3 - 0.5, (p0[2] + p1[2] + p2[2]) / 3];
    if (n[0]! * centre[0]! + n[1]! * centre[1]! + n[2]! * centre[2]! < 0) n = n.map((x) => -x);
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    n = n.map((x) => x / l);
    const shade = rng.range(0.85, 1.1);
    const mossy = Math.max(0, (n[1]! - 0.55) / 0.45) * 0.7;
    const color = stone.map((s, k) => (s + (moss[k]! - s) * mossy) * shade);
    // Babylon's front face: (p1 − p0) × (p2 − p0) points away from the viewer → emit c, b, a for an outward normal.
    const base = mesh.positions.length / 3;
    for (const p of [p0, p2, p1]) {
      mesh.positions.push(p[0], p[1], p[2]);
      mesh.normals.push(n[0]!, n[1]!, n[2]!);
      mesh.colors.push(color[0]!, color[1]!, color[2]!, 1);
      mesh.uvs!.push(...planarUv(p, n as [number, number, number]));
    }
    mesh.indices.push(base, base + 1, base + 2);
  }
  return mesh;
}

/** Thin-instance matrices: per-axis size, rotation about Y, translation (Babylon layout). */
export function boulderMatrices(boulders: readonly BoulderInstance[]): Float32Array {
  const buffer = new Float32Array(boulders.length * 16);
  boulders.forEach((b, i) => {
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    buffer.set([c * b.sizeX, 0, -s * b.sizeX, 0, 0, b.sizeY, 0, 0, s * b.sizeZ, 0, c * b.sizeZ, 0, b.x, b.y, b.z, 1], i * 16);
  });
  return buffer;
}

/** Axis-aligned collider box of a rotated boulder (shrunk: the rock is rounder than its box). */
export function boulderCollider(b: BoulderInstance): { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number } {
  const c = Math.abs(Math.cos(b.yaw));
  const s = Math.abs(Math.sin(b.yaw));
  const hx = ((c * b.sizeX + s * b.sizeZ) / 2) * BOULDER_COLLIDER_SHRINK;
  const hz = ((s * b.sizeX + c * b.sizeZ) / 2) * BOULDER_COLLIDER_SHRINK;
  return { minX: b.x - hx, minY: b.y, minZ: b.z - hz, maxX: b.x + hx, maxY: b.y + b.sizeY * 0.95, maxZ: b.z + hz };
}

export class Boulders extends TiledInstances<BoulderInstance, 'rock'> {
  constructor(scene: Scene, boulders: readonly BoulderInstance[], renderQuality: RenderQuality) {
    const geometry = rockGeometry();
    const data = new VertexData();
    data.positions = geometry.positions;
    data.normals = geometry.normals;
    data.colors = geometry.colors.map((c, i) => (i % 4 === 3 ? c : c * TINT_GAIN)); // tints the normalized rock photo
    const material = photoMaterial(scene, 'boulder', 'rock', { metersPerTile: 1.2 });
    data.uvs = scaleUvs(geometry.uvs!, photoUvScale(material));
    data.indices = geometry.indices;
    super(scene, renderQuality, {
      name: 'boulders',
      items: boulders,
      kinds: { rock: [{ name: 'rock', geometry: data, material }] },
      kindOf: () => 'rock',
      matrices: boulderMatrices,
      tileSize: BOULDER_TILE_SIZE,
      shadowMargin: 4,
    });
  }
}
