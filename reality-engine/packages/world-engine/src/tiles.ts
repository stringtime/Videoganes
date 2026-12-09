/** A square world tile holding the items whose position falls inside it. */
export interface Tile<T> {
  /** Integer tile coordinates: x ∈ [column·size, (column+1)·size). */
  column: number;
  row: number;
  minX: number;
  minZ: number;
  size: number;
  items: T[];
}

/**
 * Groups positioned items into square tiles of `tileSize` meters, aligned to
 * the world origin. Only non-empty tiles are returned, ordered by row, then
 * column; items keep their input order. Used to split instanced vegetation
 * into cullable pieces (and later for streaming).
 */
export function groupIntoTiles<T extends { x: number; z: number }>(items: readonly T[], tileSize: number): Tile<T>[] {
  if (!(tileSize > 0)) throw new RangeError(`tileSize must be > 0, got ${tileSize}`);
  const tiles = new Map<string, Tile<T>>();
  for (const item of items) {
    const column = Math.floor(item.x / tileSize);
    const row = Math.floor(item.z / tileSize);
    const key = `${column}:${row}`;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { column, row, minX: column * tileSize, minZ: row * tileSize, size: tileSize, items: [] };
      tiles.set(key, tile);
    }
    tile.items.push(item);
  }
  return [...tiles.values()].sort((a, b) => a.row - b.row || a.column - b.column);
}

/** Horizontal distance from (x, z) to the nearest point of the tile's square (0 inside). */
export function distanceToTile(tile: Pick<Tile<unknown>, 'minX' | 'minZ' | 'size'>, x: number, z: number): number {
  const dx = Math.max(tile.minX - x, 0, x - (tile.minX + tile.size));
  const dz = Math.max(tile.minZ - z, 0, z - (tile.minZ + tile.size));
  return Math.sqrt(dx * dx + dz * dz);
}
