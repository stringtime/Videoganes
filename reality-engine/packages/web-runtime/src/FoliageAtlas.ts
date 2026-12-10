import { RawTexture, Texture, type Scene } from './babylon.js';
import { Random } from '@reality/engine-core';

type Ctx = CanvasRenderingContext2D;
type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

/**
 * Where the atlas regions lie, as canvas pixel rectangles (top row first).
 * The world engine's tree geometry defines the layout (FOLIAGE_ATLAS_SIZE /
 * FOLIAGE_REGIONS); it is passed in so web-runtime stays independent of it.
 */
export interface FoliageAtlasLayout {
  size: number;
  regions: {
    broadleaf: Rect;
    coniferA: Rect;
    coniferB: Rect;
    coreBroadleaf: Rect;
    coreConifer: Rect;
  };
}

const hsl = (h: number, s: number, l: number, a = 1): string => `hsla(${h.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%, ${a})`;

/** One leaf: a pointed oval with a lighter half and a central vein. */
function leaf(ctx: Ctx, rng: Random, x: number, y: number, length: number, angle: number, hue: number, light: number): void {
  const width = length * rng.range(0.38, 0.5);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(-length / 2, 0);
  ctx.quadraticCurveTo(0, -width, length / 2, 0);
  ctx.quadraticCurveTo(0, width, -length / 2, 0);
  ctx.fillStyle = hsl(hue, 48, light);
  ctx.fill();
  // Lit half.
  ctx.beginPath();
  ctx.moveTo(-length / 2, 0);
  ctx.quadraticCurveTo(0, -width, length / 2, 0);
  ctx.closePath();
  ctx.fillStyle = hsl(hue - 4, 50, light + 6);
  ctx.fill();
  ctx.strokeStyle = hsl(hue + 6, 35, light + 14, 0.7);
  ctx.lineWidth = Math.max(1, length * 0.04);
  ctx.beginPath();
  ctx.moveTo(-length / 2, 0);
  ctx.lineTo(length / 2, 0);
  ctx.stroke();
  ctx.restore();
}

/** Leaf cluster on a few twigs, denser and darker toward the middle. */
function broadleafCluster(ctx: Ctx, rng: Random, r: Rect, opaque: boolean): void {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  if (opaque) {
    ctx.fillStyle = hsl(96, 40, 17);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  if (!opaque) {
    ctx.strokeStyle = hsl(28, 30, 22);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + rng.range(-1.2, 1.2);
      ctx.lineWidth = rng.range(3, 6);
      ctx.beginPath();
      ctx.moveTo(cx, r.y + r.h - 4);
      ctx.quadraticCurveTo(cx + Math.cos(a) * r.w * 0.2, cy, cx + Math.cos(a) * r.w * 0.42, cy + Math.sin(a) * r.h * 0.38);
      ctx.stroke();
    }
  }
  const count = opaque ? 5000 : 260;
  for (let i = 0; i < count; i++) {
    // Back to front: early leaves darker (inside), later lighter (outside).
    const k = i / count;
    let x: number;
    let y: number;
    if (opaque) {
      x = r.x + rng.range(0, r.w);
      y = r.y + rng.range(0, r.h);
    } else {
      const a = rng.range(0, Math.PI * 2);
      const d = Math.sqrt(rng.next()) * (r.w * 0.44) * (0.8 + 0.2 * Math.sin(a * 3 + 1));
      x = cx + Math.cos(a) * d;
      y = cy + Math.sin(a) * d * 0.95;
    }
    const length = opaque ? rng.range(8, 13) : rng.range(26, 44);
    leaf(ctx, rng, x, y, length, rng.range(0, Math.PI * 2), rng.range(84, 104), 14 + k * 20 + rng.range(-3, 3));
  }
  ctx.restore();
}

