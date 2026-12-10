import { Random } from '@reality/engine-core';
import type { TreeKind } from './vegetation.js';

/**
 * Renderer-free indexed triangle mesh: positions/normals xyz, colors rgba,
 * uvs (meters for bark, atlas space for foliage). Structurally identical to
 * the game client's MeshData, so it feeds Babylon's VertexData directly.
 */
export interface TreeMesh {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
  uvs?: number[];
}
type MeshData = TreeMesh;

type Vec3 = [number, number, number];

/** A rectangle of the foliage atlas in UV space (v up). */
export interface UvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * Layout of the foliage atlas (painted by web-runtime's createFoliageTexture), as canvas pixel
 * rectangles of a 1024 × 1024 image, top row first. UV v is 1 at the top row.
 */
export const FOLIAGE_ATLAS_SIZE = 1024;
export const FOLIAGE_REGIONS = {
  /** Leaf cluster on twigs, transparent around it. */
  broadleaf: { x: 0, y: 0, w: 512, h: 512 },
  /** Two spruce branch sprays (base on the left, tip on the right), transparent around them. */
  coniferA: { x: 512, y: 0, w: 512, h: 256 },
  coniferB: { x: 512, y: 256, w: 512, h: 256 },
  /** Opaque dense foliage for the crown cores. */
  coreBroadleaf: { x: 0, y: 512, w: 512, h: 512 },
  coreConifer: { x: 512, y: 512, w: 512, h: 512 },
} as const;
export type FoliageRegion = keyof typeof FOLIAGE_REGIONS;

export function regionUv(region: FoliageRegion): UvRect {
  const r = FOLIAGE_REGIONS[region];
  const s = FOLIAGE_ATLAS_SIZE;
  // Half a texel inset keeps bilinear filtering inside the region.
  return { u0: (r.x + 0.5) / s, u1: (r.x + r.w - 0.5) / s, v0: 1 - (r.y + r.h - 0.5) / s, v1: 1 - (r.y + 0.5) / s };
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

function emptyMesh(): MeshData {
  return { positions: [], normals: [], colors: [], indices: [], uvs: [] };
}

function pushVertex(mesh: MeshData, p: Vec3, n: Vec3, uv: [number, number], c: Vec3): number {
  mesh.positions.push(p[0], p[1], p[2]);
  mesh.normals.push(n[0], n[1], n[2]);
  mesh.uvs!.push(uv[0], uv[1]);
  mesh.colors.push(c[0], c[1], c[2], 1);
  return mesh.positions.length / 3 - 1;
}

/**
 * Pushes triangle (a, b, c) so that its winding faces along `outward`
 * (Babylon front face: (p1 − p0) × (p2 − p0) points against the visible side).
 */
function pushTriangle(mesh: MeshData, a: number, b: number, c: number, outward: Vec3): void {
  const p = (i: number): Vec3 => [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!];
  const facing = dot(cross(sub(p(b), p(a)), sub(p(c), p(a))), outward);
  if (facing > 0) mesh.indices.push(a, c, b);
  else mesh.indices.push(a, b, c);
}

/** Two unit vectors perpendicular to `axis` and to each other. */
function basis(axis: Vec3): [Vec3, Vec3] {
  const helper: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = normalize(cross(helper, axis));
  return [x, cross(axis, x)];
}

/**
 * Tapered tube from `start` to `end` with smooth radial normals; UVs in
 * meters (u around the circumference, v along the length), for bark.
 */
export function addTube(mesh: MeshData, start: Vec3, end: Vec3, r0: number, r1: number, segments: number, color: Vec3): void {
  const axisVector = sub(end, start);
  const length = Math.hypot(...axisVector);
  const axis = normalize(axisVector);
  const [bx, by] = basis(axis);
  const circumference = Math.PI * (r0 + r1);
  const rings: number[][] = [];
  for (const [t, r] of [[0, r0], [1, r1]] as const) {
    const centre = add(start, scale(axisVector, t));
    const ring: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const radial = add(scale(bx, Math.cos(a)), scale(by, Math.sin(a)));
      // Normal tilted by the taper so the shading follows the cone.
      const n = normalize(add(radial, scale(axis, (r0 - r1) / length)));
      ring.push(pushVertex(mesh, add(centre, scale(radial, r)), n, [(i / segments) * circumference, t * length], color));
    }
    rings.push(ring);
  }
  for (let i = 0; i < segments; i++) {
    const a = rings[0]![i]!;
    const b = rings[0]![i + 1]!;
    const c = rings[1]![i + 1]!;
    const d = rings[1]![i]!;
    const mid = (i + 0.5) / segments * Math.PI * 2;
    const outward = add(scale(bx, Math.cos(mid)), scale(by, Math.sin(mid)));
    pushTriangle(mesh, a, b, c, outward);
    pushTriangle(mesh, a, c, d, outward);
  }
}

/**
 * Flat card (double-sided in the material) centered at `centre`, spanning
 * ±`halfU` and ±`halfV`, textured with `uv`. Its vertex normals point away
 * from `lightCentre`, so the crown is lit like one soft volume instead of
 * many flat cards.
 */
function addCard(mesh: MeshData, centre: Vec3, halfU: Vec3, halfV: Vec3, uv: UvRect, lightCentre: Vec3, lightScale: Vec3, color: Vec3): void {
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const ids = corners.map(([su, sv]) => {
    const p = add(add(centre, scale(halfU, su)), scale(halfV, sv));
    const d = sub(p, lightCentre);
    const n = normalize([d[0] / lightScale[0], d[1] / lightScale[1] + 0.25, d[2] / lightScale[2]]);
    return pushVertex(mesh, p, n, [su < 0 ? uv.u0 : uv.u1, sv < 0 ? uv.v0 : uv.v1], color);
  });
  const facing = cross(halfU, halfV);
  pushTriangle(mesh, ids[0]!, ids[1]!, ids[2]!, facing);
  pushTriangle(mesh, ids[0]!, ids[2]!, ids[3]!, facing);
}

/**
 * Closed body of revolution (latitude rings × longitude segments) for the
 * opaque crown cores: `radiusAt(t)` gives the radius at height fraction t
 * (0 = bottom, 1 = top) between y0 and y1. UVs stay inside `uv`.
 */
function addRevolved(mesh: MeshData, y0: number, y1: number, radiusAt: (t: number) => number, rings: number, segments: number, uv: UvRect, color: Vec3): void {
  const grid: number[][] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const y = y0 + (y1 - y0) * t;
    const r = radiusAt(t);
    // Normal from the profile slope (numerical derivative).
    const dr = (radiusAt(Math.min(1, t + 0.01)) - radiusAt(Math.max(0, t - 0.01))) / ((Math.min(1, t + 0.01) - Math.max(0, t - 0.01)) * (y1 - y0));
    const row: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const radial: Vec3 = [Math.cos(a), 0, Math.sin(a)];
      const n = normalize([radial[0], -dr, radial[2]]);
      const u = uv.u0 + (uv.u1 - uv.u0) * (i / segments);
      const v = uv.v0 + (uv.v1 - uv.v0) * t;
      row.push(pushVertex(mesh, [radial[0] * r, y, radial[2] * r], n, [u, v], color));
    }
    grid.push(row);
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segments; i++) {
      const a = grid[j]![i]!;
      const b = grid[j]![i + 1]!;
      const c = grid[j + 1]![i + 1]!;
      const d = grid[j + 1]![i]!;
      const mid = ((i + 0.5) / segments) * Math.PI * 2;
      const tMid = (j + 0.5) / rings;
      const outward: Vec3 = [Math.cos(mid), tMid < 0.02 ? -1 : tMid > 0.98 ? 1 : 0, Math.sin(mid)];
      if (radiusAt(j / rings) > 1e-6 || radiusAt((j + 1) / rings) > 1e-6) {
        pushTriangle(mesh, a, b, c, outward);
        pushTriangle(mesh, a, c, d, outward);
      }
    }
  }
}

