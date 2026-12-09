import { ROOF_COLORS, WALL_COLORS, type Facing, type HouseSpec, type VillagePlan } from '@reality/world-engine';

/** Flat-shaded, vertex-colored triangle mesh data (Babylon layout, linear RGBA colors). */
export interface MeshData {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}

type Vec3 = readonly [number, number, number];
type Rgb = readonly [number, number, number];

/** sRGB hex → linear RGB (vertex colors are not gamma-corrected by the material). */
function linear(hex: string): Rgb {
  const v = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [channel((v >> 16) & 255), channel((v >> 8) & 255), channel(v & 255)];
}

export const PALETTE = {
  walls: ['#e8dcc4', '#d8c39a', '#c99f78', '#efeee8'].map(linear),
  roofs: ['#8a3b2a', '#5e4a40', '#4b5763'].map(linear),
  roofUnderside: linear('#3a2c25'),
  door: linear('#5b3b25'),
  window: linear('#2b3846'),
  chimney: linear('#857a70'),
  wellStone: linear('#8f8a80'),
  water: linear('#24323c'),
} as const;
if (PALETTE.walls.length !== WALL_COLORS || PALETTE.roofs.length !== ROOF_COLORS) {
  throw new Error('village palette does not match the planner color counts');
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Appends a planar convex polygon facing `outward`. Winding follows Babylon's
 * front-face convention (the one of CreateGround): (p1 − p0) × (p2 − p0)
 * points *against* the visible side, so the order is flipped when needed.
 */
export function addPolygon(mesh: MeshData, points: readonly Vec3[], outward: Vec3, color: Rgb): void {
  const n = normalize(outward);
  const ordered = dot(cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!)), n) > 0 ? [...points].reverse() : points;
  const base = mesh.positions.length / 3;
  for (const p of ordered) {
    mesh.positions.push(p[0], p[1], p[2]);
    mesh.normals.push(n[0], n[1], n[2]);
    mesh.colors.push(color[0], color[1], color[2], 1);
  }
  for (let i = 1; i < ordered.length - 1; i++) mesh.indices.push(base, base + i, base + i + 1);
}

const FRONT: Record<Facing, Vec3> = {
  north: [0, 0, 1],
  east: [1, 0, 0],
  south: [0, 0, -1],
  west: [-1, 0, 0],
};

/** Below the base the walls continue into the ground, so no gap shows on uneven ground. */
const FOUNDATION = 0.4;
const OVERHANG = 0.45;

/**
 * One house in a local frame: u along the street (ridge direction), v from
 * the front (−depth/2, door side) to the back, y up from the base.
 */