/** Spruce spray: a drooping axis with side twigs, all covered with short needles. */
function coniferSpray(ctx: Ctx, rng: Random, r: Rect, opaque: boolean): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  if (opaque) {
    ctx.fillStyle = hsl(140, 30, 12);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.lineCap = 'round';
  const needles = (x0: number, y0: number, x1: number, y1: number, size: number, freshTip: boolean): void => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const steps = Math.floor(len / 2.2);
    const a = Math.atan2(dy, dx);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const px = x0 + dx * t;
      const py = y0 + dy * t;
      const n = size * (1 - 0.35 * t);
      const fresh = freshTip && t > 0.7;
      for (const side of [-1, 1]) {
        const na = a + side * rng.range(0.7, 1.1);
        ctx.strokeStyle = fresh ? hsl(rng.range(95, 110), 45, rng.range(34, 42)) : hsl(rng.range(125, 145), rng.range(28, 38), rng.range(18, 30));
        ctx.lineWidth = size > 8 ? 1.6 : 1.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(na) * n, py + Math.sin(na) * n);
        ctx.stroke();
      }
    }
  };
  if (opaque) {
    for (let i = 0; i < 420; i++) {
      const x = r.x + rng.range(-20, r.w);
      const y = r.y + rng.range(0, r.h);
      const a = rng.range(0.2, 0.9);
      const l = rng.range(20, 45);
      needles(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, rng.range(4, 6), true);
    }
  } else {
    const y0 = r.y + r.h * 0.42;
    const x0 = r.x + 6;
    const x1 = r.x + r.w - 10;
    const droop = r.h * 0.16;
    const axis = (t: number): [number, number] => [x0 + (x1 - x0) * t, y0 + droop * t * t];
    // Side twigs, shorter toward the tip, angled forward.
    for (let t = 0.06; t < 0.95; t += rng.range(0.05, 0.08)) {
      const [px, py] = axis(t);
      const reach = r.h * 0.42 * (1 - t * 0.7);
      for (const side of [-1, 1]) {
        const a = rng.range(0.55, 0.85) * side;
        const ex = px + Math.cos(a) * reach;
        const ey = py + Math.sin(a) * reach;
        ctx.strokeStyle = hsl(25, 30, 22);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        needles(px, py, ex, ey, rng.range(10, 14) * (1 - t * 0.3), true);
      }
    }
    ctx.strokeStyle = hsl(25, 32, 20);
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const [px, py] = axis(t);
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    for (let t = 0; t < 1; t += 0.1) {
      const [ax, ay] = axis(t);
      const [bx, by] = axis(t + 0.1);
      needles(ax, ay, bx, by, 13, t > 0.8);
    }
  }
  ctx.restore();
}

/**
 * The foliage atlas, drawn once at startup from a fixed seed (no image
 * download): broadleaf clusters and spruce sprays with transparency for the
 * crown cards, opaque foliage for the crown cores. Transparent pixels get the
 * color of the nearest foliage (dilated) so mipmaps do not darken the edges.
 */
export function createFoliageTexture(scene: Scene, layout: FoliageAtlasLayout): RawTexture {
  const size = layout.size;
  const regions = layout.regions;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const rng = new Random('foliage-atlas');
  broadleafCluster(ctx, rng.fork('broadleaf'), regions.broadleaf, false);
  coniferSpray(ctx, rng.fork('conifer-a'), regions.coniferA, false);
  coniferSpray(ctx, rng.fork('conifer-b'), regions.coniferB, false);
  broadleafCluster(ctx, rng.fork('core-broadleaf'), regions.coreBroadleaf, true);
  coniferSpray(ctx, rng.fork('core-conifer'), regions.coreConifer, true);

  const image = ctx.getImageData(0, 0, size, size).data;
  // Un-premultiply is not needed (getImageData returns straight alpha); fill
  // transparent texels with neighbor colors, a few passes wide.
  const data = new Uint8Array(image.length);
  data.set(image);
  for (let pass = 0; pass < 4; pass++) {
    const source = data.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (source[i + 3]! > 0) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          const j = (yy * size + xx) * 4;
          if (source[j + 3]! === 0 && source[j]! === 0 && source[j + 1]! === 0 && source[j + 2]! === 0) continue;
          r += source[j]!;
          g += source[j + 1]!;
          b += source[j + 2]!;
          n++;
        }
        if (n > 0) {
          data[i] = r / n;
          data[i + 1] = g / n;
          data[i + 2] = b / n;
        }
      }
    }
  }
  // Canvas rows run top-down; texture row 0 is v = 0 (bottom): flip.
  const flipped = new Uint8Array(data.length);
  const row = size * 4;
  for (let y = 0; y < size; y++) flipped.set(data.subarray(y * row, (y + 1) * row), (size - 1 - y) * row);
  const texture = RawTexture.CreateRGBATexture(flipped, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.name = 'foliage-atlas';
  texture.hasAlpha = true;
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}
