import { Random } from '@reality/engine-core';
import type { GroundCoverInstance } from '@reality/world-engine';
import type { MeshData } from './villageGeometry.js';

/** sRGB hex → linear RGB (vertex colors are multiplied in linear space). */
function linear(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (v: number): number => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel((n >> 16) & 255), channel((n >> 8) & 255), channel(n & 255)];
}

export const GROUND_COVER_COLORS = {
  bladeBase: linear('#3b5a26'),
  bladeTip: linear('#93b058'),
  stem: linear('#4d6e2e'),
  petals: [linear('#f3f1e6'), linear('#f2cd3a'), linear('#a27ad6'), linear('#e98aa8')],
} as const;

/** Straw tint multiplied onto dry clumps (slopes, altitude, sparse meadow). */
const DRY_TINT = [1.45, 1.08, 0.55] as const;

function emptyMesh(): MeshData {
  return { positions: [], normals: [], colors: [], indices: [] };
}

/**
 * Lighting normal for blades: mostly up, like the ground under them, so a
 * meadow is shaded like the terrain it stands on (and both blade sides alike).
 */
function bladeNormal(faceX: number, faceZ: number): [number, number, number] {
  const x = faceX * 0.25;
  const z = faceZ * 0.25;
  const l = Math.hypot(x, 1, z);
  return [x / l, 1 / l, z / l];
}

function addVertex(mesh: MeshData, p: readonly number[], n: readonly number[], c: readonly number[]): number {
  const index = mesh.positions.length / 3;
  mesh.positions.push(p[0]!, p[1]!, p[2]!);
  mesh.normals.push(n[0]!, n[1]!, n[2]!);
  mesh.colors.push(c[0]!, c[1]!, c[2]!, 1);
  return index;
}

/** One tapered blade: a single triangle from (x, z) leaning outward. */
function addBlade(mesh: MeshData, rng: Random, x: number, z: number, height: number, width: number, base: readonly number[], tip: readonly number[]): void {
  const facing = rng.range(0, Math.PI * 2);
  const fx = Math.cos(facing);
  const fz = Math.sin(facing);
  // Lean away from the clump centre (plus a little noise).
  const outward = Math.hypot(x, z) > 1e-6 ? [x / Math.hypot(x, z), z / Math.hypot(x, z)] : [fx, fz];
  const lean = rng.range(0.1, 0.35) * height;
  const n = bladeNormal(-fz, fx);
  const a = addVertex(mesh, [x - fx * width * 0.5, 0, z - fz * width * 0.5], n, base);
  const b = addVertex(mesh, [x + fx * width * 0.5, 0, z + fz * width * 0.5], n, base);
  const c = addVertex(mesh, [x + outward[0]! * lean, height, z + outward[1]! * lean], n, tip);
  mesh.indices.push(a, b, c);
}

/** A clump of grass blades around the origin, about 0.35 m wide and 0.3–0.55 m tall. */
export function grassClumpGeometry(): MeshData {
  const mesh = emptyMesh();
  const rng = new Random('grass-clump');
  const { bladeBase, bladeTip } = GROUND_COVER_COLORS;
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const r = rng.range(0.02, 0.18);
    const height = rng.range(0.3, 0.55);
    const tipShade = rng.range(0.85, 1.1);
    addBlade(mesh, rng, Math.cos(angle) * r, Math.sin(angle) * r, height, rng.range(0.05, 0.08), bladeBase, bladeTip.map((v) => v * tipShade));
  }
  return mesh;
}

/** A few blades plus flowers on thin stems; petals in mixed colors. */
export function flowerClumpGeometry(): MeshData {
  const mesh = emptyMesh();
  const rng = new Random('flower-clump');
  const { bladeBase, bladeTip, stem, petals } = GROUND_COVER_COLORS;
  for (let i = 0; i < 4; i++) {
    const angle = rng.range(0, Math.PI * 2);
    addBlade(mesh, rng, Math.cos(angle) * 0.12, Math.sin(angle) * 0.12, rng.range(0.25, 0.4), 0.06, bladeBase, bladeTip);
  }
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const r = rng.range(0.05, 0.2);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const height = rng.range(0.32, 0.5);
    addBlade(mesh, rng, x, z, height, 0.025, stem, stem);
    // Blossom: a small four-petal star (two crossed diamonds) facing up.
    const color = petals[i % petals.length]!;
    const size = rng.range(0.065, 0.09);
    const top = height + rng.range(-0.02, 0.02);
    const tipX = x + (Math.hypot(x, z) > 0 ? (x / Math.hypot(x, z)) * 0.03 : 0);
    const tipZ = z + (Math.hypot(x, z) > 0 ? (z / Math.hypot(x, z)) * 0.03 : 0);
    const up = [0, 1, 0];
    const centre = addVertex(mesh, [tipX, top + 0.01, tipZ], up, color.map((v) => v * 0.7));
    const ring: number[] = [];
    const spin = rng.range(0, Math.PI);
    for (let k = 0; k < 4; k++) {
      const a = spin + (k / 4) * Math.PI * 2;
      ring.push(addVertex(mesh, [tipX + Math.cos(a) * size, top, tipZ + Math.sin(a) * size], up, color));
    }
    for (let k = 0; k < 4; k++) mesh.indices.push(centre, ring[k]!, ring[(k + 1) % 4]!);
  }
  return mesh;
}

/**
 * Thin-instance buffers for one patch, sorted by rank so that drawing the
 * first n instances is a uniform thinning of the patch.
 */
export function groundCoverBuffers(instances: readonly GroundCoverInstance[]): { matrices: Float32Array; colors: Float32Array } {
  const sorted = [...instances].sort((a, b) => a.rank - b.rank);
  const matrices = new Float32Array(sorted.length * 16);
  const colors = new Float32Array(sorted.length * 4);
  sorted.forEach((g, i) => {
    const c = Math.cos(g.yaw) * g.scale;
    const s = Math.sin(g.yaw) * g.scale;
    matrices.set([c, 0, -s, 0, 0, g.scale, 0, 0, s, 0, c, 0, g.x, g.y, g.z, 1], i * 16);
    // Brightness jitter from the rank's low digits; straw tint by dryness.
    const shade = 0.88 + ((g.rank * 977) % 1) * 0.24;
    colors.set(
      [
        shade * (1 + (DRY_TINT[0] - 1) * g.dry),
        shade * (1 + (DRY_TINT[1] - 1) * g.dry),
        shade * (1 + (DRY_TINT[2] - 1) * g.dry),
        1,
      ],
      i * 4,
    );
  });
  return { matrices, colors };
}

/** Instances to draw for a patch: tier density × a soft fade toward the edge of the range. */
export function visibleCount(total: number, density: number, distance: number, range: number): number {
  if (total === 0 || range <= 0 || distance >= range) return 0;
  const fadeStart = range * 0.6;
  const t = Math.min(1, Math.max(0, (distance - fadeStart) / (range - fadeStart)));
  const fade = 1 - t * t * (3 - 2 * t);
  return Math.min(total, Math.ceil(total * Math.min(1, Math.max(0, density)) * fade));
}