export interface TreeGeometry {
  /** Bark: trunk (and limbs), UVs in meters. */
  trunk: TreeMesh;
  /** Foliage: alpha-tested cards around an opaque core, UVs in the foliage atlas. */
  crown: TreeMesh;
}

const WHITE: Vec3 = [1, 1, 1];

function broadleaf(): TreeGeometry {
  const rng = new Random('tree-broadleaf');
  const trunk = emptyMesh();
  const crown = emptyMesh();
  addTube(trunk, [0, -0.2, 0], [0, 3.4, 0], 0.24, 0.15, 9, WHITE);
  // Limbs from the top of the trunk into the crown.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const start: Vec3 = [0, rng.range(2.4, 3.1), 0];
    const end: Vec3 = [Math.cos(a) * rng.range(1.0, 1.5), start[1] + rng.range(1.2, 1.8), Math.sin(a) * rng.range(1.0, 1.5)];
    addTube(trunk, start, end, 0.11, 0.05, 6, WHITE);
  }

  const centre: Vec3 = [0, 4.4, 0];
  const radii: Vec3 = [2.3, 1.9, 2.3];
  const core = regionUv('coreBroadleaf');
  // Opaque core: an ellipsoid inside the cards (keeps the crown closed at a distance).
  const coreMesh = emptyMesh();
  addRevolved(coreMesh, centre[1] - radii[1] * 0.6, centre[1] + radii[1] * 0.6, (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * radii[0] * 0.6, 8, 12, core, [0.8, 0.8, 0.8]);
  append(crown, coreMesh);

  const leaves = regionUv('broadleaf');
  for (let i = 0; i < 42; i++) {
    // Points spread through the outer part of the crown ellipsoid.
    const dir = normalize([rng.range(-1, 1), rng.range(-0.8, 1), rng.range(-1, 1)]);
    const reach = rng.range(0.55, 1.0);
    const p: Vec3 = [centre[0] + dir[0] * radii[0] * reach, centre[1] + dir[1] * radii[1] * reach, centre[2] + dir[2] * radii[2] * reach];
    const size = rng.range(0.8, 1.05);
    const yaw = rng.range(0, Math.PI * 2);
    const tilt = rng.range(-0.9, 0.9);
    const u: Vec3 = [Math.cos(yaw) * size, 0, Math.sin(yaw) * size];
    const v: Vec3 = scale(normalize([-Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)]), size * 0.95);
    const shade = rng.range(0.82, 1.12);
    addCard(crown, p, u, v, leaves, centre, radii, [shade, shade * rng.range(0.97, 1.03), shade * rng.range(0.9, 1.0)]);
  }
  return { trunk, crown };
}

