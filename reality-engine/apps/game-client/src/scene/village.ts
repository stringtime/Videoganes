import { Mesh, VertexData, type PBRMaterial, type Scene } from '@reality/web-runtime/babylon';
import type { VillagePlan } from '@reality/world-engine';
import { pbr } from './materials.js';
import { TINT_GAIN, photoMaterial, photoUvScale, scaleUvs } from './photoMaterials.js';
import { VILLAGE_SURFACES, buildVillageGeometry, type VillageSurface } from './villageGeometry.js';

/** Surfaces whose vertex color tints a normalized photo texture. */
const TINTED: ReadonlySet<VillageSurface> = new Set(['plaster', 'roof']);

function villageMaterial(scene: Scene, surface: VillageSurface): PBRMaterial {
  switch (surface) {
    case 'plaster':
      return photoMaterial(scene, 'village-plaster', 'plaster', { metersPerTile: 3, bumpLevel: 0.8 });
    case 'roof':
      return photoMaterial(scene, 'village-roof', 'roof', { metersPerTile: 2.2 });
    case 'wood':
      return photoMaterial(scene, 'village-wood', 'wood', { metersPerTile: 1.6 });
    case 'stone':
      return photoMaterial(scene, 'village-stone', 'stone', { metersPerTile: 1.8 });
    case 'glass':
      return pbr(scene, 'village-glass', '#ffffff', 0.12);
    case 'water':
      return pbr(scene, 'village-water', '#ffffff', 0.05);
  }
}

/**
 * The village as one mesh per surface (plaster, roof, wood, stone, glass,
 * water): six draw calls and shadow casters for all houses together.
 */
export function createVillage(scene: Scene, plan: VillagePlan): Mesh[] {
  const geometry = buildVillageGeometry(plan);
  return VILLAGE_SURFACES.map((surface) => {
    const part = geometry[surface];
    const data = new VertexData();
    data.positions = part.positions;
    data.normals = part.normals;
    data.colors = TINTED.has(surface) ? part.colors.map((c, i) => (i % 4 === 3 ? c : c * TINT_GAIN)) : part.colors;
    const material = villageMaterial(scene, surface);
    data.uvs = part.uvs ? scaleUvs(part.uvs, photoUvScale(material)) : null;
    data.indices = part.indices;
    const mesh = new Mesh(`village-${surface}`, scene);
    data.applyToMesh(mesh, false);
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  });
}
