import {
  BONES,
  BONE_COUNT,
  BONE_PARENT,
  Locomotion,
  PoseBuffers,
  animate,
  buildBodyGeometry,
  createPose,
  defaultLocomotionOptions,
  type BodyGeometry,
  type CharacterDna,
  type LocomotionInput,
  type LocomotionOptions,
  type Pose,
} from '@reality/character-engine';
import {
  Bone,
  Matrix,
  Mesh,
  Quaternion,
  Skeleton,
  TransformNode,
  VertexData,
  type PBRMaterial,
  type Scene,
} from '@reality/web-runtime/babylon';

/** DNA seed of look number `n`: the same number always gives the same character. */
export const lookSeed = (n: number): string => `look-${n}`;

/**
 * One animated character in the scene: a vertex-colored low-poly body built
 * from its DNA, skinned to a 17-bone skeleton (one draw call), driven by the
 * locomotion state machine.
 *
 * Every bone is linked to a transform node; per frame only the nodes' local
 * rotations (and the hips' height) change, Babylon then skins on the GPU.
 */
export class CharacterView {
  /** Attach this to the entity's render node; the character stands on its origin facing +Z. */
  readonly root: TransformNode;
  readonly mesh: Mesh;
  readonly skeleton: Skeleton;
  readonly locomotion: Locomotion;
  readonly geometry: BodyGeometry;
  private readonly nodes: TransformNode[] = [];
  private readonly pose: Pose = createPose();
  private readonly buffers = new PoseBuffers();

  constructor(
    scene: Scene,
    readonly dna: CharacterDna,
    name: string,
    material: PBRMaterial,
    /** Overrides of the locomotion options (e.g. a shorter stride for slow walkers). */
    locomotion: Partial<LocomotionOptions> = {},
  ) {
    this.geometry = buildBodyGeometry(dna);
    this.root = new TransformNode(`${name}-root`, scene);
    this.skeleton = new Skeleton(`${name}-skeleton`, `${name}-skeleton`, scene);

    const offsets = this.geometry.offsets;
    const bones: Bone[] = [];
    for (let i = 0; i < BONE_COUNT; i++) {
      const parentIndex = BONE_PARENT[i]!;
      const [x, y, z] = [offsets[i * 3]!, offsets[i * 3 + 1]!, offsets[i * 3 + 2]!];
      const bone = new Bone(`${name}-${BONES[i]}`, this.skeleton, parentIndex >= 0 ? bones[parentIndex]! : null, Matrix.Translation(x, y, z));
      const node = new TransformNode(`${name}-${BONES[i]}-node`, scene);
      node.parent = parentIndex >= 0 ? this.nodes[parentIndex]! : this.root;
      node.position.set(x, y, z);
      node.rotationQuaternion = new Quaternion();
      bone.linkTransformNode(node);
      bones.push(bone);
      this.nodes.push(node);
    }

    const g = this.geometry;
    const data = new VertexData();
    data.positions = g.positions;
    data.normals = g.normals;
    data.colors = g.colors;
    data.indices = g.indices;
    data.matricesIndices = g.boneIndices;
    data.matricesWeights = g.boneWeights;
    this.mesh = new Mesh(`${name}-body`, scene);
    data.applyToMesh(this.mesh, false);
    this.mesh.skeleton = this.skeleton;
    this.mesh.numBoneInfluencers = 2;
    this.mesh.parent = this.root;
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    // Poses never move a part more than about half a body height from the rest pose.
    this.mesh.getBoundingInfo().scale(1.5);

    this.locomotion = new Locomotion({ ...defaultLocomotionOptions(g.dimensions.hipHeight), ...locomotion });
    this.applyPose();
  }

  /** Advance the animation by `dt` seconds of render time. */
  update(input: LocomotionInput, dt: number): void {
    this.locomotion.update(input, dt);
    animate(this.locomotion, this.geometry.offsets, this.geometry.dimensions, this.buffers, this.pose);
    this.applyPose();
  }

  private applyPose(): void {
    const r = this.pose.rotations;
    for (let i = 0; i < BONE_COUNT; i++) {
      // (yaw, pitch, roll) = (y, x, z): the rig's Euler convention.
      Quaternion.RotationYawPitchRollToRef(r[i * 3 + 1]!, r[i * 3]!, r[i * 3 + 2]!, this.nodes[i]!.rotationQuaternion!);
    }
    this.nodes[0]!.position.y = this.geometry.offsets[1]! + this.pose.hipsOffsetY;
  }

  dispose(): void {
    this.mesh.dispose();
    this.skeleton.dispose();
    for (const node of this.nodes) node.dispose();
    this.root.dispose();
  }
}
