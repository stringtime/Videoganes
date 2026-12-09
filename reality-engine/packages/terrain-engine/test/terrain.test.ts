import { describe, expect, it } from 'vitest';
import { HeightField } from '../src/HeightField.js';
import { buildTerrainMeshData } from '../src/terrainMesh.js';
import { DEFAULT_TERRAIN, generateTerrain } from '../src/terrainGenerator.js';

describe('HeightField', () => {
  it('reproduces a plane exactly (bilinear-free triangle interpolation)', () => {
    const plane = (x: number, z: number) => 0.25 * x - 0.5 * z + 3;
    const field = HeightField.fromFunction(20, 10, plane);
    for (const [x, z] of [
      [0, 0],
      [3.3, -7.1],
      [-9.9, 9.9],
      [4.01, 4.99],
    ] as const) {
      expect(field.heightAt(x, z)).toBeCloseTo(plane(x, z), 5);
    }
  });

  it('matches the samples at grid points and clamps outside', () => {
    const field = HeightField.fromFunction(8, 4, (x, z) => x * x + z);
    expect(field.heightAt(-4, 4)).toBeCloseTo(16 + 4, 5); // row 0, column 0
    expect(field.heightAt(2, -2)).toBeCloseTo(4 - 2, 5);
    expect(field.heightAt(100, 100)).toBe(field.heightAt(4, 4));
  });

  it('interpolates on the same diagonal as the mesh triangles', () => {
    // One cell; corner (r0,c0)=0, (r0,c1)=0, (r1,c0)=0, (r1,c1)=1.
    // Row 0 is +Z, column 0 is -X. Diagonal runs (r0,c0)-(r1,c1).
    const field = new HeightField(2, 1, new Float32Array([0, 0, 0, 1]));
    // Cell centre lies on the diagonal: half way between 0 and 1.
    expect(field.heightAt(0, 0)).toBeCloseTo(0.5, 6);
    // Point near (r0,c1) corner (x=+1, z=+1) is in triangle (a,b,d).
    expect(field.heightAt(0.8, 0.8)).toBeCloseTo(0.1, 5);
    // Point near (r1,c0) corner (x=-1, z=-1) is in triangle (a,e,d).
    expect(field.heightAt(-0.8, -0.8)).toBeCloseTo(0.1, 5);
  });

  it('normals point up and tilt away from rising ground', () => {
    const field = HeightField.fromFunction(10, 10, (x) => x); // rises toward +X
    const [nx, ny, nz] = field.normalAtSample(5, 5);
    expect(ny).toBeGreaterThan(0);
    expect(nx).toBeLessThan(0);
    expect(nz).toBeCloseTo(0, 6);
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
    const [ax, ay, az] = field.normalAt(0.3, -1.7);
    expect(ax).toBeCloseTo(nx, 6);
    expect(ay).toBeCloseTo(ny, 6);
    expect(az).toBeCloseTo(0, 6);
  });
});

