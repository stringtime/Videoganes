import {
  Color3,
  Color4,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  TransformNode,
  VertexBuffer,
  type AbstractMesh,
  type Scene,
} from '@babylonjs/core';
import type { EnemyKind, SoldierLook } from './data.js';

/**
 * Low-poly figures built from primitives and merged per moving part:
 * every pivot (body, each leg, turret head) becomes at most two meshes,
 * one lit (vertex-coloured PBR) and one glowing (unlit, feeds the bloom).
 *
 * Parts are authored in a "model frame" where +a is forward and +b is the
 * side axis; they are mapped to Babylon's frame (forward = +Z) on creation.
 */

interface PartOptions {
  glow?: boolean;
  pivot?: string;
  /** Rotation around the side axis (pitch), forward axis (roll) and up axis. */
  pitch?: number;
  roll?: number;
  yaw?: number;
}

type Shape =
  | { kind: 'box'; a: number; h: number; b: number }
  | { kind: 'sphere'; r: number; segments: number; sa: number; sh: number; sb: number }
  | { kind: 'cylinder'; top: number; bottom: number; h: number; tess: number }
  | { kind: 'cone'; r: number; h: number; tess: number };

interface PivotDef {
  a: number;
  y: number;
  b: number;
}

export interface ModelMaterials {
  lit: PBRMaterial;
  glow: StandardMaterial;
}

export function createModelMaterials(scene: Scene): ModelMaterials {
  const lit = new PBRMaterial('unit-lit', scene);
  lit.albedoColor = Color3.White();
  lit.roughness = 0.55;
  lit.metallic = 0.18;
  const glow = new StandardMaterial('unit-glow', scene);
  glow.disableLighting = true;
  glow.emissiveColor = Color3.White();
  return { lit, glow };
}

class ModelBuilder {
  private readonly parts = new Map<string, { lit: Mesh[]; glow: Mesh[] }>();
  private readonly pivots = new Map<string, PivotDef>([['body', { a: 0, y: 0, b: 0 }]]);
  private count = 0;

  constructor(
    private readonly scene: Scene,
    private readonly name: string,
  ) {}

  pivot(name: string, a: number, y: number, b: number): this {
    this.pivots.set(name, { a, y, b });
    return this;
  }

  box(color: string, a: number, h: number, b: number, pa: number, py: number, pb: number, options: PartOptions = {}): Mesh {
    return this.add({ kind: 'box', a, h, b }, color, pa, py, pb, options);
  }

  sphere(color: string, r: number, pa: number, py: number, pb: number, scale: [number, number, number] = [1, 1, 1], options: PartOptions = {}): Mesh {
    return this.add({ kind: 'sphere', r, segments: 10, sa: scale[0], sh: scale[1], sb: scale[2] }, color, pa, py, pb, options);
  }

  cylinder(color: string, top: number, bottom: number, h: number, pa: number, py: number, pb: number, options: PartOptions & { tess?: number } = {}): Mesh {
    return this.add({ kind: 'cylinder', top, bottom, h, tess: options.tess ?? 10 }, color, pa, py, pb, options);
  }

  cone(color: string, r: number, h: number, pa: number, py: number, pb: number, options: PartOptions & { tess?: number } = {}): Mesh {
    return this.add({ kind: 'cone', r, h, tess: options.tess ?? 6 }, color, pa, py, pb, options);
  }

  /** Two-segment leg with optional boot, hanging from a new pivot at hip height. */
  leg(pivot: string, upper: string, lower: string, a: number, b: number, len: number, w: number, boot?: string): void {
    this.pivot(pivot, a, len, b);
    const o = { pivot };
    this.box(upper, w, len * 0.55, w * 1.1, 0, -len * 0.27, 0, o);
    this.box(lower, w * 1.15, len * 0.5, w * 1.2, 0.02, -len * 0.72, 0, o);
    if (boot) this.box(boot, w * 1.6, 0.1, w * 1.2, 0.05, -len + 0.05, 0, o);
  }

