/**
 * Body mesh for a Character DNA, in the rest pose: smooth, closed surfaces
 * lofted through cross-section rings (legs, torso, arms, neck, head, hands,
 * shoes, hair) plus small face parts. Rings near a joint are bound to the two
 * bones meeting there (blended skinning), so knees, elbows, shoulders and
 * hips bend without gaps. Vertex-colored, one mesh per character = one draw
 * call, animated on the GPU by the skeleton.
 */
import type { CharacterDna } from './dna.js';
import { BONE, BONE_COUNT, createPose, restOffsets, rigDimensions, solvePose, type BoneName, type RigDimensions } from './rig.js';

export interface BodyGeometry {
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGBA (vertex colors are not gamma-corrected by the material). */
  colors: Float32Array;
  indices: Uint32Array;
  /** Four bone indices and weights per vertex (Babylon's skinning layout); at most two are used. */
  boneIndices: Float32Array;
  boneWeights: Float32Array;
  dimensions: RigDimensions;
  /** Rest offsets of the bones (see `restOffsets`). */
  offsets: Float32Array;
}

type Vec3 = [number, number, number];

/** sRGB `#rrggbb` → linear RGB. */
export function linearColor(hex: string): Vec3 {
  const v = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [channel((v >> 16) & 255), channel((v >> 8) & 255), channel(v & 255)];
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Skin binding of a ring: `a` with weight `w`, `b` with 1 − w. */
interface Binding {
  a: BoneName;
  b?: BoneName;
  w?: number;
}

/** One cross-section of a loft. */
interface Ring {
  centre: Vec3;
  /** Radii along the ring's two in-plane axes. */
  r1: number;
  r2: number;
  color: Vec3 | ((c: number, s: number) => Vec3);
  bind: Binding;
  /** Superellipse exponent: 2 = ellipse, larger = boxier. Default 2. */
  power?: number;
}

/** Growing mesh buffers. */
class MeshBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  readonly bones: number[] = [];
  readonly weights: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(p: Vec3, color: Vec3, bind: Binding): number {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(0, 0, 0);
    this.colors.push(color[0], color[1], color[2], 1);
    const w = bind.b === undefined ? 1 : (bind.w ?? 0.5);
    this.bones.push(BONE[bind.a], bind.b === undefined ? 0 : BONE[bind.b], 0, 0);
    this.weights.push(w, 1 - w, 0, 0);
    return this.vertexCount - 1;
  }

  position(i: number): Vec3 {
    return [this.positions[i * 3]!, this.positions[i * 3 + 1]!, this.positions[i * 3 + 2]!];
  }

  /** Adds triangle (a, b, c) wound to face `outward` and accumulates its normal into its vertices. */
  triangle(a: number, b: number, c: number, outward: Vec3): void {
    const pa = this.position(a);
    let n = cross(sub(this.position(b), pa), sub(this.position(c), pa));
    // Babylon front face: (p1 − p0) × (p2 − p0) points against the visible side.
    if (dot(n, outward) > 0) {
      this.indices.push(a, c, b);
    } else {
      this.indices.push(a, b, c);
      n = scale(n, -1);
    }
    // n now points outward; area-weighted accumulation.
    for (const i of [a, b, c]) {
      this.normals[i * 3] = this.normals[i * 3]! + n[0];
      this.normals[i * 3 + 1] = this.normals[i * 3 + 1]! + n[1];
      this.normals[i * 3 + 2] = this.normals[i * 3 + 2]! + n[2];
    }
  }

  normalizeFrom(first: number): void {
    for (let i = first; i < this.vertexCount; i++) {
      const n = normalize([this.normals[i * 3]!, this.normals[i * 3 + 1]!, this.normals[i * 3 + 2]!]);
      this.normals.splice(i * 3, 3, n[0], n[1], n[2]);
    }
  }
}

