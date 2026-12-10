import {
  BONE,
  buildBodyGeometry,
  createPose,
  solvePose,
  type BodyGeometry,
  type BoneName,
  type CharacterDna,
  type Pose,
  type WorldPose,
} from '@reality/character-engine';
import type { SoldierLook } from './data.js';

/**
 * Renderer-free soldier bodies on the character engine: an undersuit body
 * from Character DNA plus armour plates, helmet and rifle, all skinned to the
 * same 17-bone rig (every armour vertex follows exactly one bone). The result
 * is two meshes per soldier – lit (vertex colours) and glow (visor, lamps) –
 * sharing one skeleton.
 */

export type SoldierExtra = 'none' | 'antenna' | 'sniper';

type Vec3 = [number, number, number];

export interface SkinnedMesh {
  positions: number[];
  normals: number[];
  /** RGBA in gamma (sRGB) space, like every Kohorte figure: in linear space the dark undersuit turns black. */
  colors: number[];
  indices: number[];
  /** Four bone indices / weights per vertex (Babylon's skinning layout). */
  boneIndices: number[];
  boneWeights: number[];
}

export interface SoldierBody {
  dna: CharacterDna;
  body: BodyGeometry;
  /** Lit mesh: the DNA body (colours converted to sRGB) followed by the armour. */
  lit: SkinnedMesh;
  /** Armour alone (also contained in `lit`). */
  armor: SkinnedMesh;
  glow: SkinnedMesh;
  /** Arm rotations of the rifle-holding pose (overrides the locomotion arms). */
  hold: Pose;
  /** Uniform scale of the whole figure (the brute is larger than any DNA allows). */
  scale: number;
}

const UNDERSUIT = '#25292a';
const DARK = '#17191a';
const GUNMETAL = '#1c1f21';
const POUCH = '#3b403a';

/** Build and height per squad member, so the three read differently at a distance. */
const FRAME: Record<SoldierExtra, { height: number; build: number }> = {
  none: { height: 1.86, build: 1.14 },
  antenna: { height: 1.8, build: 1.02 },
  sniper: { height: 1.83, build: 0.92 },
};

export function soldierDna(extra: SoldierExtra): CharacterDna {
  const frame = FRAME[extra];
  return {
    version: 1,
    height: frame.height,
    build: frame.build,
    headScale: 1,
    legRatio: 1,
    hairStyle: 'bald',
    sleeves: 'long',
    skin: UNDERSUIT,
    hair: UNDERSUIT,
    shirt: UNDERSUIT,
    pants: UNDERSUIT,
    shoes: DARK,
  };
}

/** Arms forward around the rifle: right hand at the grip, left hand under the barrel. */
export const HOLD_ARMS: Partial<Record<BoneName, Vec3>> = {
  'upperArm.R': [-0.15, -0.35, 0],
  'lowerArm.R': [-1.3, 0, 0],
  'hand.R': [0, 0, 0],
  'upperArm.L': [-0.85, 0.7, 0],
  'lowerArm.L': [-0.6, 0, 0],
  'hand.L': [0, 0, 0],
};

export function holdPose(): Pose {
  const pose = createPose();
  for (const [bone, r] of Object.entries(HOLD_ARMS) as Array<[BoneName, Vec3]>) pose.rotations.set(r, BONE[bone] * 3);
  return pose;
}

/** Copies the holding arms into a (locomotion) pose. */
export function applyHold(pose: Pose, hold: Pose): void {
  for (const bone of Object.keys(HOLD_ARMS) as BoneName[]) {
    const i = BONE[bone] * 3;
    pose.rotations[i] = hold.rotations[i]!;
    pose.rotations[i + 1] = hold.rotations[i + 1]!;
    pose.rotations[i + 2] = hold.rotations[i + 2]!;
  }
}

function emptySkinned(): SkinnedMesh {
  return { positions: [], normals: [], colors: [], indices: [], boneIndices: [], boneWeights: [] };
}

/**
 * Collects armour parts. Parts are given either in a bone's local frame at
 * rest (`local*`: relative to the joint, the arm hanging down) or in the
 * character frame of the holding pose (`posed*`: e.g. the rifle in front of
 * the chest); both are stored in rest space, bound to that bone with weight 1.
 */