  private add(shape: Shape, color: string, pa: number, py: number, pb: number, options: PartOptions): Mesh {
    const id = `${this.name}-p${this.count++}`;
    let mesh: Mesh;
    // Model frame → Babylon: forward a → z, side b → x.
    switch (shape.kind) {
      case 'box':
        mesh = MeshBuilder.CreateBox(id, { width: shape.b, height: shape.h, depth: shape.a }, this.scene);
        break;
      case 'sphere':
        mesh = MeshBuilder.CreateSphere(id, { diameter: shape.r * 2, segments: shape.segments }, this.scene);
        mesh.scaling.set(shape.sb, shape.sh, shape.sa);
        break;
      case 'cylinder':
        mesh = MeshBuilder.CreateCylinder(id, { diameterTop: shape.top * 2, diameterBottom: shape.bottom * 2, height: shape.h, tessellation: shape.tess }, this.scene);
        break;
      case 'cone':
        mesh = MeshBuilder.CreateCylinder(id, { diameterTop: 0, diameterBottom: shape.r * 2, height: shape.h, tessellation: shape.tess }, this.scene);
        break;
    }
    mesh.position.set(pb, py, pa);
    mesh.rotation.set(options.pitch ?? 0, options.yaw ?? 0, options.roll ?? 0);
    const glow = options.glow ?? false;
    // Vertex colours stay in gamma space: in linear space the dark enemy armour turned black.
    const c = Color3.FromHexString(color);
    const vertices = mesh.getTotalVertices();
    const colors = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++) colors.set([c.r, c.g, c.b, 1], i * 4);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    const key = options.pivot ?? 'body';
    let group = this.parts.get(key);
    if (!group) {
      group = { lit: [], glow: [] };
      this.parts.set(key, group);
    }
    (glow ? group.glow : group.lit).push(mesh);
    return mesh;
  }

  build(materials: ModelMaterials): ModelTemplate {
    const root = new TransformNode(this.name, this.scene);
    const pivots = new Map<string, TransformNode>();
    const meshes: Mesh[] = [];
    for (const [key, group] of this.parts) {
      const def = this.pivots.get(key);
      if (!def) throw new Error(`Model ${this.name}: unknown pivot "${key}"`);
      const node = key === 'body' ? root : new TransformNode(`${this.name}-${key}`, this.scene);
      if (node !== root) {
        node.parent = root;
        node.position.set(def.b, def.y, def.a);
        pivots.set(key, node);
      }
      for (const [list, material, suffix] of [
        [group.lit, materials.lit, 'lit'],
        [group.glow, materials.glow, 'glow'],
      ] as const) {
        if (list.length === 0) continue;
        const merged = Mesh.MergeMeshes([...list], true, true);
        if (!merged) throw new Error(`Model ${this.name}: merge failed`);
        merged.name = `${this.name}-${key}-${suffix}`;
        merged.material = material;
        merged.parent = node;
        merged.isPickable = false;
        meshes.push(merged);
      }
    }
    return new ModelTemplate(root, pivots, meshes);
  }
}

export interface ModelInstance {
  root: TransformNode;
  pivots: Map<string, TransformNode>;
  meshes: AbstractMesh[];
  /**
   * Per-instance colour multiplier (only after `enableTint()` on the template);
   * mutate it in place, e.g. for a hit flash. Null when tinting is off.
   */
  tint: Color4 | null;
  dispose(): void;
}

/**
 * A built figure kept out of sight; `spawn()` creates GPU instances of it
 * (one draw call per template mesh for all spawned copies).
 */
export class ModelTemplate {
  constructor(
    readonly root: TransformNode,
    readonly pivots: Map<string, TransformNode>,
    readonly meshes: Mesh[],
  ) {
    root.position.set(0, -500, 0);
  }

  private tinted = false;

  /**
   * Gives every spawned instance its own colour multiplier (an instanced
   * vertex attribute, so instances still share one draw call). Call before spawning.
   */
  enableTint(): this {
    if (this.tinted) return this;
    this.tinted = true;
    for (const mesh of this.meshes) {
      mesh.registerInstancedBuffer(VertexBuffer.ColorKind, 4);
      mesh.instancedBuffers.color = new Color4(1, 1, 1, 1);
    }
    return this;
  }