function ringPoint(ring: Ring, axis1: Vec3, axis2: Vec3, angle: number): [Vec3, number, number] {
  const p = ring.power ?? 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const e = 2 / p;
  const x = Math.sign(c) * Math.abs(c) ** e;
  const y = Math.sign(s) * Math.abs(s) ** e;
  return [add(ring.centre, add(scale(axis1, x * ring.r1), scale(axis2, y * ring.r2))), c, s];
}

/**
 * Closed tube through `rings` (in order), each ring spanned by `axis1` /
 * `axis2`; both ends are closed with a pole `capStart` / `capEnd` meters
 * beyond the end ring along the tube. Smooth normals.
 */
function loft(mesh: MeshBuilder, rings: Ring[], axis1: Vec3, axis2: Vec3, segments: number, capStart: number, capEnd: number): void {
  const first = mesh.vertexCount;
  const ids: number[][] = rings.map((ring) =>
    Array.from({ length: segments }, (_, i) => {
      const angle = (i / segments) * Math.PI * 2;
      const [p, c, s] = ringPoint(ring, axis1, axis2, angle);
      const color = typeof ring.color === 'function' ? ring.color(c, s) : ring.color;
      return mesh.vertex(p, color, ring.bind);
    }),
  );
  for (let j = 0; j < rings.length - 1; j++) {
    const mid = mix(rings[j]!.centre, rings[j + 1]!.centre, 0.5);
    for (let i = 0; i < segments; i++) {
      const a = ids[j]![i]!;
      const b = ids[j]![(i + 1) % segments]!;
      const c = ids[j + 1]![(i + 1) % segments]!;
      const d = ids[j + 1]![i]!;
      const centroid = scale(add(add(mesh.position(a), mesh.position(b)), add(mesh.position(c), mesh.position(d))), 0.25);
      const outward = sub(centroid, mid);
      mesh.triangle(a, b, c, outward);
      mesh.triangle(a, c, d, outward);
    }
  }
  const cap = (j: number, towards: number, length: number): void => {
    const ring = rings[j]!;
    // Pole straight out of the ring plane, away from the neighbouring ring.
    const planeNormal = normalize(cross(axis1, axis2));
    const along = dot(planeNormal, sub(ring.centre, rings[towards]!.centre)) >= 0 ? planeNormal : scale(planeNormal, -1);
    const colorAt = typeof ring.color === 'function' ? ring.color(0, 0) : ring.color;
    const pole = mesh.vertex(add(ring.centre, scale(along, length)), colorAt, ring.bind);
    for (let i = 0; i < segments; i++) {
      mesh.triangle(ids[j]![i]!, ids[j]![(i + 1) % segments]!, pole, along);
    }
  };
  cap(0, 1, capStart);
  cap(rings.length - 1, rings.length - 2, capEnd);
  mesh.normalizeFrom(first);
}

/** Small closed ellipsoid (eyes, ears, …) as a loft of rings along `up`. */
function ellipsoid(mesh: MeshBuilder, centre: Vec3, radii: Vec3, color: Vec3, bind: Binding, segments = 8): void {
  const rings: Ring[] = [];
  const steps = 4;
  for (let j = 1; j < steps; j++) {
    const t = (j / steps) * 2 - 1; // −1 … 1 along y
    const k = Math.sqrt(1 - t * t);
    rings.push({ centre: [centre[0], centre[1] + t * radii[1], centre[2]], r1: radii[0] * k, r2: radii[2] * k, color, bind });
  }
  const capLength = radii[1] * (1 - 0.5);
  loft(mesh, rings, [1, 0, 0], [0, 0, 1], segments, capLength, capLength);
}

/**
 * Head profile, relative to the head joint (top of the neck): at height
 * fraction t of the head (0 = chin, 1 = crown) the skull spans ±rx sideways
 * and from `back` to `front` along +Z; all as fractions of the head width.
 */
