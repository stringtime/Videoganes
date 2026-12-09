import { describe, expect, it } from 'vitest';
import { compareDrawOrder, type DrawItem } from '../src/RenderOrder.js';

describe('compareDrawOrder', () => {
  it('draws near before far within a layer, and later layers last', () => {
    const items: (DrawItem & { name: string })[] = [
      { name: 'sky', layer: 2, distanceSq: 0 },
      { name: 'far tree', layer: 0, distanceSq: 900 },
      { name: 'terrain', layer: 1, distanceSq: 4 },
      { name: 'near tree', layer: 0, distanceSq: 25 },
      { name: 'player', layer: 0, distanceSq: 9 },
    ];
    expect(items.sort(compareDrawOrder).map((i) => i.name)).toEqual(['player', 'near tree', 'far tree', 'terrain', 'sky']);
  });

  it('is 0 for equal items (stable for the sort)', () => {
    expect(compareDrawOrder({ layer: 0, distanceSq: 1 }, { layer: 0, distanceSq: 1 })).toBe(0);
  });
});
