import { ROOF_COLORS, WALL_COLORS, type Facing, type HouseSpec, type VillagePlan } from '@reality/world-engine';
import { planarUv } from './photoMaterials.js';

/** Flat-shaded, vertex-colored triangle mesh data (Babylon layout, linear RGBA colors). */
export interface MeshData {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
  /** World-planar texture coordinates in meters (see `planarUv`), when the mesh is textured. */
  uvs?: number[];
}

/** Village surfaces, one material (and one mesh) each. */
export const VILLAGE_SURFACES = ['plaster', 'roof', 'wood', 'stone', 'glass', 'water'] as const;
export type VillageSurface = (typeof VILLAGE_SURFACES)[number];
export type VillageMeshes = Record<VillageSurface, MeshData>;

export function emptyVillageMeshes(): VillageMeshes {
  const meshes = {} as VillageMeshes;
  for (const s of VILLAGE_SURFACES) meshes[s] = { positions: [], normals: [], colors: [], indices: [], uvs: [] };
  return meshes;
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

/**
 * Vertex colors. Plaster and roof are tinted photo textures (the color is the
 * surface's average color); wood and stone keep their photo colors, scaled by
 * a brightness; glass and water are untextured.
 */
export const PALETTE = {
  walls: ['#e8dcc4', '#d8c39a', '#c99f78', '#efeee8'].map(linear),
  roofs: ['#8a3b2a', '#5e4a40', '#4b5763'].map(linear),
  roofUnderside: [0.55, 0.55, 0.55],
  door: [1, 1, 1],
  timber: [0.6, 0.6, 0.6],
  frame: [0.85, 0.85, 0.85],
  window: linear('#2b3846'),
  stone: [1, 1, 1],
  sill: [1.15, 1.15, 1.15],
  water: linear('#24323c'),
} as const satisfies Record<string, Rgb | readonly Rgb[]>;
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
    if (mesh.uvs) mesh.uvs.push(...planarUv(p, n));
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
/** Top of the stone plinth above the base, and how far it stands out of the wall. */
const PLINTH_TOP = 0.5;
const PLINTH_OUT = 0.05;
const DOOR_HALF_WIDTH = 0.6;
const DOOR_HEIGHT = 2.1;
const WINDOW_HALF_WIDTH = 0.45;
const WINDOW_HEIGHT = 0.85;

/**
 * One house in a local frame: u along the street (ridge direction), v from
 * the front (−depth/2, door side) to the back, y up from the base.
 */
export function addHouse(meshes: VillageMeshes, h: HouseSpec): void {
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
  const { plaster, roof: roofMesh, wood, stone, glass } = meshes;

  /** Axis-aligned (local frame) quad on a wall plane: side = front | back at v = ±(D + out), left | right at u = ±(F + out). */
  type Side = 'front' | 'back' | 'left' | 'right';
  const wallQuad = (mesh: MeshData, side: Side, a0: number, a1: number, y0q: number, y1q: number, out: number, color: Rgb): void => {
    if (side === 'front' || side === 'back') {
      const s = side === 'front' ? -1 : 1;
      const v = s * (D + out);
      addPolygon(mesh, [at(a0, y0q, v), at(a1, y0q, v), at(a1, y1q, v), at(a0, y1q, v)], dir(0, 0, s), color);
    } else {
      const s = side === 'left' ? -1 : 1;
      const u = s * (F + out);
      addPolygon(mesh, [at(u, y0q, a0), at(u, y0q, a1), at(u, y1q, a1), at(u, y1q, a0)], dir(s, 0, 0), color);
    }
  };
  /** Top face of a ledge standing `out` out of a wall at height y. */
  const ledgeTop = (mesh: MeshData, side: Side, a0: number, a1: number, y: number, out: number, color: Rgb): void => {
    if (side === 'front' || side === 'back') {
      const s = side === 'front' ? -1 : 1;
      addPolygon(mesh, [at(a0, y, s * D), at(a1, y, s * D), at(a1, y, s * (D + out)), at(a0, y, s * (D + out))], [0, 1, 0], color);
    } else {
      const s = side === 'left' ? -1 : 1;
      addPolygon(mesh, [at(s * F, y, a0), at(s * F, y, a1), at(s * (F + out), y, a1), at(s * (F + out), y, a0)], [0, 1, 0], color);
    }
  };

  // Plastered walls: front, back, and the two gable ends (rectangle + triangle up to the ridge).
  addPolygon(plaster, [at(-F, y0, -D), at(F, y0, -D), at(F, H, -D), at(-F, H, -D)], dir(0, 0, -1), wall);
  addPolygon(plaster, [at(-F, y0, D), at(F, y0, D), at(F, H, D), at(-F, H, D)], dir(0, 0, 1), wall);
  for (const s of [-1, 1]) {
    addPolygon(plaster, [at(s * F, y0, -D), at(s * F, y0, D), at(s * F, H, D), at(s * F, H + R, 0), at(s * F, H, -D)], dir(s, 0, 0), wall);
  }

  // Stone plinth around the base (open at the door), with its top ledge.
  const o = PLINTH_OUT;
  for (const [a0, a1] of [[-F - o, -DOOR_HALF_WIDTH - 0.12], [DOOR_HALF_WIDTH + 0.12, F + o]] as const) {
    wallQuad(stone, 'front', a0, a1, y0, PLINTH_TOP, o, PALETTE.stone);
    ledgeTop(stone, 'front', a0, a1, PLINTH_TOP, o, PALETTE.stone);
  }
  wallQuad(stone, 'back', -F - o, F + o, y0, PLINTH_TOP, o, PALETTE.stone);
  ledgeTop(stone, 'back', -F - o, F + o, PLINTH_TOP, o, PALETTE.stone);
  for (const side of ['left', 'right'] as const) {
    wallQuad(stone, side, -D - o, D + o, y0, PLINTH_TOP, o, PALETTE.stone);
    ledgeTop(stone, side, -D - o, D + o, PLINTH_TOP, o, PALETTE.stone);
  }
  // Doorstep.
  addPolygon(stone, [at(-DOOR_HALF_WIDTH - 0.15, 0.12, -D), at(DOOR_HALF_WIDTH + 0.15, 0.12, -D), at(DOOR_HALF_WIDTH + 0.15, 0.12, -D - 0.45), at(-DOOR_HALF_WIDTH - 0.15, 0.12, -D - 0.45)], [0, 1, 0], PALETTE.stone);
  wallQuad(stone, 'front', -DOOR_HALF_WIDTH - 0.15, DOOR_HALF_WIDTH + 0.15, y0, 0.12, 0.45, PALETTE.stone);

  // Timber: corner posts and an eave beam along front and back.
  const beam = 0.2;
  const t = 0.07; // how far timber stands out of the plaster
  for (const s of [-1, 1]) {
    wallQuad(wood, 'front', s * F - (s > 0 ? beam : 0), s * F + (s < 0 ? beam : 0), PLINTH_TOP, H, t, PALETTE.timber);
    wallQuad(wood, 'back', s * F - (s > 0 ? beam : 0), s * F + (s < 0 ? beam : 0), PLINTH_TOP, H, t, PALETTE.timber);
    wallQuad(wood, s < 0 ? 'left' : 'right', -D, -D + beam, PLINTH_TOP, H, t, PALETTE.timber);
    wallQuad(wood, s < 0 ? 'left' : 'right', D - beam, D, PLINTH_TOP, H, t, PALETTE.timber);
  }
  for (const side of ['front', 'back'] as const) wallQuad(wood, side, -F, F, H - beam, H, t, PALETTE.timber);

  // Door: planks in a frame.
  const e = 0.03;
  wallQuad(wood, 'front', -DOOR_HALF_WIDTH, DOOR_HALF_WIDTH, 0.12, DOOR_HEIGHT, e, PALETTE.door);
  const fw = 0.1;
  wallQuad(wood, 'front', -DOOR_HALF_WIDTH - fw, -DOOR_HALF_WIDTH, 0.12, DOOR_HEIGHT + fw, t, PALETTE.frame);
  wallQuad(wood, 'front', DOOR_HALF_WIDTH, DOOR_HALF_WIDTH + fw, 0.12, DOOR_HEIGHT + fw, t, PALETTE.frame);
  wallQuad(wood, 'front', -DOOR_HALF_WIDTH, DOOR_HALF_WIDTH, DOOR_HEIGHT, DOOR_HEIGHT + fw, t, PALETTE.frame);

  // Windows: glass pane, wooden frame with a cross, stone sill.
  const window = (a: number, y: number, side: Side): void => {
    const w = WINDOW_HALF_WIDTH;
    const top = y + WINDOW_HEIGHT;
    wallQuad(glass, side, a - w, a + w, y, top, e, PALETTE.window);
    const k = 0.07;
    wallQuad(wood, side, a - w - k, a - w, y, top, 0.06, PALETTE.frame);
    wallQuad(wood, side, a + w, a + w + k, y, top, 0.06, PALETTE.frame);
    wallQuad(wood, side, a - w, a + w, top, top + k, 0.06, PALETTE.frame);
    wallQuad(wood, side, a - w, a + w, y - 0.02, y, 0.06, PALETTE.frame);
    wallQuad(wood, side, a - 0.03, a + 0.03, y, top, 0.05, PALETTE.frame);
    wallQuad(wood, side, a - w, a + w, y + WINDOW_HEIGHT * 0.55 - 0.03, y + WINDOW_HEIGHT * 0.55 + 0.03, 0.05, PALETTE.frame);
    wallQuad(stone, side, a - w - 0.1, a + w + 0.1, y - 0.1, y - 0.02, 0.12, PALETTE.sill);
    ledgeTop(stone, side, a - w - 0.1, a + w + 0.1, y - 0.02, 0.12, PALETTE.sill);
  };
  const rows = H > 4.5 ? [1.1, 3.9] : [1.1];
  for (const y of rows) {
    for (const a of [-F / 2 - 0.3, F / 2 + 0.3]) window(a, y, 'front');
    if (y > 2) window(0, y, 'front');
    window(0, y, 'back');
    window(0, y, 'left');
    window(0, y, 'right');
  }

  // Gable roof: two tiled slopes with overhang, plank undersides, fascia boards at the eaves
  // and barge boards along the gables (the roof's visible thickness).
  const slope = R / D;
  const eaveY = H - OVERHANG * slope;
  const board = 0.18;
  for (const s of [-1, 1]) {
    const quad: Vec3[] = [at(-F - OVERHANG, H + R, 0), at(F + OVERHANG, H + R, 0), at(F + OVERHANG, eaveY, s * (D + OVERHANG)), at(-F - OVERHANG, eaveY, s * (D + OVERHANG))];
    const up = dir(0, D, s * R); // perpendicular to the slope, pointing up and outward
    addPolygon(roofMesh, quad, up, roof);
    const under = quad.map((p) => [p[0], p[1] - 0.02, p[2]] as Vec3);
    addPolygon(wood, under, [-up[0], -up[1], -up[2]], PALETTE.roofUnderside);
    const v = s * (D + OVERHANG);
    addPolygon(wood, [at(-F - OVERHANG, eaveY - board, v), at(F + OVERHANG, eaveY - board, v), at(F + OVERHANG, eaveY, v), at(-F - OVERHANG, eaveY, v)], dir(0, 0, s), PALETTE.timber);
    for (const g of [-1, 1]) {
      const u = g * (F + OVERHANG);
      addPolygon(wood, [at(u, H + R - board, 0), at(u, H + R, 0), at(u, eaveY, v), at(u, eaveY - board, v)], dir(g, 0, 0), PALETTE.timber);
    }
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
    for (const [normal, quad] of sides) addPolygon(stone, quad, normal, PALETTE.stone);
  }
}

/** Octagonal stone well with dark water on top. */
export function addWell(meshes: VillageMeshes, well: VillagePlan['well']): void {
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
    addPolygon(meshes.stone, [[x0, well.y - FOUNDATION, z0], [x1, well.y - FOUNDATION, z1], [x1, well.y + height, z1], [x0, well.y + height, z0]], mid, PALETTE.stone);
  }
  addPolygon(meshes.water, ring.map(([x, z]) => [x, well.y + height, z] as Vec3), [0, 1, 0], PALETTE.water);
}

export function buildVillageGeometry(plan: VillagePlan): VillageMeshes {
  const meshes = emptyVillageMeshes();
  for (const house of plan.houses) addHouse(meshes, house);
  addWell(meshes, plan.well);
  return meshes;
}