interface HeadKey {
  t: number;
  rx: number;
  front: number;
  back: number;
}
const HEAD_KEYS: readonly HeadKey[] = [
  { t: 0.0, rx: 0.13, front: 0.44, back: 0.16 },
  { t: 0.07, rx: 0.3, front: 0.52, back: -0.12 },
  { t: 0.17, rx: 0.41, front: 0.55, back: -0.34 },
  { t: 0.3, rx: 0.46, front: 0.56, back: -0.5 },
  { t: 0.45, rx: 0.485, front: 0.58, back: -0.62 },
  { t: 0.6, rx: 0.5, front: 0.57, back: -0.68 },
  { t: 0.74, rx: 0.5, front: 0.53, back: -0.68 },
  { t: 0.85, rx: 0.45, front: 0.44, back: -0.6 },
  { t: 0.92, rx: 0.33, front: 0.3, back: -0.45 },
];
/** Height fraction of the crown pole. */
const HEAD_CROWN = 0.965;

/** Head ring as centre (cz) and radii (rx, rz), fractions of the head width. */
interface HeadRing {
  t: number;
  rx: number;
  rz: number;
  cz: number;
}

/** Catmull-Rom through the head keys (smooth silhouette); below the chin: a hair column behind the neck. */
function headRingAt(t: number): HeadRing {
  const keys = HEAD_KEYS;
  if (t < keys[0]!.t) return { t, rx: 0.47, rz: 0.42, cz: -0.28 };
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1]!.t) i++;
  const k0 = keys[Math.max(0, i - 1)]!;
  const k1 = keys[i]!;
  const k2 = keys[i + 1]!;
  const k3 = keys[Math.min(keys.length - 1, i + 2)]!;
  const u = Math.min(1, (t - k1.t) / (k2.t - k1.t));
  const cr = (a: number, b: number, c: number, d: number): number =>
    0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  const rx = cr(k0.rx, k1.rx, k2.rx, k3.rx);
  const front = cr(k0.front, k1.front, k2.front, k3.front);
  const back = cr(k0.back, k1.back, k2.back, k3.back);
  return { t, rx, rz: (front - back) / 2, cz: (front + back) / 2 };
}

/** Head ring heights for the skull loft. */
const HEAD_RING_TS: readonly number[] = [0, 0.035, 0.07, 0.12, 0.17, 0.23, 0.3, 0.37, 0.45, 0.52, 0.6, 0.67, 0.74, 0.8, 0.85, 0.89, 0.92];

const SCLERA = linearColor('#d9d2c6');
const IRIS = linearColor('#5b4330');
const PUPIL = linearColor('#0e0b0a');
const BELT = linearColor('#2a221c');
const SOLE = linearColor('#2b2622');

