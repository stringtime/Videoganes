/**
 * Low-poly body mesh for a Character DNA, in the rest pose: one box per body
 * part (plus head details), flat-shaded, vertex-colored, every vertex bound
 * to exactly one bone (rigid skinning). One mesh per character = one draw
 * call, animated on the GPU by the skeleton.
 */
import type { CharacterDna } from './dna.js';
import { BONE, BONE_COUNT, restOffsets, rigDimensions, solvePose, createPose, type BoneName, type RigDimensions } from './rig.js';

export interface BodyGeometry {
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGBA (vertex colors are not gamma-corrected by the material). */
  colors: Float32Array;
  indices: Uint32Array;
  /** Four bone indices and weights per vertex (Babylon's skinning layout); only the first is used. */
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

interface Part {
  bone: BoneName;
  color: string;
  /** Box center and size in the bone's frame (rest pose: axis-aligned). */
  center: Vec3;
  size: Vec3;
}

/** The parts making up a character. */
export function bodyParts(dna: CharacterDna, d: RigDimensions): Part[] {
  const w = d.headWidth;
  const h = d.head;
  const sleeveColor = dna.sleeves === 'long' ? dna.shirt : dna.skin;
  const parts: Part[] = [
    { bone: 'hips', color: dna.pants, center: [0, d.pelvis * 0.4, 0], size: [2 * d.hipOffset + d.thighWidth, d.pelvis * 1.35, d.torsoDepth * 0.95] },
    { bone: 'spine', color: dna.shirt, center: [0, d.spine / 2, 0], size: [d.chestHalfWidth * 1.75, d.spine * 1.05, d.torsoDepth] },
    { bone: 'chest', color: dna.shirt, center: [0, d.chest / 2, 0], size: [2 * d.chestHalfWidth, d.chest, d.torsoDepth * 1.05] },
    { bone: 'neck', color: dna.skin, center: [0, d.neck / 2, 0], size: [w * 0.45, d.neck * 1.4, w * 0.45] },
    { bone: 'head', color: dna.skin, center: [0, h * 0.5, 0], size: [w, h * 0.95, w * 1.05] },
    // Face: eyes and nose show which way the character looks.
    { bone: 'head', color: '#1b1b1b', center: [-w * 0.22, h * 0.56, w * 0.53], size: [w * 0.14, h * 0.09, w * 0.04] },
    { bone: 'head', color: '#1b1b1b', center: [w * 0.22, h * 0.56, w * 0.53], size: [w * 0.14, h * 0.09, w * 0.04] },
    { bone: 'head', color: dna.skin, center: [0, h * 0.42, w * 0.56], size: [w * 0.16, h * 0.16, w * 0.1] },
  ];
  if (dna.hairStyle !== 'bald') {
    parts.push(
      { bone: 'head', color: dna.hair, center: [0, h * 0.92, -w * 0.02], size: [w * 1.1, h * 0.22, w * 1.14] },
      { bone: 'head', color: dna.hair, center: [0, h * 0.62, -w * 0.47], size: [w * 1.1, h * 0.62, w * 0.2] },
    );
    if (dna.hairStyle === 'long') {
      parts.push(
        { bone: 'head', color: dna.hair, center: [0, h * 0.2, -w * 0.5], size: [w * 1.12, h * 0.7, w * 0.22] },
        { bone: 'head', color: dna.hair, center: [-w * 0.53, h * 0.55, -w * 0.12], size: [w * 0.1, h * 0.7, w * 0.7] },
        { bone: 'head', color: dna.hair, center: [w * 0.53, h * 0.55, -w * 0.12], size: [w * 0.1, h * 0.7, w * 0.7] },
      );
    }
  }
  for (const side of ['L', 'R'] as const) {
    parts.push(
      { bone: `upperArm.${side}`, color: dna.shirt, center: [0, -d.upperArm / 2, 0], size: [d.upperArmWidth, d.upperArm * 1.04, d.upperArmWidth] },
      { bone: `lowerArm.${side}`, color: sleeveColor, center: [0, -d.forearm / 2, 0], size: [d.forearmWidth, d.forearm * 1.04, d.forearmWidth] },
      { bone: `hand.${side}`, color: dna.skin, center: [0, -d.hand / 2, 0], size: [d.forearmWidth * 0.85, d.hand, d.forearmWidth * 1.25] },
      { bone: `upperLeg.${side}`, color: dna.pants, center: [0, -d.thigh / 2, 0], size: [d.thighWidth, d.thigh * 1.04, d.thighWidth * 1.05] },
      { bone: `lowerLeg.${side}`, color: dna.pants, center: [0, -d.shin / 2, 0], size: [d.shinWidth, d.shin * 1.03, d.shinWidth] },
      // Heel at −¼, toe at +¾ of the foot length (see `lowestSole`).
      { bone: `foot.${side}`, color: dna.shoes, center: [0, -d.footHeight / 2, d.footLength * 0.25], size: [d.shinWidth * 1.1, d.footHeight, d.footLength] },
    );
  }
  return parts;
}

/** Faces of a unit box: outward normal and the four corners (as ±1 signs). */
const FACES: readonly { normal: Vec3; corners: readonly Vec3[] }[] = [
  { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { normal: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
  { normal: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { normal: [0, -1, 0], corners: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
  { normal: [0, 0, 1], corners: [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]] },
  { normal: [0, 0, -1], corners: [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]] },
];

function windsAgainst(a: Vec3, b: Vec3, c: Vec3, normal: Vec3): boolean {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] < 0;
}

/** Builds the body mesh for a DNA (rest pose, character frame: feet at y = 0, facing +Z). */
export function buildBodyGeometry(dna: CharacterDna): BodyGeometry {
  const dimensions = rigDimensions(dna);
  const offsets = restOffsets(dimensions);
  const rest = solvePose(offsets, createPose());
  const parts = bodyParts(dna, dimensions);
  const vertexCount = parts.length * 24;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 4);
  const boneIndices = new Float32Array(vertexCount * 4);
  const boneWeights = new Float32Array(vertexCount * 4);
  const indices = new Uint32Array(parts.length * 36);
  let v = 0;
  let k = 0;
  for (const part of parts) {
    const bone = BONE[part.bone];
    const [r, g, b] = linearColor(part.color);
    const jx = rest.positions[bone * 3]!;
    const jy = rest.positions[bone * 3 + 1]!;
    const jz = rest.positions[bone * 3 + 2]!;
    for (const face of FACES) {
      const corners = face.corners.map(
        (c): Vec3 => [
          jx + part.center[0] + (c[0] * part.size[0]) / 2,
          jy + part.center[1] + (c[1] * part.size[1]) / 2,
          jz + part.center[2] + (c[2] * part.size[2]) / 2,
        ],
      );
      const ordered = windsAgainst(corners[0]!, corners[1]!, corners[2]!, face.normal) ? corners : [...corners].reverse();
      for (const p of ordered) {
        positions.set(p, v * 3);
        normals.set(face.normal, v * 3);
        colors.set([r, g, b, 1], v * 4);
        boneIndices[v * 4] = bone;
        boneWeights[v * 4] = 1;
        v++;
      }
      const base = v - 4;
      indices.set([base, base + 1, base + 2, base, base + 2, base + 3], k);
      k += 6;
    }
  }
  if (BONE_COUNT > 256) throw new Error('Too many bones');
  return { positions, normals, colors, indices, boneIndices, boneWeights, dimensions, offsets };
}