function conifer(): TreeGeometry {
  const rng = new Random('tree-conifer');
  const trunk = emptyMesh();
  const crown = emptyMesh();
  const top = 7.4;
  addTube(trunk, [0, -0.2, 0], [0, top - 0.4, 0], 0.2, 0.04, 8, WHITE);

  const crownBottom = 1.4;
  const baseRadius = 1.75;
  const radiusAt = (y: number): number => baseRadius * Math.max(0, (top - y) / (top - crownBottom));
  const core = regionUv('coreConifer');
  const coreMesh = emptyMesh();
  addRevolved(coreMesh, crownBottom + 0.5, top - 0.5, (t) => radiusAt(crownBottom + 0.5 + t * (top - crownBottom - 1)) * 0.4, 6, 10, core, [0.8, 0.82, 0.8]);
  append(crown, coreMesh);

  // Whorls of drooping branch sprays, shorter toward the top.
  const axisCentre: Vec3 = [0, (crownBottom + top) / 2, 0];
  const lightScale: Vec3 = [baseRadius, (top - crownBottom) / 2, baseRadius];
  for (let y = crownBottom; y < top - 0.5; y += rng.range(0.42, 0.55)) {
    const length = radiusAt(y) * rng.range(0.95, 1.1) + 0.25;
    const count = Math.max(4, Math.round(5 + radiusAt(y) * 2));
    const phase = rng.range(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const a = phase + (i / count) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const out: Vec3 = [Math.cos(a), 0, Math.sin(a)];
      const droop = rng.range(0.25, 0.45);
      const along = normalize([out[0], -droop, out[2]]);
      const side = normalize(cross([0, 1, 0], out));
      const roll = rng.range(-0.5, 0.5);
      const width = Math.max(0.28, length * 0.42);
      const halfV = scale(normalize(add(scale(side, Math.cos(roll)), [0, Math.sin(roll), 0])), width / 2);
      const halfU = scale(along, length / 2);
      const centre = add([0, y, 0], halfU);
      const shade = rng.range(0.85, 1.1);
      addCard(crown, centre, halfU, halfV, regionUv(rng.chance(0.5) ? 'coniferA' : 'coniferB'), axisCentre, lightScale, [shade, shade, shade]);
    }
  }
  // Leader at the tip: two crossed sprays pointing up.
  for (const a of [0, Math.PI / 2]) {
    const halfU: Vec3 = [0, 0.45, 0];
    const halfV: Vec3 = [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2];
    addCard(crown, [0, top - 0.35, 0], halfU, halfV, regionUv('coniferA'), axisCentre, lightScale, WHITE);
  }
  return { trunk, crown };
}