/** Builds the body mesh for a DNA (rest pose, character frame: feet at y = 0, facing +Z). */
export function buildBodyGeometry(dna: CharacterDna): BodyGeometry {
  const d = rigDimensions(dna);
  const offsets = restOffsets(d);
  const rest = solvePose(offsets, createPose());
  const J = (bone: BoneName): Vec3 => {
    const i = BONE[bone] * 3;
    return [rest.positions[i]!, rest.positions[i + 1]!, rest.positions[i + 2]!];
  };
  const skin = linearColor(dna.skin);
  const shirt = linearColor(dna.shirt);
  const pants = linearColor(dna.pants);
  const shoes = linearColor(dna.shoes);
  const hair = linearColor(dna.hair);
  const lips = mix(skin, linearColor('#9c4a44'), 0.45);
  const mesh = new MeshBuilder();
  const X: Vec3 = [1, 0, 0];
  const Y: Vec3 = [0, 1, 0];
  const Z: Vec3 = [0, 0, 1];

  // --- Torso: crotch to collar, pants → belt → shirt -----------------------
  const hips = J('hips');
  const spine = J('spine');
  const chest = J('chest');
  const neck = J('neck');
  const head = J('head');
  const shoulderY = J('upperArm.R')[1];
  const td = d.torsoDepth;
  const ch = d.chestHalfWidth;
  const hipWidth = d.hipOffset + d.thighWidth * 0.62;
  const at = (y: number, z = 0): Vec3 => [0, y, z];
  loft(
    mesh,
    [
      { centre: at(hips[1] - d.pelvis * 0.5), r1: d.hipOffset + d.thighWidth * 0.3, r2: td * 0.4, color: pants, bind: { a: 'hips' } },
      { centre: at(hips[1] - d.pelvis * 0.12), r1: hipWidth, r2: td * 0.52, color: pants, bind: { a: 'hips' } },
      { centre: at(hips[1] + d.pelvis * 0.42), r1: ch * 0.9, r2: td * 0.49, color: pants, bind: { a: 'hips' } },
      { centre: at(hips[1] + d.pelvis * 0.46), r1: ch * 0.91, r2: td * 0.5, color: BELT, bind: { a: 'hips' } },
      { centre: at(hips[1] + d.pelvis * 0.74), r1: ch * 0.89, r2: td * 0.5, color: BELT, bind: { a: 'hips', b: 'spine', w: 0.7 } },
      { centre: at(hips[1] + d.pelvis * 0.78), r1: ch * 0.88, r2: td * 0.49, color: shirt, bind: { a: 'hips', b: 'spine', w: 0.6 } },
      { centre: at(spine[1] + d.spine * 0.45), r1: ch * 0.84, r2: td * 0.47, color: shirt, bind: { a: 'spine' } },
      { centre: at(chest[1] + d.chest * 0.08, 0.004), r1: ch * 0.95, r2: td * 0.53, color: shirt, bind: { a: 'spine', b: 'chest', w: 0.5 } },
      { centre: at(chest[1] + d.chest * 0.5, 0.008), r1: ch * 0.99, r2: td * 0.58, color: shirt, bind: { a: 'chest' } },
      { centre: at(shoulderY - d.upperArmWidth * 0.2, 0), r1: d.shoulderOffset * 0.93, r2: td * 0.5, color: shirt, bind: { a: 'chest' }, power: 2.6 },
      { centre: at(shoulderY + d.upperArmWidth * 0.25, -0.005), r1: d.shoulderOffset * 0.8, r2: td * 0.42, color: shirt, bind: { a: 'chest' }, power: 2.4 },
      { centre: at(neck[1] - d.neck * 0.05, -0.01), r1: d.headWidth * 0.62, r2: td * 0.3, color: shirt, bind: { a: 'chest' }, power: 2.2 },
      { centre: at(neck[1] + d.neck * 0.12, -0.01), r1: d.headWidth * 0.4, r2: d.headWidth * 0.36, color: shirt, bind: { a: 'chest', b: 'neck', w: 0.6 } },
    ],
    X,
    Z,
    18,
    d.pelvis * 0.08,
    0.005,
  );

  // --- Neck ----------------------------------------------------------------
  const neckR = d.headWidth * 0.33;
  loft(
    mesh,
    [
      { centre: at(neck[1] - d.neck * 0.2, -0.01), r1: neckR * 1.1, r2: neckR, color: skin, bind: { a: 'chest', b: 'neck', w: 0.5 } },
      { centre: at(neck[1] + d.neck * 0.5, -0.012), r1: neckR, r2: neckR * 0.95, color: skin, bind: { a: 'neck' } },
      { centre: at(head[1] + d.head * 0.12, -0.09 * d.headWidth), r1: neckR * 0.92, r2: neckR * 0.98, color: skin, bind: { a: 'neck', b: 'head', w: 0.4 } },
      { centre: at(head[1] + d.head * 0.24, -0.16 * d.headWidth), r1: neckR * 0.9, r2: neckR * 0.95, color: skin, bind: { a: 'head' } },
    ],
    X,
    Z,
    10,
    0.01,
    0.01,
  );

  // --- Head ------------------------------------------------------------------
  const w = d.headWidth;
  const h = d.head;
  const headRing = (t: number): Ring => {
    const r = headRingAt(t);
    return { centre: [0, head[1] + t * h, r.cz * w], r1: r.rx * w, r2: r.rz * w, color: skin, bind: { a: 'head' } };
  };
  loft(mesh, HEAD_RING_TS.map(headRing), X, Z, 24, h * 0.02, (HEAD_CROWN - 0.92) * h);
  /** Front surface z of the skull at height fraction t and sideways offset x (meters). */
  const faceZ = (t: number, x = 0): number => {
    const r = headRingAt(t);
    const k = Math.min(1, Math.abs(x) / (r.rx * w));
    return (r.cz + r.rz * Math.sqrt(1 - k * k)) * w;
  };
  // Eyes: eyeball (white, iris, pupil) set into the face, upper lid in skin color.
  const eyeT = 0.55;
  const eyeY = head[1] + eyeT * h;
  const browColor = dna.hairStyle === 'bald' ? mix(skin, hair, 0.5) : mix(hair, skin, 0.15);
  for (const side of [-1, 1]) {
    const ex = side * w * 0.19;
    const eyeR = w * 0.075;
    const ez = faceZ(eyeT, ex) - eyeR + w * 0.012;
    ellipsoid(mesh, [ex, eyeY, ez], [eyeR, eyeR * 0.8, eyeR], SCLERA, { a: 'head' }, 10);
    ellipsoid(mesh, [ex, eyeY, ez + eyeR * 0.84], [eyeR * 0.5, eyeR * 0.5, eyeR * 0.22], IRIS, { a: 'head' }, 10);
    ellipsoid(mesh, [ex, eyeY, ez + eyeR * 0.98], [eyeR * 0.22, eyeR * 0.22, eyeR * 0.12], PUPIL, { a: 'head' }, 8);
    // Upper lid: covers the top of the eyeball.
    ellipsoid(mesh, [ex, eyeY + eyeR * 0.42, ez + eyeR * 0.08], [eyeR * 1.12, eyeR * 0.5, eyeR * 1.02], mix(skin, [0.25, 0.12, 0.1], 0.12), { a: 'head' }, 10);
    // Eyebrow: a thin bar following the brow ridge.
    loft(
      mesh,
      [-1, -0.33, 0.33, 1].map((k) => {
        const x = ex + k * w * 0.09;
        const t = eyeT + 0.085 - (side * k < 0 ? 0 : Math.abs(k) * 0.012);
        return {
          centre: [x, head[1] + t * h, faceZ(t, x) - w * 0.004] as Vec3,
          r1: h * 0.011 * (1 - Math.abs(k) * 0.3),
          r2: w * 0.018,
          color: browColor,
          bind: { a: 'head' as BoneName },
        };
      }),
      Y,
      Z,
      5,
      w * 0.012,
      w * 0.012,
    );
    // Ear: flat oval on the side of the head, between eye and nose height.
    const earT = 0.47;
    const r = headRingAt(earT);
    ellipsoid(mesh, [side * (r.rx + 0.03) * w, head[1] + earT * h, (r.cz - 0.04) * w], [w * 0.045, h * 0.1, w * 0.09], mix(skin, [0.5, 0.2, 0.18], 0.08), { a: 'head' });
  }
  // Nose: bridge between the eyes, down and forward to the tip, wider at the nostrils.
  const noseColor = mix(skin, [0.6, 0.25, 0.22], 0.06);
  loft(
    mesh,
    [
      { t: 0.53, r1: 0.04, r2: 0.03, dz: -0.035 },
      { t: 0.46, r1: 0.05, r2: 0.04, dz: 0.015 },
      { t: 0.4, r1: 0.065, r2: 0.055, dz: 0.06 },
      { t: 0.365, r1: 0.1, r2: 0.05, dz: 0.04 },
    ].map((k) => ({ centre: [0, head[1] + k.t * h, faceZ(k.t) + k.dz * w] as Vec3, r1: k.r1 * w, r2: k.r2 * w, color: noseColor, bind: { a: 'head' as BoneName } })),
    X,
    Z,
    10,
    w * 0.02,
    h * 0.012,
  );
  // Mouth: lips as a short horizontal tube following the face curve.
  const mouthT = 0.27;
  loft(
    mesh,
    [-1, -0.5, 0, 0.5, 1].map((k) => {
      const x = k * w * 0.13;
      return {
        centre: [x, head[1] + mouthT * h + Math.abs(k) * h * 0.006, faceZ(mouthT, x) - w * 0.012] as Vec3,
        r1: h * (0.02 - Math.abs(k) * 0.009),
        r2: w * 0.028,
        color: lips,
        bind: { a: 'head' as BoneName },
      };
    }),
    Y,
    Z,
    6,
    w * 0.01,
    w * 0.01,
  );

  // --- Hair: a shell over the skull, cut lower at the back (and, long, down to the shoulders) ---
  if (dna.hairStyle !== 'bald') {
    const long = dna.hairStyle === 'long';
    const front = 0.8;
    const sides = long ? 0.05 : 0.5;
    const back = long ? -0.75 : 0.3;
    const segments = 20;
    const rows = 9;
    const cutAt = (angle: number): number => {
      // angle 0 = straight ahead (+Z), π = back.
      const c = Math.cos(angle);
      return sides + (front - sides) * Math.max(0, c) ** 2 + (back - sides) * Math.max(0, -c) ** 1.5;
    };
    const first = mesh.vertexCount;
    const grid: number[][] = [];
    for (let j = 0; j < rows; j++) {
      const row: number[] = [];
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const cut = cutAt(angle);
        const t = cut + (0.92 - cut) * (j / (rows - 1)) ** 0.8;
        const r = headRingAt(t);
        const grow = 1.08 + (t < 0.05 ? 0.12 : 0);
        // Ring axes X (sideways) and Z (forward); angle 0 points along +Z.
        const p: Vec3 = [Math.sin(angle) * r.rx * w * grow, head[1] + t * h, r.cz * w + Math.cos(angle) * r.rz * w * grow];
        const shade = 0.85 + 0.15 * (j / (rows - 1));
        row.push(mesh.vertex(p, scale(hair, shade), { a: 'head' }));
      }
      grid.push(row);
    }
    const centre: Vec3 = [0, head[1] + 0.55 * h, 0];
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < segments; i++) {
        const a = grid[j]![i]!;
        const b = grid[j]![(i + 1) % segments]!;
        const c = grid[j + 1]![(i + 1) % segments]!;
        const e = grid[j + 1]![i]!;
        const pa = mesh.position(a);
        const outward = normalize([pa[0] - centre[0], Math.max(0, pa[1] - centre[1]) * 0.5, pa[2] - centre[2]]);
        mesh.triangle(a, b, c, outward);
        mesh.triangle(a, c, e, outward);
      }
    }
    const crown = mesh.vertex([0, head[1] + h, headRingAt(0.92).cz * w], hair, { a: 'head' });
    for (let i = 0; i < segments; i++) mesh.triangle(grid[rows - 1]![i]!, grid[rows - 1]![(i + 1) % segments]!, crown, Y);
    mesh.normalizeFrom(first);
  }

  // --- Arms and hands -----------------------------------------------------------
  const longSleeves = dna.sleeves === 'long';
  for (const side of ['L', 'R'] as const) {
    const shoulder = J(`upperArm.${side}`);
    const elbow = J(`lowerArm.${side}`);
    const wrist = J(`hand.${side}`);
    const ua = d.upperArmWidth;
    const fa = d.forearmWidth;
    const upper: BoneName = `upperArm.${side}`;
    const lower: BoneName = `lowerArm.${side}`;
    const hand: BoneName = `hand.${side}`;
    // The rig's shoulder joints sit wide; the arm hangs a little closer to the chest (a rigid offset in bone space).
    const inward = side === 'L' ? 1 : -1; // toward the body's center line
    const armX = shoulder[0] + inward * ua * 0.24;
    const ax = (y: number): Vec3 => [armX, y, shoulder[2]];
    const sleeveEnd = shoulder[1] - d.upperArm * 0.45;
    const armRings: Ring[] = [
      { centre: ax(shoulder[1] - ua * 0.05), r1: ua * 0.36, r2: ua * 0.4, color: shirt, bind: { a: 'chest', b: upper, w: 0.5 } },
      { centre: ax(shoulder[1] - ua * 0.35), r1: ua * 0.46, r2: ua * 0.49, color: shirt, bind: { a: upper, b: 'chest', w: 0.8 } },
      { centre: ax(shoulder[1] - d.upperArm * 0.3), r1: ua * 0.45, r2: ua * 0.46, color: shirt, bind: { a: upper } },
    ];
    if (!longSleeves) {
      armRings.push(
        { centre: ax(sleeveEnd), r1: ua * 0.46, r2: ua * 0.47, color: shirt, bind: { a: upper } },
        { centre: ax(sleeveEnd - 0.004), r1: ua * 0.39, r2: ua * 0.4, color: skin, bind: { a: upper } },
      );
    }
    const sleeve = longSleeves ? shirt : skin;
    armRings.push(
      { centre: ax(elbow[1] + d.upperArm * 0.12), r1: ua * 0.38, r2: ua * 0.39, color: sleeve, bind: { a: upper } },
      { centre: ax(elbow[1]), r1: fa * 0.52, r2: fa * 0.5, color: sleeve, bind: { a: upper, b: lower, w: 0.5 } },
      { centre: ax(elbow[1] - d.forearm * 0.25), r1: fa * 0.56, r2: fa * 0.52, color: sleeve, bind: { a: lower } },
      { centre: ax(wrist[1] + d.forearm * 0.12), r1: fa * 0.38, r2: fa * 0.36, color: sleeve, bind: { a: lower } },
    );
    if (longSleeves) {
      armRings.push(
        { centre: ax(wrist[1] + d.forearm * 0.06), r1: fa * 0.38, r2: fa * 0.36, color: shirt, bind: { a: lower, b: hand, w: 0.8 } },
        { centre: ax(wrist[1] + d.forearm * 0.06 - 0.004), r1: fa * 0.33, r2: fa * 0.32, color: skin, bind: { a: lower, b: hand, w: 0.8 } },
      );
    }
    armRings.push({ centre: ax(wrist[1]), r1: fa * 0.33, r2: fa * 0.34, color: skin, bind: { a: lower, b: hand, w: 0.5 } });
    loft(mesh, armRings, X, Z, 12, ua * 0.18, fa * 0.1);

    // Hand: a mitten with the palm facing the thigh, fingers slightly curled forward, and a thumb.
    const hl = d.hand;
    const hx = (y: number, z: number): Vec3 => [armX, y, wrist[2] + z];
    loft(
      mesh,
      [
        { centre: hx(wrist[1] + 0.01, 0), r1: fa * 0.28, r2: fa * 0.36, color: skin, bind: { a: hand, b: lower, w: 0.7 } },
        { centre: hx(wrist[1] - hl * 0.3, fa * 0.03), r1: fa * 0.25, r2: fa * 0.6, color: skin, bind: { a: hand } },
        { centre: hx(wrist[1] - hl * 0.52, fa * 0.06), r1: fa * 0.23, r2: fa * 0.58, color: skin, bind: { a: hand } },
        { centre: hx(wrist[1] - hl * 0.8, fa * 0.16), r1: fa * 0.19, r2: fa * 0.5, color: skin, bind: { a: hand } },
      ],
      X,
      Z,
      10,
      0.005,
      hl * 0.18,
    );
    const thumbBase: Vec3 = [armX + inward * fa * 0.12, wrist[1] - hl * 0.2, wrist[2] + fa * 0.42];
    const thumbTip: Vec3 = [armX + inward * fa * 0.18, wrist[1] - hl * 0.58, wrist[2] + fa * 0.78];
    const thumbAxis = normalize(sub(thumbTip, thumbBase));
    const t1 = normalize(cross(thumbAxis, X));
    const t2 = normalize(cross(t1, thumbAxis));
    loft(
      mesh,
      [
        { centre: thumbBase, r1: fa * 0.17, r2: fa * 0.15, color: skin, bind: { a: hand } },
        { centre: mix(thumbBase, thumbTip, 0.5), r1: fa * 0.14, r2: fa * 0.13, color: skin, bind: { a: hand } },
        { centre: thumbTip, r1: fa * 0.12, r2: fa * 0.11, color: skin, bind: { a: hand } },
      ],
      t1,
      t2,
      6,
      0.004,
      fa * 0.1,
    );
  }

  // --- Legs and shoes --------------------------------------------------------------
  for (const side of ['L', 'R'] as const) {
    const hip = J(`upperLeg.${side}`);
    const knee = J(`lowerLeg.${side}`);
    const ankle = J(`foot.${side}`);
    const tw = d.thighWidth;
    const sw = d.shinWidth;
    const upper: BoneName = `upperLeg.${side}`;
    const lower: BoneName = `lowerLeg.${side}`;
    const foot: BoneName = `foot.${side}`;
    const lx = (y: number, z = 0): Vec3 => [hip[0], y, hip[2] + z];
    loft(
      mesh,
      [
        { centre: lx(hip[1] + d.pelvis * 0.25), r1: tw * 0.48, r2: tw * 0.5, color: pants, bind: { a: 'hips', b: upper, w: 0.6 } },
        { centre: lx(hip[1] - d.thigh * 0.1), r1: tw * 0.6, r2: tw * 0.63, color: pants, bind: { a: upper, b: 'hips', w: 0.85 } },
        { centre: lx(hip[1] - d.thigh * 0.45, 0.004), r1: tw * 0.53, r2: tw * 0.57, color: pants, bind: { a: upper } },
        { centre: lx(knee[1] + d.thigh * 0.14), r1: sw * 0.6, r2: sw * 0.6, color: pants, bind: { a: upper } },
        { centre: lx(knee[1], 0.004), r1: sw * 0.57, r2: sw * 0.6, color: pants, bind: { a: upper, b: lower, w: 0.5 } },
        { centre: lx(knee[1] - d.shin * 0.28, -sw * 0.06), r1: sw * 0.58, r2: sw * 0.64, color: pants, bind: { a: lower } },
        { centre: lx(ankle[1] + d.shin * 0.15), r1: sw * 0.42, r2: sw * 0.44, color: pants, bind: { a: lower } },
        { centre: lx(ankle[1] + d.footHeight * 0.3), r1: sw * 0.4, r2: sw * 0.42, color: pants, bind: { a: lower, b: foot, w: 0.6 } },
      ],
      X,
      Z,
      12,
      0.01,
      0.01,
    );
    // Shoe: lofted from the heel to the toe; flat sole (y = ankle − footHeight), darker underneath.
    const L = d.footLength;
    const fh = d.footHeight;
    const sole = ankle[1] - fh;
    const shoeRing = (z: number, halfHeight: number, halfWidth: number): Ring => ({
      centre: [ankle[0], sole + halfHeight, ankle[2] + z],
      r1: halfWidth,
      r2: halfHeight,
      color: (_c: number, s: number) => (s < -0.75 ? SOLE : shoes),
      bind: { a: foot },
      power: 3.2,
    });
    loft(
      mesh,
      [
        shoeRing(-0.22 * L, (fh + 0.05) / 2, sw * 0.42),
        shoeRing(-0.08 * L, (fh + 0.055) / 2, sw * 0.5),
        shoeRing(0.22 * L, (fh + 0.03) / 2, sw * 0.56),
        shoeRing(0.5 * L, fh * 0.6, sw * 0.6),
        shoeRing(0.66 * L, fh * 0.5, sw * 0.52),
      ],
      X,
      Y,
      12,
      0.03 * L,
      0.09 * L,
    );
  }

  if (BONE_COUNT > 256) throw new Error('Too many bones');
  return {
    positions: Float32Array.from(mesh.positions),
    normals: Float32Array.from(mesh.normals),
    colors: Float32Array.from(mesh.colors),
    indices: Uint32Array.from(mesh.indices),
    boneIndices: Float32Array.from(mesh.bones),
    boneWeights: Float32Array.from(mesh.weights),
    dimensions: d,
    offsets,
  };
}
