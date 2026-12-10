import {
  BONES,
  BONE_COUNT,
  BONE_PARENT,
  Locomotion,
  PoseBuffers,
  animate,
  createPose,
  defaultLocomotionOptions,
  type Pose,
} from '@reality/character-engine';
import {
  Bone,
  Color4,
  Matrix,
  Mesh,
  Quaternion,
  Skeleton,
  TransformNode,
  VertexData,
  type AbstractMesh,
  type PBRMaterial,
  type Scene,
} from '@reality/web-runtime/babylon';
import type { ModelInstance, ModelMaterials } from './models.js';
import { applyHold, type SkinnedMesh, type SoldierBody } from './soldierBody.js';

function vertexData(mesh: SkinnedMesh): VertexData {
  const data = new VertexData();
  data.positions = mesh.positions;
  data.normals = mesh.normals;
  data.colors = mesh.colors;
  data.indices = mesh.indices;
  data.matricesIndices = mesh.boneIndices;
  data.matricesWeights = mesh.boneWeights;
  return data;
}

/**
 * Humanoid figure (squad member, trooper, brute) on the character engine: DNA body plus armour, skinned to a
 * 17-bone skeleton (two draw calls: lit and glow), animated by the
 * locomotion state machine with the arms locked around the rifle.
 * Implements the same ModelInstance contract as the primitive figures.
 */
export class SoldierFigure implements ModelInstance {
  readonly root: TransformNode;
  readonly pivots = new Map<string, TransformNode>();
  readonly meshes: AbstractMesh[];
  /** Hit flash: values above 1 light the figure up (through the emissive colour). */
  readonly tint = new Color4(1, 1, 1, 1);
  private readonly skeleton: Skeleton;
  private readonly nodes: TransformNode[] = [];
  private readonly locomotion: Locomotion;
  private readonly pose: Pose = createPose();
  private readonly buffers = new PoseBuffers();
  private readonly material: PBRMaterial;

  constructor(
    scene: Scene,
    name: string,
    private readonly body: SoldierBody,
    lit: VertexData,
    glow: VertexData,
    materials: ModelMaterials,
  ) {
    this.root = new TransformNode(name, scene);
    // Scaled figures (the brute) scale below the root, so Game can still place and turn the root.
    const frame = new TransformNode(`${name}-frame`, scene);
    frame.parent = this.root;
    frame.scaling.setAll(body.scale);
    this.skeleton = new Skeleton(`${name}-skeleton`, `${name}-skeleton`, scene);
    const offsets = body.body.offsets;
    const bones: Bone[] = [];
    for (let i = 0; i < BONE_COUNT; i++) {
      const parent = BONE_PARENT[i]!;
      const [x, y, z] = [offsets[i * 3]!, offsets[i * 3 + 1]!, offsets[i * 3 + 2]!];
      const bone = new Bone(`${name}-${BONES[i]}`, this.skeleton, parent >= 0 ? bones[parent]! : null, Matrix.Translation(x, y, z));
      const node = new TransformNode(`${name}-${BONES[i]}-node`, scene);
      node.parent = parent >= 0 ? this.nodes[parent]! : frame;
      node.position.set(x, y, z);
      node.rotationQuaternion = new Quaternion();
      bone.linkTransformNode(node);
      bones.push(bone);
      this.nodes.push(node);
    }
    // Own material instance per figure, so the hit flash lights only this one.
    this.material = materials.lit.clone(`${name}-lit`);
    const make = (suffix: string, data: VertexData): Mesh => {
      const mesh = new Mesh(`${name}-${suffix}`, scene);
      data.applyToMesh(mesh, false);
      mesh.skeleton = this.skeleton;
      mesh.numBoneInfluencers = 2;
      mesh.parent = frame;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      // Poses never move a part more than about half a body height from the rest pose.
      mesh.getBoundingInfo().scale(1.5);
      return mesh;
    };
    const litMesh = make('lit', lit);
    litMesh.material = this.material;
    const glowMesh = make('glow', glow);
    glowMesh.material = materials.glow;
    this.meshes = [litMesh, glowMesh];
    this.locomotion = new Locomotion(defaultLocomotionOptions(body.body.dimensions.hipHeight * body.scale));
    this.update(0, 0);
  }

  /** Advance the animation: `speed` is the horizontal ground speed in m/s. */
  update(speed: number, dt: number): void {
    this.locomotion.update({ speed, verticalSpeed: 0, grounded: true }, dt);
    animate(this.locomotion, this.body.body.offsets, this.body.body.dimensions, this.buffers, this.pose);
    applyHold(this.pose, this.body.hold);
    const r = this.pose.rotations;
    for (let i = 0; i < BONE_COUNT; i++) {
      // (yaw, pitch, roll) = (y, x, z): the rig's Euler convention.
      Quaternion.RotationYawPitchRollToRef(r[i * 3 + 1]!, r[i * 3]!, r[i * 3 + 2]!, this.nodes[i]!.rotationQuaternion!);
    }
    this.nodes[0]!.position.y = this.body.body.offsets[1]! + this.pose.hipsOffsetY;
    const t = this.tint;
    this.material.emissiveColor.set((t.r - 1) * 0.12, (t.g - 1) * 0.12, (t.b - 1) * 0.12);
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose();
    this.material.dispose();
    this.skeleton.dispose();
    this.root.dispose();
  }
}

/** Geometry built once per figure type; every spawn gets its own skeleton. */
export class SoldierTemplate {
  private readonly lit: VertexData;
  private readonly glow: VertexData;

  constructor(
    private readonly scene: Scene,
    private readonly materials: ModelMaterials,
    private readonly body: SoldierBody,
  ) {
    this.lit = vertexData(this.body.lit);
    this.glow = vertexData(this.body.glow);
  }

  spawn(name: string): SoldierFigure {
    return new SoldierFigure(this.scene, name, this.body, this.lit, this.glow, this.materials);
  }
}
