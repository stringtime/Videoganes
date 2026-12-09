/**
 * A square, regularly sampled height grid centered on the origin.
 *
 * Row r lies at z = half - r·spacing (rows run toward -Z), column c at
 * x = -half + c·spacing – the vertex order of Babylon's CreateGround, so the
 * render mesh and `heightAt` describe exactly the same triangles. Each cell is
 * split along the diagonal from (r, c) to (r + 1, c + 1).
 */
export class HeightField {
  /** Number of cells per side. */
  readonly cells: number;
  /** Number of samples per side (cells + 1). */
  readonly samplesPerSide: number;
  readonly spacing: number;
  readonly half: number;
  readonly heights: Float32Array;

  constructor(
    readonly size: number,
    cells: number,
    heights?: Float32Array,
  ) {
    if (!(size > 0) || !Number.isFinite(size)) throw new RangeError(`size must be > 0, got ${size}`);
    if (!Number.isInteger(cells) || cells < 1) throw new RangeError(`cells must be an integer >= 1, got ${cells}`);
    this.cells = cells;
    this.samplesPerSide = cells + 1;
    this.spacing = size / cells;
    this.half = size / 2;
    const count = this.samplesPerSide * this.samplesPerSide;
    if (heights && heights.length !== count) throw new RangeError(`expected ${count} heights, got ${heights.length}`);
    this.heights = heights ?? new Float32Array(count);
  }

  /** Fill every sample from a height function of world (x, z). */
  static fromFunction(size: number, cells: number, height: (x: number, z: number) => number): HeightField {
    const field = new HeightField(size, cells);
    const n = field.samplesPerSide;
    for (let r = 0; r < n; r++) {
      const z = field.half - r * field.spacing;
      for (let c = 0; c < n; c++) field.heights[r * n + c] = height(-field.half + c * field.spacing, z);
    }
    return field;
  }

  sample(row: number, column: number): number {
    const n = this.samplesPerSide;
    const r = Math.min(Math.max(row, 0), n - 1);
    const c = Math.min(Math.max(column, 0), n - 1);
    return this.heights[r * n + c]!;
  }

  /** World X of a column / Z of a row. */
  columnX(column: number): number {
    return -this.half + column * this.spacing;
  }
  rowZ(row: number): number {
    return this.half - row * this.spacing;
  }

  /** Height of the triangulated surface at world (x, z); clamped to the field's edge outside it. */
  heightAt(x: number, z: number): number {
    const gx = Math.min(Math.max((x + this.half) / this.spacing, 0), this.cells);
    const gr = Math.min(Math.max((this.half - z) / this.spacing, 0), this.cells);
    const c = Math.min(Math.floor(gx), this.cells - 1);
    const r = Math.min(Math.floor(gr), this.cells - 1);
    const fx = gx - c;
    const fr = gr - r;
    const a = this.sample(r, c);
    const d = this.sample(r + 1, c + 1);
    if (fx >= fr) {
      const b = this.sample(r, c + 1);
      return a + (b - a) * fx + (d - b) * fr;
    }
    const cc = this.sample(r + 1, c);
    return a + (cc - a) * fr + (d - cc) * fx;
  }

  /** Lowest surface height under a square footprint (for placing objects on slopes). */
  minHeightUnder(x: number, z: number, halfExtent: number): number {
    let min = this.heightAt(x, z);
    for (const dx of [-halfExtent, halfExtent]) {
      for (const dz of [-halfExtent, halfExtent]) min = Math.min(min, this.heightAt(x + dx, z + dz));
    }
    return min;
  }

  /** Upward unit normal at world (x, z), from central differences of the surface (step = spacing). */
  normalAt(x: number, z: number): [number, number, number] {
    const e = this.spacing;
    const dhdx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dhdz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const len = Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
    return [-dhdx / len, 1 / len, -dhdz / len];
  }

  /** Upward unit normal of the smooth surface at a sample (central differences). */
  normalAtSample(row: number, column: number): [number, number, number] {
    const dhdx = (this.sample(row, column + 1) - this.sample(row, column - 1)) / (2 * this.spacing);
    // Rows run toward -Z, so dh/dz = -(next row - previous row) / (2·spacing).
    const dhdz = -(this.sample(row + 1, column) - this.sample(row - 1, column)) / (2 * this.spacing);
    const nx = -dhdx;
    const ny = 1;
    const nz = -dhdz;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    return [nx / len, ny / len, nz / len];
  }
}
