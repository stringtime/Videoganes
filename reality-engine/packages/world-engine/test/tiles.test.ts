import { describe, expect, it } from 'vitest';
import { distanceToTile, groupIntoTiles } from '../src/index.js';

describe('groupIntoTiles', () => {
  it('puts every item into exactly the tile containing it, negatives included', () => {
    const items = [
      { x: 0, z: 0 },
      { x: 9.99, z: 0.5 },
      { x: 10, z: 0 },
      { x: -0.01, z: -0.01 },
      { x: -10, z: 25 },
    ];
    const tiles = groupIntoTiles(items, 10);
    expect(tiles.map((t) => [t.column, t.row, t.items.length])).toEqual([
      [-1, -1, 1],
      [0, 0, 2],
      [1, 0, 1],
      [-1, 2, 1],
    ]);
    for (const t of tiles) {
      for (const i of t.items) {
        expect(i.x).toBeGreaterThanOrEqual(t.minX);
        expect(i.x).toBeLessThan(t.minX + t.size);
        expect(i.z).toBeGreaterThanOrEqual(t.minZ);
        expect(i.z).toBeLessThan(t.minZ + t.size);
      }
    }
    expect(tiles.reduce((n, t) => n + t.items.length, 0)).toBe(items.length);
  });

  it('rejects a non-positive tile size', () => {
    expect(() => groupIntoTiles([], 0)).toThrow(RangeError);
  });
});

describe('distanceToTile', () => {
  const tile = { minX: 0, minZ: 0, size: 10 };
  it('is 0 inside and on the border', () => {
    expect(distanceToTile(tile, 5, 5)).toBe(0);
    expect(distanceToTile(tile, 10, 0)).toBe(0);
  });
  it('measures to the nearest edge or corner', () => {
    expect(distanceToTile(tile, -3, 5)).toBe(3);
    expect(distanceToTile(tile, 5, 14)).toBe(4);
    expect(distanceToTile(tile, 13, 14)).toBe(5);
  });
});