function append(target: MeshData, source: MeshData): void {
  const offset = target.positions.length / 3;
  target.positions.push(...source.positions);
  target.normals.push(...source.normals);
  target.colors.push(...source.colors);
  target.uvs!.push(...source.uvs!);
  target.indices.push(...source.indices.map((i) => i + offset));
}

function translate(mesh: MeshData, d: Vec3): MeshData {
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i]! += d[0];
    mesh.positions[i + 1]! += d[1];
    mesh.positions[i + 2]! += d[2];
  }
  return mesh;
}

/** Rain-forest trees: a tall canopy emergent and a smaller understory tree. */
export type TropicalTreeKind = 'canopy' | 'understory';
/**
 * `full` near the player; `far` for distant ridges: the same silhouette
 * (same trunk, limbs and clump positions) with fewer cards and coarser cores.
 */
export type TreeDetail = 'full' | 'far';

const DETAIL: Record<TreeDetail, { cards: number; coreRings: number; coreSegments: number; trunkSegments: number; branchSegments: number }> = {
  full: { cards: 1, coreRings: 4, coreSegments: 8, trunkSegments: 10, branchSegments: 6 },
  far: { cards: 0.4, coreRings: 2, coreSegments: 6, trunkSegments: 6, branchSegments: 4 },
};

interface TropicalShape {
  trunkTop: number;
  r0: number;
  r1: number;
  buttresses: number;
  limbs: number;
  limbReach: [number, number];
  limbRise: [number, number];
  /** Leaf clump radius (xz) at each limb end; the top clump is 1.2× as wide. */
  clump: number;
  cardsPerClump: number;
  cardSize: [number, number];
}

const TROPICAL: Record<TropicalTreeKind, TropicalShape> = {
  canopy: { trunkTop: 11, r0: 0.45, r1: 0.26, buttresses: 4, limbs: 5, limbReach: [2.4, 3.6], limbRise: [1.2, 2.0], clump: 1.9, cardsPerClump: 17, cardSize: [1.1, 1.5] },
  understory: { trunkTop: 4.6, r0: 0.22, r1: 0.13, buttresses: 0, limbs: 3, limbReach: [1.1, 1.7], limbRise: [0.8, 1.3], clump: 1.3, cardsPerClump: 15, cardSize: [0.8, 1.05] },
};

/**
 * Rain-forest tree at scale 1, base at y = 0 (deterministic): straight trunk
 * (the canopy tree with buttress roots), limbs fanning out near the top and a
 * wide, flat, umbrella crown built from leaf clumps (alpha-tested cards
 * around opaque flattened cores) at the limb ends and on top.
 */