  spawn(name: string): ModelInstance {
    const sourceToClone = new Map<TransformNode, TransformNode>();
    const meshes: AbstractMesh[] = [];
    const root = this.root.instantiateHierarchy(null, undefined, (source, clone) => {
      sourceToClone.set(source as TransformNode, clone as TransformNode);
      if ('isPickable' in clone) {
        const mesh = clone as AbstractMesh;
        mesh.isPickable = false;
        meshes.push(mesh);
      }
    });
    if (!root) throw new Error(`Cannot instantiate ${this.root.name}`);
    // All meshes of one instance share the same Color4, so one write tints the whole figure.
    const tint = this.tinted ? new Color4(1, 1, 1, 1) : null;
    if (tint) for (const mesh of meshes) mesh.instancedBuffers.color = tint;
    root.name = name;
    const pivots = new Map<string, TransformNode>();
    for (const [key, node] of this.pivots) {
      const clone = sourceToClone.get(node);
      if (clone) pivots.set(key, clone);
    }
    return { root, pivots, meshes, tint, dispose: () => root.dispose() };
  }
}

const UNDERSUIT = '#25292a';
const DARK = '#17191a';
const GUNMETAL = '#1c1f21';

export function buildSoldier(scene: Scene, materials: ModelMaterials, name: string, look: SoldierLook, extra: 'none' | 'antenna' | 'sniper' = 'none'): ModelTemplate {
  const m = new ModelBuilder(scene, name);
  const ar = look.armor;
  m.leg('legL', UNDERSUIT, ar, 0, -0.13, 0.9, 0.2, DARK);
  m.leg('legR', UNDERSUIT, ar, 0, 0.13, 0.9, 0.2, DARK);
  m.box(UNDERSUIT, 0.3, 0.22, 0.46, 0, 1, 0);
  m.box(DARK, 0.36, 0.1, 0.5, 0, 1.06, 0);
  for (const b of [-0.16, 0, 0.16]) m.box('#3a3f36', 0.1, 0.1, 0.1, 0.18, 1.05, b);
  m.box(ar, 0.34, 0.56, 0.54, 0, 1.34, 0);
  m.box(ar, 0.12, 0.3, 0.38, 0.17, 1.4, 0);
  m.box(UNDERSUIT, 0.06, 0.18, 0.3, 0.2, 1.18, 0);
  m.box('#3b403a', 0.26, 0.42, 0.4, -0.28, 1.36, 0);
  m.box(look.stripe, 0.08, 0.18, 0.06, -0.42, 1.42, 0.12, { glow: true });
  m.box(look.stripe, 0.32, 0.14, 0.26, 0, 1.62, -0.37);
  m.box(ar, 0.32, 0.14, 0.26, 0, 1.62, 0.37);
  m.box(UNDERSUIT, 0.5, 0.12, 0.12, 0.22, 1.3, -0.28);
  m.box(UNDERSUIT, 0.5, 0.12, 0.12, 0.24, 1.26, 0.24);
  m.box(DARK, 0.14, 0.13, 0.13, 0.45, 1.27, -0.22);
  m.box(DARK, 0.14, 0.13, 0.13, 0.46, 1.24, 0.2);
  m.sphere(ar, 0.18, 0.02, 1.83, 0, [1.08, 1.1, 1]);
  m.box(ar, 0.16, 0.06, 0.34, 0.1, 1.92, 0);
  m.box(DARK, 0.1, 0.08, 0.32, 0.15, 1.83, 0);
  m.box(look.visor, 0.06, 0.03, 0.3, 0.19, 1.835, 0, { glow: true });
  m.box(look.stripe, 0.06, 0.18, 0.08, -0.02, 1.98, 0);
  if (extra === 'antenna') m.cylinder(DARK, 0.01, 0.01, 0.5, -0.12, 2.1, 0.12, { tess: 4 });
  if (extra === 'sniper') m.box(look.visor, 0.12, 0.06, 0.06, 0.18, 1.9, 0.17, { glow: true });
  // Rifle held at the right side.
  m.box(GUNMETAL, 0.8, 0.09, 0.08, 0.5, 1.26, 0.06);
  m.box(DARK, 0.12, 0.18, 0.06, 0.38, 1.15, 0.06);
  m.box(look.stripe, 0.22, 0.06, 0.06, 0.38, 1.34, 0.06);
  if (extra === 'sniper') {
    m.box(DARK, 0.55, 0.04, 0.04, 1.12, 1.26, 0.06);
    m.box(DARK, 0.24, 0.08, 0.08, 0.42, 1.37, 0.06);
  }
  return m.build(materials);
}

