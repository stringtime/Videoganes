export { scatterPoints, type ScatterOptions, type ScatterPoint } from './scatter.js';
export {
  DEFAULT_VEGETATION,
  planTrees,
  type TreeInstance,
  type TreeKind,
  type VegetationOptions,
} from './vegetation.js';
export { distanceToTile, groupIntoTiles, type Tile } from './tiles.js';
export {
  HOUSE_GAP,
  ROOF_COLORS,
  WALL_COLORS,
  houseBounds,
  planVillage,
  type Bounds,
  type Facing,
  type HouseSpec,
  type VillageOptions,
  type VillagePlan,
} from './village.js';
export {
  DEFAULT_GROUND_COVER,
  planGroundCover,
  type GroundCoverInstance,
  type GroundCoverKind,
  type GroundCoverOptions,
  type Rect,
} from './groundCover.js';
export { BiomeMap, DEFAULT_BIOMES, type Biome, type BiomeOptions, type BiomeWeights } from './biomes.js';
export { DEFAULT_BOULDERS, planBoulders, type BoulderInstance, type BoulderOptions } from './boulders.js';
export {
  FOLIAGE_ATLAS_SIZE,
  FOLIAGE_REGIONS,
  addTube,
  buildTreeGeometry,
  buildTropicalTreeGeometry,
  regionUv,
  type FoliageRegion,
  type TreeGeometry,
  type TreeDetail,
  type TreeMesh,
  type TropicalTreeKind,
  type UvRect,
} from './treeGeometry.js';
