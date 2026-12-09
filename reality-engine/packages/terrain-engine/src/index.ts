export { createNoise2D, fbm, smoothstep, type Noise2D, type FractalOptions } from './noise.js';
export { HeightField } from './HeightField.js';
export { buildTerrainMeshData, type TerrainColorFunction, type TerrainMeshData } from './terrainMesh.js';
export {
  DEFAULT_TERRAIN,
  createTerrainHeightFunction,
  generateTerrain,
  type FlatZone,
  type TerrainOptions,
} from './terrainGenerator.js';
export {
  buildTerrainChunkData,
  chooseChunkLevel,
  chunkBounds,
  chunkEdgeError,
  terrainChunkGrid,
  type ChunkBuildOptions,
  type ChunkSpec,
} from './terrainChunks.js';
