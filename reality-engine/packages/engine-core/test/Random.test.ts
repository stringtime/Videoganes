import { describe, expect, it } from 'vitest';
import { Random, hashString } from '../src/index.js';

describe('Random', () => {
  it('is reproducible for the same seed', () => {
    const a = new Random('world-42');
    const b = new Random('world-42');
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('differs for different seeds', () => {
    expect(new Random(1).next()).not.toBe(new Random(2).next());
  });

  it('stays in range', () => {
    const r = new Random(7);
    for (let i = 0; i < 10_000; i++) {
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = r.int(-3, 4);
      expect(Number.isInteger(n) && n >= -3 && n < 4).toBe(true);
    }
  });

  it('roughly uniform distribution', () => {
    const r = new Random('uniform');
    const buckets = new Array<number>(10).fill(0);
    const n = 100_000;
    for (let i = 0; i < n; i++) buckets[Math.floor(r.next() * 10)]!++;
    for (const count of buckets) expect(Math.abs(count - n / 10)).toBeLessThan(n / 10 * 0.05);
  });

  it('forks independent but stable sub-streams', () => {
    const root = new Random('seed');
    const terrainA = root.fork('terrain');
    root.next(); // consuming the parent must not affect forks
    const terrainB = new Random('seed').fork('terrain');
    expect(terrainA.next()).toBe(terrainB.next());
    expect(new Random('seed').fork('npc').next()).not.toBe(new Random('seed').fork('terrain').next());
  });

  it('validates ranges', () => {
    const r = new Random(1);
    expect(() => r.int(5, 5)).toThrow(RangeError);
    expect(() => r.pick([])).toThrow(RangeError);
  });

  it('hashString is stable (FNV-1a)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
  });
});