class ArmorBuilder {
  readonly lit = emptySkinned();
  readonly glow = emptySkinned();
  private readonly rest: WorldPose;
  private readonly posed: WorldPose;

  constructor(offsets: Float32Array, hold: Pose) {
    this.rest = solvePose(offsets, createPose());
    this.posed = solvePose(offsets, hold);
  }

  joint(bone: BoneName, pose: 'rest' | 'posed' = 'rest'): Vec3 {
    const p = (pose === 'rest' ? this.rest : this.posed).positions;
    const i = BONE[bone] * 3;
    return [p[i]!, p[i + 1]!, p[i + 2]!];
  }

  /** Box in the bone's rest frame: centre relative to the joint, half extents, optional pitch about X. */
  localBox(bone: BoneName, centre: Vec3, half: Vec3, color: string, glow = false, pitch = 0): void {
    const j = this.joint(bone);
    this.box(bone, (p) => [p[0] + j[0], p[1] + j[1], p[2] + j[2]], (n) => n, centre, half, color, glow, pitch);
  }

  /** Box placed in the character frame of the holding pose, bound to `bone`. */
  posedBox(bone: BoneName, centre: Vec3, half: Vec3, color: string, glow = false, pitch = 0): void {
    const toRest = this.posedToRest(bone);
    this.box(bone, toRest.point, toRest.dir, centre, half, color, glow, pitch);
  }