export function addHouse(mesh: MeshData, h: HouseSpec): void {
  const f = FRONT[h.facing];
  const vAxis: Vec3 = [-f[0], 0, -f[2]];
  const uAxis: Vec3 = [-f[2], 0, f[0]];
  const at = (u: number, y: number, v: number): Vec3 => [
    h.x + uAxis[0] * u + vAxis[0] * v,
    h.y + y,
    h.z + uAxis[2] * u + vAxis[2] * v,
  ];
  const dir = (u: number, y: number, v: number): Vec3 => [uAxis[0] * u + vAxis[0] * v, y, uAxis[2] * u + vAxis[2] * v];
  const F = h.frontage / 2;
  const D = h.depth / 2;
  const H = h.wallHeight;
  const R = h.roofHeight;
  const wall = PALETTE.walls[h.wallColor % WALL_COLORS]!;
  const roof = PALETTE.roofs[h.roofColor % ROOF_COLORS]!;
  const y0 = -FOUNDATION;

  // Walls: front, back, and the two gable ends (rectangle + triangle up to the ridge).
  addPolygon(mesh, [at(-F, y0, -D), at(F, y0, -D), at(F, H, -D), at(-F, H, -D)], dir(0, 0, -1), wall);
  addPolygon(mesh, [at(-F, y0, D), at(F, y0, D), at(F, H, D), at(-F, H, D)], dir(0, 0, 1), wall);
  for (const s of [-1, 1]) {
    addPolygon(mesh, [at(s * F, y0, -D), at(s * F, y0, D), at(s * F, H, D), at(s * F, H + R, 0), at(s * F, H, -D)], dir(s, 0, 0), wall);
  }

  // Gable roof: two slopes with overhang, plus their undersides.
  const slope = R / D;
  const eaveY = H - OVERHANG * slope;
  for (const s of [-1, 1]) {
    const quad: Vec3[] = [at(-F - OVERHANG, H + R, 0), at(F + OVERHANG, H + R, 0), at(F + OVERHANG, eaveY, s * (D + OVERHANG)), at(-F - OVERHANG, eaveY, s * (D + OVERHANG))];
    const up = dir(0, D, s * R); // perpendicular to the slope, pointing up and outward
    addPolygon(mesh, quad, up, roof);
    addPolygon(mesh, quad, [-up[0], -up[1], -up[2]], PALETTE.roofUnderside);
  }

  // Door and windows: thin quads just in front of the walls.
  const e = 0.03;
  addPolygon(mesh, [at(-0.6, 0, -D - e), at(0.6, 0, -D - e), at(0.6, 2.1, -D - e), at(-0.6, 2.1, -D - e)], dir(0, 0, -1), PALETTE.door);
  const window = (u: number, y: number, side: 'front' | 'back' | 'left' | 'right'): void => {
    const w = 0.45;
    const corners: [number, number][] = [
      [-w, 0],
      [w, 0],
      [w, 0.85],
      [-w, 0.85],
    ];
    if (side === 'front' || side === 'back') {
      const v = side === 'front' ? -D - e : D + e;
      addPolygon(mesh, corners.map(([du, dy]) => at(u + du, y + dy, v)), dir(0, 0, side === 'front' ? -1 : 1), PALETTE.window);
    } else {
      const s = side === 'left' ? -1 : 1;
      addPolygon(mesh, corners.map(([dv, dy]) => at(s * (F + e), y + dy, u + dv)), dir(s, 0, 0), PALETTE.window);
    }
  };
  const rows = H > 4.5 ? [1.1, 3.9] : [1.1];
  for (const y of rows) {
    for (const u of [-F / 2 - 0.3, F / 2 + 0.3]) window(u, y, 'front');
    if (y > 2) window(0, y, 'front');
    window(0, y, 'back');
    window(0, y, 'left');
    window(0, y, 'right');
  }

  // Chimney on the back slope, from below the roof surface to above the ridge.
  if (h.chimney) {
    const cu = F / 2;
    const cv = D / 2;
    const c = 0.32;
    const bottom = H + R * (1 - (cv + c) / D) - 0.1;
    const top = H + R + 0.6;
    const sides: [Vec3, Vec3[]][] = [
      [dir(0, 0, -1), [at(cu - c, bottom, cv - c), at(cu + c, bottom, cv - c), at(cu + c, top, cv - c), at(cu - c, top, cv - c)]],
      [dir(0, 0, 1), [at(cu - c, bottom, cv + c), at(cu + c, bottom, cv + c), at(cu + c, top, cv + c), at(cu - c, top, cv + c)]],
      [dir(-1, 0, 0), [at(cu - c, bottom, cv - c), at(cu - c, bottom, cv + c), at(cu - c, top, cv + c), at(cu - c, top, cv - c)]],
      [dir(1, 0, 0), [at(cu + c, bottom, cv - c), at(cu + c, bottom, cv + c), at(cu + c, top, cv + c), at(cu + c, top, cv - c)]],
      [[0, 1, 0], [at(cu - c, top, cv - c), at(cu + c, top, cv - c), at(cu + c, top, cv + c), at(cu - c, top, cv + c)]],
    ];
    for (const [normal, quad] of sides) addPolygon(mesh, quad, normal, PALETTE.chimney);
  }
}

/** Octagonal stone well with dark water on top. */
export function addWell(mesh: MeshData, well: VillagePlan['well']): void {
  const n = 8;
  const height = 0.9;
  const ring: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    ring.push([well.x + Math.cos(a) * well.radius, well.z + Math.sin(a) * well.radius]);
  }
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const mid: Vec3 = [(x0 + x1) / 2 - well.x, 0, (z0 + z1) / 2 - well.z];
    addPolygon(mesh, [[x0, well.y - FOUNDATION, z0], [x1, well.y - FOUNDATION, z1], [x1, well.y + height, z1], [x0, well.y + height, z0]], mid, PALETTE.wellStone);
  }
  addPolygon(mesh, ring.map(([x, z]) => [x, well.y + height, z] as Vec3), [0, 1, 0], PALETTE.water);
}

export function buildVillageGeometry(plan: VillagePlan): MeshData {
  const mesh: MeshData = { positions: [], normals: [], colors: [], indices: [] };
  for (const house of plan.houses) addHouse(mesh, house);
  addWell(mesh, plan.well);
  return mesh;
}
