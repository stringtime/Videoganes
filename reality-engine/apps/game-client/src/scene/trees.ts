import { PBRMaterial, VertexData, type Scene } from '@reality/web-runtime/babylon';
import type { RenderQuality } from '@reality/web-runtime';
import type { TreeInstance, TreeKind } from '@reality/world-engine';
import { TiledInstances, type InstancePart } from './tiledInstances.js';
import { photoMaterial, photoUvScale, scaleUvs } from './photoMaterials.js';
import { createFoliageTexture } from './foliageTexture.js';
import { buildTreeGeometry } from './treeGeometry.js';
import type { MeshData } from './villageGeometry.js';

/** Height of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HEIGHT = 3;
/** Half extent of the trunk collider at scale 1 (m). */
export const TRUNK_COLLIDER_HALF = 0.25;
/** Edge length of a forest tile (m): the unit of frustum culling and shadow selection. */
export const FOREST_TILE_SIZE = 48;
/** Tallest tree at scale 1.3 is ~9.6 m; its shadow can reach into the shadow range from that far. */
const SHADOW_MARGIN = 12;

function vertexData(mesh: MeshData, uvScale = 1): VertexData {
  const data = new VertexData();
  data.positions = mesh.positions;
  data.normals = mesh.normals;
  data.colors = mesh.colors;
  data.uvs = mesh.uvs ? scaleUvs(mesh.uvs, uvScale) : null;
  data.indices = mesh.indices;
  return data;
}

/**
 * Crown material: the foliage atlas with alpha test (cutout leaves, no
 * sorting), drawn from both sides. The cards carry volume normals (away from
 * the crown center), so both sides shade alike.
 */
function foliageMaterial(scene: Scene): PBRMaterial {
  const material = new PBRMaterial('tree-foliage', scene);
  material.albedoTexture = createFoliageTexture(scene);
  material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
  material.alphaCutOff = 0.45;
  material.backFaceCulling = false;
  material.twoSidedLighting = false;
  material.metallic = 0;
  material.roughness = 0.8;
  material.environmentIntensity = 0.8;
  material.forceIrradianceInFragment = true; // one varying less: headroom below WebGPU's limit of 16
  return material;
}

/**
 * Thin-instance matrix buffer: uniform scale, rotation about Y, translation,
 * in Babylon's Matrix layout (row vectors, translation in elements 12–14).
 */
export function treeMatrices(trees: readonly TreeInstance[]): Float32Array {
  const buffer = new Float32Array(trees.length * 16);
  trees.forEach((t, i) => {
    const c = Math.cos(t.yaw) * t.scale;
    const s = Math.sin(t.yaw) * t.scale;
    buffer.set([c, 0, -s, 0, 0, t.scale, 0, 0, s, 0, c, 0, t.x, t.y, t.z, 1], i * 16);
  });
  return buffer;
}

/**
 * Instanced forest split into tiles: per tree kind and tile one thin-instanced
 * trunk mesh (photo bark) and one crown mesh (alpha-tested foliage cards);
 * only tiles near the camera cast shadows – the shadow range ends at
 * 60–120 m anyway.
 */
export class Forest extends TiledInstances<TreeInstance, TreeKind> {
  constructor(scene: Scene, trees: readonly TreeInstance[], renderQuality: RenderQuality) {
    const foliage = foliageMaterial(scene);
    const parts = (kind: TreeKind): InstancePart[] => {
      const geometry = buildTreeGeometry(kind);
      const bark = photoMaterial(scene, `tree-bark-${kind}`, kind === 'conifer' ? 'bark-conifer' : 'bark-broadleaf', { metersPerTile: 1.1 });
      return [
        { name: 'trunk', geometry: vertexData(geometry.trunk, photoUvScale(bark)), material: bark },
        { name: 'crown', geometry: vertexData(geometry.crown), material: foliage },
      ];
    };
    super(scene, renderQuality, {
      name: 'trees',
      items: trees,
      kinds: { conifer: parts('conifer'), broadleaf: parts('broadleaf') },
      kindOf: (t) => t.kind,
      matrices: treeMatrices,
      tileSize: FOREST_TILE_SIZE,
      shadowMargin: SHADOW_MARGIN,
    });
  }
}
