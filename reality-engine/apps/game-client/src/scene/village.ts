import { Mesh, VertexData, type Scene } from '@reality/web-runtime/babylon';
import type { VillagePlan } from '@reality/world-engine';
import { pbr } from './materials.js';
import { buildVillageGeometry } from './villageGeometry.js';

/** The whole village as one vertex-colored mesh: one draw call, one shadow caster. */
export function createVillage(scene: Scene, plan: VillagePlan): Mesh {
  const geometry = buildVillageGeometry(plan);
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.colors = geometry.colors;
  data.indices = geometry.indices;
  const mesh = new Mesh('village', scene);
  data.applyToMesh(mesh, false);
  mesh.material = pbr(scene, 'village', '#ffffff', 0.85);
  mesh.receiveShadows = true;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}