export function buildTropicalTreeGeometry(kind: TropicalTreeKind, detail: TreeDetail = 'full'): TreeGeometry {
  const shape = TROPICAL[kind];
  const level = DETAIL[detail];
  const cardsPerClump = Math.max(4, Math.round(shape.cardsPerClump * level.cards));
  const rng = new Random(`tree-tropical-${kind}`);
  const trunk = emptyMesh();
  const crown = emptyMesh();
  const top = shape.trunkTop;
  addTube(trunk, [0, -0.3, 0], [0, top, 0], shape.r0, shape.r1, level.trunkSegments, WHITE);
  // Buttress roots: flaring struts from the lower trunk into the ground.
  for (let i = 0; i < shape.buttresses; i++) {
    const a = (i / shape.buttresses) * Math.PI * 2 + rng.range(-0.35, 0.35);
    const out = rng.range(1.0, 1.5);
    addTube(trunk, [Math.cos(a) * out, -0.3, Math.sin(a) * out], [Math.cos(a) * 0.15, rng.range(1.8, 2.6), Math.sin(a) * 0.15], 0.2, 0.08, level.branchSegments, WHITE);
  }

  // Clump centres: the end of every limb and one above the trunk.
  const clumps: Array<{ c: Vec3; r: number }> = [];
  const phase = rng.range(0, Math.PI * 2);
  for (let i = 0; i < shape.limbs; i++) {
    const a = phase + (i / shape.limbs) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const reach = rng.range(shape.limbReach[0], shape.limbReach[1]);
    const start: Vec3 = [0, top - rng.range(0.4, 1.4), 0];
    const end: Vec3 = [Math.cos(a) * reach, start[1] + rng.range(shape.limbRise[0], shape.limbRise[1]), Math.sin(a) * reach];
    addTube(trunk, start, end, shape.r1 * 0.75, shape.r1 * 0.3, level.branchSegments, WHITE);
    clumps.push({ c: [end[0], end[1] + 0.35, end[2]], r: shape.clump * rng.range(0.85, 1.1) });
  }
  clumps.push({ c: [0, top + 1.3, 0], r: shape.clump * 1.2 });

  // One light volume for the whole crown, so all clumps shade as one canopy.
  let reachMax = 0;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const { c, r } of clumps) {
    reachMax = Math.max(reachMax, Math.hypot(c[0], c[2]) + r);
    yMin = Math.min(yMin, c[1] - r * 0.55);
    yMax = Math.max(yMax, c[1] + r * 0.55);
  }
  const lightCentre: Vec3 = [0, (yMin + yMax) / 2, 0];
  const lightScale: Vec3 = [reachMax, (yMax - yMin) / 2 + 0.5, reachMax];

  const core = regionUv('coreBroadleaf');
  const leaves = regionUv('broadleaf');
  for (const { c, r } of clumps) {
    const height = r * 0.55;
    // Opaque, flattened core keeps the clump closed at a distance.
    const coreMesh = emptyMesh();
    addRevolved(coreMesh, -height * 0.6, height * 0.6, (t) => Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * r * 0.62, level.coreRings, level.coreSegments, core, [0.78, 0.8, 0.74]);
    append(crown, translate(coreMesh, c));
    // The full card set is always drawn from the random stream, so both details share one layout.
    for (let i = 0; i < shape.cardsPerClump; i++) {
      // Mostly the upper and outer part: the canopy is lit from above.
      const dir = normalize([rng.range(-1, 1), rng.range(-0.55, 1), rng.range(-1, 1)]);
      const reach = rng.range(0.55, 1.0);
      const p: Vec3 = [c[0] + dir[0] * r * reach, c[1] + dir[1] * height * reach, c[2] + dir[2] * r * reach];
      const size = rng.range(shape.cardSize[0], shape.cardSize[1]);
      const yaw = rng.range(0, Math.PI * 2);
      // Flatter cards than the temperate broadleaf: a layered, umbrella-like crown.
      const tilt = rng.range(0.5, 1.45) * (rng.chance(0.5) ? 1 : -1);
      const u: Vec3 = [Math.cos(yaw) * size, 0, Math.sin(yaw) * size];
      const v: Vec3 = scale(normalize([-Math.sin(yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(yaw) * Math.sin(tilt)]), size * 0.95);
      const shade = rng.range(0.78, 1.1);
      const color: Vec3 = [shade * rng.range(0.88, 0.98), shade, shade * rng.range(0.8, 0.92)];
      // Far detail keeps the larger cards' share by taking every n-th card of the full set.
      if (i % Math.round(shape.cardsPerClump / cardsPerClump) === 0 || detail === 'full') addCard(crown, p, u, v, leaves, lightCentre, lightScale, color);
    }
  }
  return { trunk, crown };
}

/** Tree of one kind at scale 1, base at y = 0 (deterministic). */
export function buildTreeGeometry(kind: TreeKind): TreeGeometry {
  return kind === 'conifer' ? conifer() : broadleaf();
}