export function buildEnemy(scene: Scene, materials: ModelMaterials, kind: EnemyKind): ModelTemplate {
  const m = new ModelBuilder(scene, `enemy-${kind}`);
  const eye = '#ffc2a0';
  const eye2 = '#ff5a2a';
  switch (kind) {
    case 'trooper': {
      const a = '#6a3326';
      const b = '#2a1c18';
      m.leg('legL', b, a, 0, -0.12, 0.98, 0.12, b);
      m.leg('legR', b, a, 0, 0.12, 0.98, 0.12, b);
      m.cone(a, 0.36, 0.75, 0, 1.32, 0, { tess: 4, pitch: Math.PI, yaw: Math.PI / 4 });
      m.box(b, 0.24, 0.16, 0.5, -0.02, 1.62, 0);
      m.box(b, 0.2, 0.24, 0.22, 0.02, 1.8, 0);
      m.box(eye, 0.04, 0.05, 0.12, 0.12, 1.82, 0, { glow: true });
      m.box(eye2, 0.03, 0.12, 0.03, 0.12, 1.68, -0.08, { glow: true });
      m.box(GUNMETAL, 0.66, 0.08, 0.08, 0.34, 1.32, 0.18);
      m.box(b, 0.42, 0.08, 0.08, 0.16, 1.36, -0.2);
      m.box(eye2, 0.08, 0.08, 0.06, 0.66, 1.33, 0.18, { glow: true });
      break;
    }
    case 'charger': {
      const a = '#7a5428';
      const b = '#4a2f14';
      const legs: Array<[string, number, number]> = [
        ['legFL', 0.42, -0.32],
        ['legFR', 0.42, 0.32],
        ['legBL', -0.42, -0.32],
        ['legBR', -0.42, 0.32],
      ];
      for (const [name, la, lb] of legs) m.leg(name, b, b, la, lb, 0.62, 0.13);
      m.sphere(a, 0.5, 0, 0.9, 0, [1.6, 0.85, 0.9]);
      m.sphere(a, 0.26, 0.84, 0.84, 0, [1.35, 0.8, 0.9]);
      for (let i = -2; i <= 2; i++) m.cone(b, 0.08, 0.38, i * 0.22, 1.34, 0, { tess: 5, pitch: 0.35 });
      for (const b2 of [-0.12, 0.12]) {
        m.box('#fff0a0', 0.06, 0.06, 0.06, 1.12, 0.9, b2, { glow: true });
        m.cone('#e8dcc0', 0.04, 0.22, 1.1, 0.72, b2, { tess: 5, pitch: Math.PI * 0.8 });
      }
      break;
    }
    case 'turret': {
      const a = '#4b504a';
      const b = '#2e322f';
      m.cylinder(b, 0.8, 1, 0.7, 0, 0.35, 0);
      m.box('#c8641e', 1.25, 0.12, 1.25, 0, 0.72, 0);
      m.pivot('head', 0, 1.3, 0);
      const o = { pivot: 'head' };
      m.box(a, 0.9, 0.6, 0.8, 0, 0, 0, o);
      for (const b2 of [-0.18, 0.18]) {
        m.box(GUNMETAL, 0.9, 0.1, 0.08, 0.7, 0.05, b2, o);
        m.box(eye2, 0.06, 0.06, 0.06, 1.15, 0.05, b2, { ...o, glow: true });
      }
      m.box(eye, 0.05, 0.12, 0.34, 0.46, 0.12, 0, { ...o, glow: true });
      break;
    }
    case 'brute': {
      const a = '#53283a';
      const b = '#2e1520';
      m.leg('legL', b, a, 0, -0.3, 1.05, 0.3, b);
      m.leg('legR', b, a, 0, 0.3, 1.05, 0.3, b);
      m.box(a, 0.8, 1, 1.2, 0, 1.6, 0);
      m.box(b, 0.84, 0.2, 1.24, 0, 1.3, 0);
      m.box(b, 0.5, 0.4, 0.5, 0, 1.2, 0);
      m.box(a, 0.62, 0.32, 0.52, 0, 2.15, -0.76);
      m.box(a, 0.62, 0.32, 0.52, 0, 2.15, 0.76);
      m.box(b, 0.32, 0.26, 0.38, 0.25, 2.22, 0);
      m.box(eye, 0.04, 0.06, 0.08, 0.42, 2.24, -0.08, { glow: true });
      m.box(eye, 0.04, 0.06, 0.08, 0.42, 2.24, 0.08, { glow: true });
      m.box('#3a3434', 0.3, 0.5, 0.5, -0.5, 1.75, 0);
      m.box(eye2, 0.06, 0.3, 0.06, -0.66, 1.85, 0, { glow: true });
      for (const b2 of [-0.62, 0.62]) {
        m.box(GUNMETAL, 0.95, 0.18, 0.18, 0.5, 1.55, b2);
        m.box(eye2, 0.06, 0.1, 0.1, 0.98, 1.55, b2, { glow: true });
      }
      break;
    }
  }
  return m.build(materials);
}

