import type { AbstractMesh, Scene, SubMesh } from './babylon.js';

/** What the opaque sort looks at for one sub-mesh. */
export interface DrawItem {
  /** 0 = normal objects, higher layers are drawn later (terrain, then sky). */
  layer: number;
  /** Squared distance from the camera to the bounding-sphere center. */
  distanceSq: number;
}

/** Layer first, then nearest first. Pure, so the order rule is unit-testable. */
export function compareDrawOrder(a: DrawItem, b: DrawItem): number {
  return a.layer - b.layer || a.distanceSq - b.distanceSq;
}

/**
 * Opaque draw order. Babylon's default groups opaque meshes by material, so a
 * big mesh created early (terrain) is shaded first and then overdrawn by every
 * tree in front of it. Front-to-back lets the GPU's early depth test skip
 * hidden pixels; the terrain and the sky go last because they cover the most
 * screen and hide the least.
 *
 * Note: Babylon computes `_distanceToCamera` only for transparent meshes, so
 * the distance is computed here.
 */
export class RenderOrder {
  private readonly layers = new WeakMap<AbstractMesh, number>();
  private enabled = false;
  private readonly a: DrawItem = { layer: 0, distanceSq: 0 };
  private readonly b: DrawItem = { layer: 0, distanceSq: 0 };

  constructor(private readonly scene: Scene) {}

  /** Assign a mesh to a later layer (terrain: 1, sky: 2). */
  setLayer(mesh: AbstractMesh, layer: number): void {
    this.layers.set(mesh, layer);
  }

  get frontToBack(): boolean {
    return this.enabled;
  }

  set frontToBack(on: boolean) {
    this.enabled = on;
    // null restores Babylon's default (grouped by material).
    this.scene.setRenderingOrder(0, on ? this.compare : null);
  }

  private readonly compare = (x: SubMesh, y: SubMesh): number =>
    compareDrawOrder(this.fill(this.a, x), this.fill(this.b, y));

  private fill(item: DrawItem, subMesh: SubMesh): DrawItem {
    const camera = this.scene.activeCamera?.globalPosition;
    const center = subMesh.getBoundingInfo().boundingSphere.centerWorld;
    const dx = center.x - (camera?.x ?? 0);
    const dy = center.y - (camera?.y ?? 0);
    const dz = center.z - (camera?.z ?? 0);
    item.layer = this.layers.get(subMesh.getMesh()) ?? 0;
    item.distanceSq = dx * dx + dy * dy + dz * dz;
    return item;
  }
}