  /** Ellipsoid in the bone's rest frame (`yMin` > −1 cuts the bottom off, e.g. an open helmet). */
  localEllipsoid(bone: BoneName, centre: Vec3, radii: Vec3, color: string, rings = 6, segments = 10, yMin = -1): void {
    const j = this.joint(bone);
    const mesh = this.lit;
    const rgb = srgbColor(color);
    const base = mesh.positions.length / 3;
    for (let r = 0; r <= rings; r++) {
      // Latitude from yMin (−1 = bottom pole) to the top pole.
      const y = yMin + ((1 - yMin) * r) / rings;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      for (let s = 0; s <= segments; s++) {
        const a = (s / segments) * Math.PI * 2;
        const unit: Vec3 = [Math.cos(a) * ring, y, Math.sin(a) * ring];
        const n = normalize([unit[0] / radii[0], unit[1] / radii[1], unit[2] / radii[2]]);
        this.vertex(mesh, [j[0] + centre[0] + unit[0] * radii[0], j[1] + centre[1] + unit[1] * radii[1], j[2] + centre[2] + unit[2] * radii[2]], n, rgb, bone);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segments; s++) {
        const a = base + r * (segments + 1) + s;
        const b = a + segments + 1;
        // Outward-facing winding (Babylon: clockwise seen from outside).
        mesh.indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  private posedToRest(bone: BoneName): { point: (p: Vec3) => Vec3; dir: (d: Vec3) => Vec3 } {
    const i = BONE[bone];
    const r = this.posed.rotations.subarray(i * 9, i * 9 + 9);
    const jp = this.joint(bone, 'posed');
    const jr = this.joint(bone, 'rest');
    // Row vectors: world = local · R, so local = world · Rᵀ (R is orthonormal).
    const dir = (d: Vec3): Vec3 => [
      d[0] * r[0]! + d[1] * r[1]! + d[2] * r[2]!,
      d[0] * r[3]! + d[1] * r[4]! + d[2] * r[5]!,
      d[0] * r[6]! + d[1] * r[7]! + d[2] * r[8]!,
    ];
    const point = (p: Vec3): Vec3 => {
      const l = dir([p[0] - jp[0], p[1] - jp[1], p[2] - jp[2]]);
      return [jr[0] + l[0], jr[1] + l[1], jr[2] + l[2]];
    };
    return { point, dir };
  }

  private vertex(mesh: SkinnedMesh, p: Vec3, n: Vec3, rgb: Vec3, bone: BoneName): number {
    mesh.positions.push(p[0], p[1], p[2]);
    mesh.normals.push(n[0], n[1], n[2]);
    mesh.colors.push(rgb[0], rgb[1], rgb[2], 1);
    mesh.boneIndices.push(BONE[bone], 0, 0, 0);
    mesh.boneWeights.push(1, 0, 0, 0);
    return mesh.positions.length / 3 - 1;
  }

  private box(bone: BoneName, point: (p: Vec3) => Vec3, dir: (d: Vec3) => Vec3, centre: Vec3, half: Vec3, color: string, glow: boolean, pitch: number): void {
    const mesh = glow ? this.glow : this.lit;
    const rgb = srgbColor(color);
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    // Pitch about X (positive tips +Z down), as Babylon's rotation.x.
    const rot = (v: Vec3): Vec3 => [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
    const faces: Array<{ n: Vec3; u: Vec3; v: Vec3 }> = [
      { n: [1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
      { n: [-1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
      { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
      { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
      { n: [0, 0, 1], u: [-1, 0, 0], v: [0, 1, 0] },
      { n: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
    ];
    for (const f of faces) {
      const ids = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([a, b]) => {
        const local: Vec3 = [
          (f.n[0] + f.u[0] * a! + f.v[0] * b!) * half[0],
          (f.n[1] + f.u[1] * a! + f.v[1] * b!) * half[1],
          (f.n[2] + f.u[2] * a! + f.v[2] * b!) * half[2],
        ];
        const r = rot(local);
        return this.vertex(mesh, point([centre[0] + r[0], centre[1] + r[1], centre[2] + r[2]]), dir(rot(f.n)), rgb, bone);
      });
      // Babylon's front face: (p1 − p0) × (p2 − p0) points against the outward normal.
      const uv = [f.u[1] * f.v[2] - f.u[2] * f.v[1], f.u[2] * f.v[0] - f.u[0] * f.v[2], f.u[0] * f.v[1] - f.u[1] * f.v[0]];
      if (uv[0]! * f.n[0] + uv[1]! * f.n[1] + uv[2]! * f.n[2] > 0) mesh.indices.push(ids[0]!, ids[2]!, ids[1]!, ids[0]!, ids[3]!, ids[2]!);
      else mesh.indices.push(ids[0]!, ids[1]!, ids[2]!, ids[0]!, ids[2]!, ids[3]!);
    }
  }
}

/** `#rrggbb` → sRGB channels 0…1. */
function srgbColor(hex: string): Vec3 {
  const v = Number.parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** One lit mesh: the DNA body (linear colours → sRGB) and the armour after it. */
function mergeLit(body: BodyGeometry, armor: SkinnedMesh): SkinnedMesh {
  const colors = Array.from(body.colors, (c, i) => (i % 4 === 3 ? c : toSrgb(c)));
  const offset = body.positions.length / 3;
  return {
    positions: [...body.positions, ...armor.positions],
    normals: [...body.normals, ...armor.normals],
    colors: [...colors, ...armor.colors],
    indices: [...body.indices, ...armor.indices.map((i) => i + offset)],
    boneIndices: [...body.boneIndices, ...armor.boneIndices],
    boneWeights: [...body.boneWeights, ...armor.boneWeights],
  };
}

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

interface RifleColors {
  body: string;
  grip: string;
  accent: string;
  muzzle: string;
}

/** Rifle in the holding pose: grip at the right hand, barrel forward, bound to the right hand. */
function rifle(m: ArmorBuilder, c: RifleColors, length = 1, scope = false): void {
  const grip = m.joint('hand.R', 'posed');
  const gx = grip[0] - 0.02;
  const gy = grip[1] - 0.05;
  const gz = grip[2];
  m.posedBox('hand.R', [gx, gy + 0.06, gz + 0.22 * length], [0.04, 0.05, 0.42 * length], c.body);
  m.posedBox('hand.R', [gx, gy - 0.04, gz + 0.02], [0.03, 0.09, 0.035], c.grip);
  m.posedBox('hand.R', [gx, gy + 0.04, gz - 0.24], [0.035, 0.06, 0.12], c.grip);
  m.posedBox('hand.R', [gx, gy + 0.13, gz + 0.12], [0.03, 0.03, 0.12], c.accent);
  m.posedBox('hand.R', [gx, gy + 0.065, gz + 0.22 * length + 0.43 * length], [0.014, 0.014, 0.014], c.muzzle, true);
  if (scope) {
    m.posedBox('hand.R', [gx, gy + 0.06, gz + 0.85], [0.02, 0.02, 0.24], c.grip);
    m.posedBox('hand.R', [gx, gy + 0.15, gz + 0.1], [0.04, 0.04, 0.12], c.grip);
  }
}

/** Undersuit body, armour, helmet and rifle for one squad look (deterministic). */
export function buildSoldierBody(look: SoldierLook, extra: SoldierExtra): SoldierBody {
  const dna = soldierDna(extra);
  const body = buildBodyGeometry(dna);
  const d = body.dimensions;
  const hold = holdPose();
  const m = new ArmorBuilder(body.offsets, hold);
  const ar = look.armor;
  const w = d.headWidth;
  const h = d.head;

  // Helmet: a rounded dome over the whole head, dark face plate, glowing T-visor, crest stripe.
  m.localEllipsoid('head', [0, h * 0.56, 0.01], [w * 0.64, h * 0.6, w * 0.76], ar, 8, 14, -0.5);
  m.localBox('head', [0, h * 0.42, w * 0.58], [w * 0.46, h * 0.2, w * 0.14], DARK);
  m.localBox('head', [0, h * 0.5, w * 0.72], [w * 0.4, h * 0.04, w * 0.03], look.visor, true);
  m.localBox('head', [0, h * 0.36, w * 0.72], [w * 0.06, h * 0.12, w * 0.03], look.visor, true);
  m.localEllipsoid('head', [0, h * 1.02, -0.01], [w * 0.1, h * 0.14, w * 0.62], look.stripe, 4, 8);
  if (extra === 'antenna') m.localBox('head', [-w * 0.5, h * 1.25, -w * 0.3], [0.008, 0.26, 0.008], DARK);
  if (extra === 'sniper') m.localBox('head', [w * 0.6, h * 0.56, w * 0.45], [0.025, 0.03, 0.06], look.visor, true);

  // Torso: chest and back plates (slim, the body shape shows), pack, belt with pouches, collar.
  const cw = d.chestHalfWidth;
  const depth = d.torsoDepth;
  m.localEllipsoid('chest', [0, d.chest * 0.55, depth * 0.3], [cw * 1.02, d.chest * 0.46, depth * 0.62], ar, 6, 12);
  m.localBox('chest', [0, d.chest * 0.5, -depth * 1.05], [cw * 0.72, d.chest * 0.38, depth * 0.36], POUCH);
  m.localBox('chest', [cw * 0.5, d.chest * 0.78, -depth * 1.42], [0.025, 0.04, 0.012], look.stripe, true);
  m.localBox('chest', [cw * 0.45, d.chest * 0.66, depth * 0.9], [cw * 0.26, d.chest * 0.06, 0.012], look.stripe);
  m.localEllipsoid('spine', [0, d.spine * 0.5, depth * 0.2], [cw * 0.8, d.spine * 0.42, depth * 0.62], ar, 4, 10);
  m.localBox('hips', [0, d.pelvis * 0.35, 0], [cw * 0.98, d.pelvis * 0.26, depth * 0.9], DARK);
  for (const x of [-0.6, 0, 0.6]) m.localBox('hips', [cw * x, d.pelvis * 0.3, depth * 0.95], [cw * 0.15, d.pelvis * 0.22, depth * 0.16], POUCH);

  // Limbs: rounded pauldrons, bracers, thigh and shin plates, boots.
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? -1 : 1;
    const ua = `upperArm.${side}` as const;
    m.localEllipsoid(ua, [sx * 0.02, -d.upperArm * 0.08, 0], [d.upperArmWidth * 1.05, d.upperArm * 0.22, d.upperArmWidth * 1.15], side === 'L' ? look.stripe : ar, 5, 10, -0.2);
    m.localBox(`lowerArm.${side}`, [0, -d.forearm * 0.55, 0], [d.forearmWidth * 0.85, d.forearm * 0.3, d.forearmWidth * 0.9], ar);
    m.localBox(`hand.${side}`, [0, -d.hand * 0.4, 0], [d.forearmWidth * 0.7, d.hand * 0.42, d.forearmWidth * 0.9], DARK);
    m.localBox(`upperLeg.${side}`, [0, -d.thigh * 0.42, d.thighWidth * 0.35], [d.thighWidth * 0.8, d.thigh * 0.28, d.thighWidth * 0.5], ar);
    m.localEllipsoid(`lowerLeg.${side}`, [0, 0, d.shinWidth * 0.55], [d.shinWidth * 0.75, d.shinWidth * 0.7, d.shinWidth * 0.5], DARK, 4, 8);
    m.localBox(`lowerLeg.${side}`, [0, -d.shin * 0.5, d.shinWidth * 0.45], [d.shinWidth * 0.82, d.shin * 0.3, d.shinWidth * 0.55], ar);
    m.localBox(`foot.${side}`, [0, d.footHeight * 0.3, d.footLength * 0.3], [d.shinWidth * 0.95, d.footHeight * 0.9, d.footLength * 0.62], DARK);
  }

  rifle(m, { body: GUNMETAL, grip: DARK, accent: look.stripe, muzzle: look.stripe }, 1, extra === 'sniper');
  return { dna, body, lit: mergeLit(body, m.lit), armor: m.lit, glow: m.glow, hold, scale: 1 };
}

/** Humanoid enemies on the same rig: the wiry trooper and the heavy brute. */
export type HumanoidEnemy = 'trooper' | 'brute';

const ENEMY_EYE = '#ffc2a0';
const ENEMY_GLOW = '#ff5a2a';

/** Trooper (rust armour, crested head, long rifle) or brute (purple, massive, twin arm cannons). */
export function buildEnemyBody(kind: HumanoidEnemy): SoldierBody {
  const trooper = kind === 'trooper';
  const a = trooper ? '#6a3326' : '#53283a';
  const b = trooper ? '#2a1c18' : '#2e1520';
  const dna: CharacterDna = {
    version: 1,
    height: trooper ? 1.92 : 1.98,
    build: trooper ? 0.86 : 1.2,
    headScale: trooper ? 0.95 : 0.9,
    legRatio: trooper ? 1.06 : 0.94,
    hairStyle: 'bald',
    sleeves: 'long',
    skin: b,
    hair: b,
    shirt: b,
    pants: b,
    shoes: trooper ? '#1a110e' : '#1c0c12',
  };
  const body = buildBodyGeometry(dna);
  const d = body.dimensions;
  const hold = holdPose();
  const m = new ArmorBuilder(body.offsets, hold);
  const w = d.headWidth;
  const h = d.head;
  const cw = d.chestHalfWidth;
  const depth = d.torsoDepth;

  if (trooper) {
    // Long, backswept skull plate with a glowing eye slit.
    m.localEllipsoid('head', [0, h * 0.6, -w * 0.15], [w * 0.55, h * 0.5, w * 1.05], a, 6, 12, -0.6);
    m.localBox('head', [0, h * 0.5, w * 0.62], [w * 0.4, h * 0.05, w * 0.06], ENEMY_EYE, true);
    m.localEllipsoid('head', [0, h * 1.02, -w * 0.5], [w * 0.08, h * 0.22, w * 0.7], b, 4, 8);
    // Wedge torso: broad shoulders, narrow waist, glowing core.
    m.localBox('chest', [0, d.chest * 0.62, depth * 0.1], [cw * 1.25, d.chest * 0.34, depth * 0.85], a);
    m.localBox('spine', [0, d.spine * 0.5, depth * 0.1], [cw * 0.7, d.spine * 0.4, depth * 0.7], a);
    m.localBox('chest', [0, d.chest * 0.45, depth * 0.95], [0.03, 0.08, 0.02], ENEMY_GLOW, true);
    for (const side of ['L', 'R'] as const) {
      const sx = side === 'L' ? -1 : 1;
      // Shoulder spikes swept back.
      m.localEllipsoid(`upperArm.${side}`, [sx * 0.03, 0, -0.04], [d.upperArmWidth * 0.9, d.upperArm * 0.18, d.upperArmWidth * 1.9], a, 4, 8);
      m.localBox(`lowerArm.${side}`, [sx * d.forearmWidth * 0.5, -d.forearm * 0.5, 0], [d.forearmWidth * 0.35, d.forearm * 0.42, d.forearmWidth * 0.9], a);
      m.localBox(`upperLeg.${side}`, [0, -d.thigh * 0.45, d.thighWidth * 0.3], [d.thighWidth * 0.8, d.thigh * 0.32, d.thighWidth * 0.55], a);
      m.localBox(`lowerLeg.${side}`, [0, -d.shin * 0.45, d.shinWidth * 0.4], [d.shinWidth * 0.8, d.shin * 0.36, d.shinWidth * 0.6], a);
    }
    rifle(m, { body: GUNMETAL, grip: b, accent: b, muzzle: ENEMY_GLOW }, 1.35);
    return { dna, body, lit: mergeLit(body, m.lit), armor: m.lit, glow: m.glow, hold, scale: 1 };
  }

  // Brute: small sunken head, huge shoulders, chest slab, power pack, twin cannons on the forearms.
  m.localEllipsoid('head', [0, h * 0.5, 0.02], [w * 0.62, h * 0.52, w * 0.72], b, 6, 10);
  for (const x of [-0.18, 0.18]) m.localBox('head', [w * x, h * 0.55, w * 0.66], [w * 0.07, h * 0.05, 0.015], ENEMY_EYE, true);
  m.localBox('chest', [0, d.chest * 0.55, depth * 0.2], [cw * 1.3, d.chest * 0.5, depth * 1.05], a);
  m.localBox('chest', [0, d.chest * 0.25, depth * 0.3], [cw * 1.05, d.chest * 0.12, depth * 1.08], b);
  m.localBox('chest', [0, d.chest * 0.6, -depth * 1.25], [cw * 0.6, d.chest * 0.5, depth * 0.45], '#3a3434');
  m.localBox('chest', [0, d.chest * 0.75, -depth * 1.72], [0.03, d.chest * 0.25, 0.015], ENEMY_GLOW, true);
  m.localBox('spine', [0, d.spine * 0.5, depth * 0.1], [cw * 0.95, d.spine * 0.45, depth * 0.95], b);
  m.localBox('hips', [0, d.pelvis * 0.3, 0], [cw * 1.05, d.pelvis * 0.3, depth * 1.0], b);
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? -1 : 1;
    m.localEllipsoid(`upperArm.${side}`, [sx * 0.05, 0.02, 0], [d.upperArmWidth * 1.7, d.upperArm * 0.3, d.upperArmWidth * 1.7], a, 5, 10, -0.3);
    m.localBox(`lowerArm.${side}`, [0, -d.forearm * 0.5, 0], [d.forearmWidth * 1.3, d.forearm * 0.4, d.forearmWidth * 1.3], a);
    m.localBox(`upperLeg.${side}`, [0, -d.thigh * 0.45, d.thighWidth * 0.2], [d.thighWidth * 1.05, d.thigh * 0.34, d.thighWidth * 0.9], a);
    m.localBox(`lowerLeg.${side}`, [0, -d.shin * 0.45, d.shinWidth * 0.3], [d.shinWidth * 1.1, d.shin * 0.38, d.shinWidth * 0.9], a);
    m.localBox(`foot.${side}`, [0, d.footHeight * 0.3, d.footLength * 0.3], [d.shinWidth * 1.2, d.footHeight, d.footLength * 0.65], b);
    // Cannon along the forearm, pointing forward in the holding pose.
    const hand = m.joint(`hand.${side}`, 'posed');
    m.posedBox(`lowerArm.${side}`, [hand[0], hand[1] + 0.05, hand[2] + 0.12], [0.07, 0.07, 0.3], GUNMETAL);
    m.posedBox(`lowerArm.${side}`, [hand[0], hand[1] + 0.05, hand[2] + 0.43], [0.04, 0.04, 0.02], ENEMY_GLOW, true);
  }
  return { dna, body, lit: mergeLit(body, m.lit), armor: m.lit, glow: m.glow, hold, scale: 1.2 };
}