export function buildShuttle(scene: Scene, materials: ModelMaterials): ModelTemplate {
  const m = new ModelBuilder(scene, 'shuttle');
  const hull = '#bfb8a6';
  const dark = '#3a3d3a';
  const stripe = '#ff5a2a';
  m.box(hull, 7, 1.6, 2.6, 0, 1.6, 0);
  m.box(hull, 2.4, 1.2, 2.2, 3.9, 1.7, 0);
  m.box('#0a3040', 1.2, 0.5, 1.6, 4.6, 2.15, 0, { glow: true });
  for (const s of [-1, 1]) {
    m.box(hull, 3, 0.2, 4, -0.6, 1.9, s * 3, { pitch: s * 0.15 });
    m.cylinder(dark, 0.55, 0.55, 2.2, -2.6, 2, s * 2.2, { pitch: Math.PI / 2 });
    m.sphere('#ffe0b0', 0.45, -3.75, 2, s * 2.2, [1, 1, 1], { glow: true });
    m.box(stripe, 0.3, 0.2, 0.7, -0.6, 2.05, s * 4.6);
  }
  for (const [a, b] of [[1.5, -1], [1.5, 1], [-2, -1], [-2, 1]] as const) m.box(dark, 0.2, 1.6, 0.2, a, 0.8, b);
  m.box(stripe, 7.05, 0.25, 0.2, 0, 2.2, 1.31);
  return m.build(materials);
}

/** First-person rifle in camera space (x right, y up, z forward). */
export function buildViewModel(scene: Scene, materials: ModelMaterials): ModelTemplate {
  const m = new ModelBuilder(scene, 'viewmodel');
  const d = GUNMETAL;
  const l = '#3a3e40';
  const armor = '#e8e2d0';
  // Author directly in camera space: a = forward (z), b = right (x).
  m.box(d, 0.62, 0.09, 0.07, 0, 0, 0);
  m.box(l, 0.34, 0.035, 0.035, 0.46, 0.015, 0);
  m.box(d, 0.08, 0.14, 0.05, -0.05, -0.1, 0);
  m.box(l, 0.1, 0.12, 0.06, -0.2, -0.09, 0);
  m.box(l, 0.22, 0.05, 0.05, 0.02, 0.08, 0);
  m.box('#ff5a2a', 0.2, 0.02, 0.075, 0.12, 0.03, 0);
  m.box(armor, 0.16, 0.1, 0.11, -0.12, -0.06, -0.02);
  m.box(armor, 0.14, 0.09, 0.1, 0.28, -0.06, -0.04);
  m.box('#2a2d2c', 0.1, 0.05, 0.09, -0.12, -0.11, -0.03);
  m.cylinder(d, 0.022, 0.022, 0.06, 0.66, 0.015, 0, { pitch: Math.PI / 2, tess: 8 });
  return m.build(materials);
}
