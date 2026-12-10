import { DynamicTexture, Texture, type Scene } from '@reality/web-runtime/babylon';
import type { Random } from '@reality/engine-core';

type Ctx = CanvasRenderingContext2D;

/** Procedural texture drawn once on a canvas (no external assets). */
export function canvasTexture(
  scene: Scene,
  name: string,
  size: number,
  draw: (ctx: Ctx, size: number) => void,
  options: { alpha?: boolean; wrap?: boolean; mipmaps?: boolean } = {},
): DynamicTexture {
  const texture = new DynamicTexture(name, { width: size, height: size }, scene, options.mipmaps ?? true);
  const ctx = texture.getContext() as unknown as Ctx;
  ctx.clearRect(0, 0, size, size);
  draw(ctx, size);
  texture.hasAlpha = options.alpha ?? false;
  texture.update(true);
  const mode = options.wrap === false ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
  texture.wrapU = mode;
  texture.wrapV = mode;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

function blobs(ctx: Ctx, rng: Random, n: number, colors: readonly string[], count: number, rMin: number, rMax: number): void {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = rng.range(0.2, 0.65);
    ctx.fillStyle = colors[i % colors.length]!;
    const r = rng.range(rMin, rMax);
    ctx.beginPath();
    ctx.ellipse(rng.range(0, n), rng.range(0, n), r, r * 0.7, rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function speckle(ctx: Ctx, rng: Random, n: number, count: number, colors: readonly string[]): void {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = rng.range(0.2, 0.6);
    ctx.fillStyle = colors[i % colors.length]!;
    ctx.fillRect(rng.range(0, n), rng.range(0, n), rng.range(1, 3), rng.range(1, 3));
  }
  ctx.globalAlpha = 1;
}

export function fernTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(
    scene,
    'fern',
    256,
    (ctx, n) => {
      const s = n / 128;
      ctx.scale(s, s);
      const greens = ['#4f7a34', '#5d8a3a', '#3e6a2c'];
      for (let frond = 0; frond < 5; frond++) {
        const bx = 64 + rng.range(-20, 20);
        const a = rng.range(-0.5, 0.5);
        const ex = bx + Math.sin(a) * 40;
        const ey = 10 + rng.range(0, 30);
        ctx.strokeStyle = '#3c5e2a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(64, 128);
        ctx.quadraticCurveTo(bx, 70, ex, ey);
        ctx.stroke();
        for (let t = 0.15; t < 0.95; t += 0.07) {
          const px = 64 + (ex - 64) * t + Math.sin(t * 3) * (bx - 64) * 0.6;
          const py = 128 + (ey - 128) * t;
          const l = 26 * (1 - t) + 6;
          ctx.fillStyle = greens[Math.floor(t * 20) % 3]!;
          for (const d of [-1, 1]) {
            ctx.beginPath();
            ctx.ellipse(px + d * l * 0.5, py - 3, l * 0.5, 3.2, d * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    { alpha: true, wrap: false },
  );
}

/** Soft round sprite for additive particles. */
export function dotTexture(scene: Scene): DynamicTexture {
  return canvasTexture(
    scene,
    'fx-dot',
    64,
    (ctx, n) => {
      const g = ctx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, n, n);
    },
    { alpha: true, wrap: false },
  );
}

export function smokeTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(
    scene,
    'fx-smoke',
    64,
    (ctx, n) => {
      for (let i = 0; i < 14; i++) {
        const a = rng.range(18, 46);
        const b = rng.range(18, 46);
        const r = rng.range(10, 20);
        const g = ctx.createRadialGradient(a, b, 0, a, b, r);
        g.addColorStop(0, 'rgba(255,255,255,.35)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, n, n);
      }
    },
    { alpha: true, wrap: false },
  );
}

export function scorchTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(
    scene,
    'fx-scorch',
    128,
    (ctx, n) => {
      const c = n / 2;
      const g = ctx.createRadialGradient(c, c, 4, c, c, c - 2);
      g.addColorStop(0, 'rgba(5,4,3,.95)');
      g.addColorStop(0.6, 'rgba(20,14,8,.6)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, n, n);
      ctx.strokeStyle = 'rgba(0,0,0,.5)';
      for (let i = 0; i < 24; i++) {
        ctx.lineWidth = rng.range(1, 3);
        const a = rng.range(0, Math.PI * 2);
        const l = rng.range(30, 62);
        ctx.beginPath();
        ctx.moveTo(c, c);
        ctx.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l);
        ctx.stroke();
      }
    },
    { alpha: true, wrap: false },
  );
}

// --- Bunker (metal) ---------------------------------------------------------

export function metalFloor(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'metal-floor', 512, (ctx, n) => {
    ctx.fillStyle = '#2a2e2b';
    ctx.fillRect(0, 0, n, n);
    const tones = ['#343935', '#2d322e', '#30352f'];
    for (let a = 0; a < n; a += 128) {
      for (let b = 0; b < n; b += 128) {
        ctx.fillStyle = tones[((a + b) / 128) % 3]!;
        ctx.fillRect(a + 3, b + 3, 122, 122);
        ctx.fillStyle = 'rgba(255,255,255,.035)';
        for (let i = 0; i < 10; i++) ctx.fillRect(a + 3, b + 3 + i * 12, 122, 5);
        ctx.fillStyle = 'rgba(255,255,255,.09)';
        ctx.fillRect(a + 3, b + 3, 122, 2);
        ctx.fillStyle = 'rgba(0,0,0,.5)';
        for (const [u, v] of [[10, 10], [112, 10], [10, 112], [112, 112]] as const) ctx.fillRect(a + u, b + v, 5, 5);
      }
    }
    blobs(ctx, rng, n, ['rgba(40,25,10,.55)', 'rgba(10,10,10,.5)'], 40, 8, 46);
    speckle(ctx, rng, n, 1500, ['#555', '#222']);
  });
}

export function metalWall(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'metal-wall', 256, (ctx, n) => {
    ctx.fillStyle = '#454d47';
    ctx.fillRect(0, 0, n, n);
    for (let b = 0; b < n; b += 64) {
      ctx.fillStyle = b % 128 ? '#515a54' : '#4a534d';
      ctx.fillRect(4, b + 4, n - 8, 56);
      ctx.fillStyle = 'rgba(255,255,255,.12)';
      ctx.fillRect(4, b + 4, n - 8, 2);
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fillRect(4, b + 58, n - 8, 2);
      for (const u of [12, n - 16]) ctx.fillRect(u, b + 12, 4, 4);
    }
    blobs(ctx, rng, n, ['rgba(60,35,15,.4)'], 12, 4, 20);
    // Hazard stripe along the floor edge (canvas bottom = bottom of the wall).
    ctx.fillStyle = '#c8641e';
    for (let a = 0; a < n; a += 32) ctx.fillRect(a, n - 14, 16, 10);
  });
}

/** Blast door: diagonal hazard stripes. */
export function doorTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'door', 128, (ctx, n) => {
    ctx.fillStyle = '#231a12';
    ctx.fillRect(0, 0, n, n);
    ctx.strokeStyle = '#d8761e';
    ctx.lineWidth = 16;
    for (let q = -n; q < n * 2; q += 44) {
      ctx.beginPath();
      ctx.moveTo(q, 0);
      ctx.lineTo(q + n, n);
      ctx.stroke();
    }
    speckle(ctx, rng, n, 400, ['#000', '#553']);
  });
}

// --- Camp ------------------------------------------------------------------

export function grassTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(
    scene,
    'dry-grass',
    128,
    (ctx) => {
      const tones = ['#8a7a48', '#a08a52', '#6e6638', '#b09a60'];
      for (let i = 0; i < 40; i++) {
        ctx.strokeStyle = tones[i % 4]!;
        ctx.lineWidth = rng.range(1.5, 3);
        const b = rng.range(10, 118);
        ctx.beginPath();
        ctx.moveTo(b, 128);
        ctx.quadraticCurveTo(b + rng.range(-10, 10), 70, b + rng.range(-30, 30), rng.range(20, 70));
        ctx.stroke();
      }
    },
    { alpha: true, wrap: false },
  );
}

/** Soft vertical light cone under camp floodlights. */
export function coneTexture(scene: Scene): DynamicTexture {
  return canvasTexture(
    scene,
    'light-cone',
    64,
    (ctx, n) => {
      const g = ctx.createLinearGradient(0, 0, 0, n);
      g.addColorStop(0, 'rgba(255,255,255,.0)');
      g.addColorStop(1, 'rgba(255,255,255,.9)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, n, n);
    },
    { alpha: true, wrap: false },
  );
}