describe('generateTerrain', () => {
  const field = generateTerrain({ seed: 'reality-test-world' });

  it('is deterministic for a seed', () => {
    const again = generateTerrain({ seed: 'reality-test-world' });
    expect(again.heights).toEqual(field.heights);
    const other = generateTerrain({ seed: 'another-world' });
    expect(other.heights).not.toEqual(field.heights);
  });

  it('keeps the settlement plateau flat and has relief outside it', () => {
    // Exactly flat wherever a whole grid cell lies inside flatRadius.
    const guaranteedFlat = DEFAULT_TERRAIN.flatRadius - DEFAULT_TERRAIN.spacing * Math.SQRT2;
    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      for (const r of [0, 10, guaranteedFlat]) {
        expect(field.heightAt(Math.sin(angle) * r, Math.cos(angle) * r)).toBe(0);
      }
    }
    let min = Infinity;
    let max = -Infinity;
    for (let x = -100; x <= 100; x += 5) {
      for (let z = -100; z <= 100; z += 5) {
        if (Math.hypot(x, z) < DEFAULT_TERRAIN.blendRadius) continue;
        const h = field.heightAt(x, z);
        min = Math.min(min, h);
        max = Math.max(max, h);
      }
    }
    expect(max - min).toBeGreaterThan(3);
    // Mountains at the horizon are higher than the hills.
    expect(field.sample(0, 0)).toBeGreaterThan(max);
  });

  it('produces a mesh whose vertices lie on heightAt and whose triangles face up', () => {
    const mesh = buildTerrainMeshData(field);
    const n = field.samplesPerSide;
    expect(mesh.positions.length).toBe(n * n * 3);
    expect(mesh.indices.length).toBe(field.cells * field.cells * 6);
    expect(mesh.colors).toBeUndefined();
    const colored = buildTerrainMeshData(field, (h, ny) => [h > 10 ? 1 : 0, ny, 0.5]);
    expect(colored.colors?.length).toBe(n * n * 4);
    expect(colored.colors?.[3]).toBe(1);
    for (let i = 0; i < n * n; i += 997) {
      const x = mesh.positions[i * 3]!;
      const y = mesh.positions[i * 3 + 1]!;
      const z = mesh.positions[i * 3 + 2]!;
      expect(field.heightAt(x, z)).toBeCloseTo(y, 3);
    }
    // Babylon (left-handed, default front side) culls triangles that appear
    // counter-clockwise from the viewer; seen from above, ours must be clockwise:
    // cross((p1 - p0), (p2 - p0)).y < 0 in X/Z with Babylon's index order.
    const p = (index: number) => [mesh.positions[index * 3]!, mesh.positions[index * 3 + 2]!] as const;
    for (let t = 0; t < 4; t++) {
      const [a, b, c] = [mesh.indices[t * 3]!, mesh.indices[t * 3 + 1]!, mesh.indices[t * 3 + 2]!].map(p);
      const cross = (b![0] - a![0]) * (c![1] - a![1]) - (b![1] - a![1]) * (c![0] - a![0]);
      expect(Math.sign(cross)).toBe(Math.sign(referenceGroundCross()));
    }
  });
});

/** Winding of the first triangle of Babylon's CreateGround (same index pattern, flat 2×2 grid). */
function referenceGroundCross(): number {
  // CreateGround: row r at z = half - r, column c at x = -half + c; first triangle
  // indices (c+1)+(r+1)·n, (c+1)+r·n, c+r·n  →  (1,-?) … computed explicitly:
  const n = 2;
  const pos = (i: number) => [-0.5 + (i % n), 0.5 - Math.floor(i / n)] as const;
  const [a, b, c] = [1 + n, 1, 0].map(pos);
  return (b![0] - a![0]) * (c![1] - a![1]) - (b![1] - a![1]) * (c![0] - a![0]);
}

describe('flat zones', () => {
  const zone = { x: 0, z: 76, radius: 24, blend: 14 };
  const plain = generateTerrain({ seed: 'zones' });
  const leveled = generateTerrain({ seed: 'zones', flatZones: [zone] });

  it('levels the zone to one height (the drawn mesh included)', () => {
    const level = leveled.heightAt(zone.x, zone.z);
    const inner = zone.radius - DEFAULT_TERRAIN.spacing * Math.SQRT2;
    for (let a = 0; a < 16; a++) {
      const angle = (a / 16) * Math.PI * 2;
      for (const r of [0, inner / 2, inner]) {
        expect(leveled.heightAt(zone.x + Math.cos(angle) * r, zone.z + Math.sin(angle) * r)).toBeCloseTo(level, 9);
      }
    }
  });

  it('defaults the level to the mean natural height inside the radius', () => {
    let sum = 0;
    let n = 0;
    for (let dz = -zone.radius; dz <= zone.radius; dz += 2) {
      for (let dx = -zone.radius; dx <= zone.radius; dx += 2) {
        if (dx * dx + dz * dz > zone.radius * zone.radius) continue;
        sum += plain.heightAt(zone.x + dx, zone.z + dz);
        n++;
      }
    }
    // Sampled from the mesh here, from the exact function in the generator: close, not identical.
    expect(leveled.heightAt(zone.x, zone.z)).toBeCloseTo(sum / n, 1);
  });

  it('leaves the terrain beyond radius + blend unchanged and honors an explicit height', () => {
    for (const [x, z] of [[0, 20], [60, 76], [-40, 140]] as const) {
      expect(leveled.heightAt(x, z)).toBe(plain.heightAt(x, z));
    }
    const fixed = generateTerrain({ seed: 'zones', flatZones: [{ ...zone, height: 3 }] });
    expect(fixed.heightAt(zone.x, zone.z)).toBe(3);
  });
});
