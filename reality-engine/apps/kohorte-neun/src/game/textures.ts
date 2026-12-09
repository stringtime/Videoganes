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

export function jungleGround(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'jungle-ground', 512, (ctx, n) => {
    ctx.fillStyle = '#2a3b21';
    ctx.fillRect(0, 0, n, n);
    blobs(ctx, rng, n, ['#36522a', '#1d2e17', '#4d4a2a', '#2f4425'], 320, 6, 46);
    speckle(ctx, rng, n, 3000, ['#5d7a3c', '#203018', '#6e6a40']);
    const leaves = ['#4f7038', '#3e5c2e', '#6a7a3a', '#2a4020'];
    for (let i = 0; i < 1400; i++) {
      ctx.strokeStyle = leaves[i % 4]!;
      ctx.lineWidth = rng.range(1, 2.6);
      const a = rng.range(0, n);
      const b = rng.range(0, n);
      const q = rng.range(0, 6);
      const l = rng.range(4, 13);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.quadraticCurveTo(a + Math.cos(q + 0.5) * l * 0.6, b + Math.sin(q + 0.5) * l * 0.6, a + Math.cos(q) * l, b + Math.sin(q) * l);
      ctx.stroke();
    }
  });
}

export function rockTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'ruin-rock', 256, (ctx, n) => {
    ctx.fillStyle = '#5b6052';
    ctx.fillRect(0, 0, n, n);
    blobs(ctx, rng, n, ['#6f7564', '#474b40', '#7a7c6a', '#525646'], 140, 6, 34);
    speckle(ctx, rng, n, 2000, ['#3a3d33', '#80846f']);
    ctx.strokeStyle = 'rgba(20,22,16,.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      let a = rng.range(0, n);
      let b = rng.range(0, n);
      ctx.moveTo(a, b);
      for (let k = 0; k < 6; k++) {
        a += rng.range(-22, 22);
        b += rng.range(-22, 22);
        ctx.lineTo(a, b);
      }
      ctx.stroke();
    }
    // Carved block seams: the ruins were built, not grown.
    ctx.strokeStyle = 'rgba(25,27,20,.45)';
    ctx.lineWidth = 3;
    for (let y = 0; y <= n; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(n, y);
      ctx.stroke();
      for (let x = (y / 64) % 2 ? 0 : 64; x < n; x += 128) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 64);
        ctx.stroke();
      }
    }
  });
}

export function barkTexture(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'bark', 256, (ctx, n) => {
    ctx.fillStyle = '#4a3a28';
    ctx.fillRect(0, 0, n, n);
    const tones = ['#3a2c1e', '#5a4a34', '#2c2216'];
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = tones[i % 3]!;
      ctx.lineWidth = rng.range(2, 6);
      const a = rng.range(0, n);
      ctx.beginPath();
      ctx.moveTo(a, 0);
      ctx.bezierCurveTo(a + rng.range(-20, 20), 80, a + rng.range(-20, 20), 170, a + rng.range(-10, 10), n);
      ctx.stroke();
    }
    blobs(ctx, rng, n, ['rgba(70,110,40,.6)'], 20, 6, 20);
  });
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

export function campGround(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'camp-ground', 512, (ctx, n) => {
    ctx.fillStyle = '#4d3b2a';
    ctx.fillRect(0, 0, n, n);
    blobs(ctx, rng, n, ['#5c4732', '#3a2c20', '#6a5a3a', '#45362a'], 340, 6, 46);
    speckle(ctx, rng, n, 4000, ['#7a6448', '#2c2118', '#8a7a58']);
    const tufts = ['#7b7a44', '#8c7a50', '#5a5a30'];
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 900; i++) {
      ctx.strokeStyle = tufts[i % 3]!;
      const a = rng.range(0, n);
      const b = rng.range(0, n);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(a + rng.range(-5, 5), b - rng.range(3, 10));
      ctx.stroke();
    }
  });
}

/** Wooden crates / barricades. */
export function campWood(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'camp-wood', 256, (ctx, n) => {
    ctx.fillStyle = '#5d4a36';
    ctx.fillRect(0, 0, n, n);
    const planks = ['#6e583f', '#634f39', '#735c41'];
    for (let b = 0; b < n; b += 32) {
      ctx.fillStyle = planks[(b / 32) % 3]!;
      ctx.fillRect(0, b + 2, n, 28);
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      for (let i = 0; i < 7; i++) ctx.fillRect(rng.range(0, n), b + rng.range(6, 24), rng.range(20, 70), 1);
    }
    ctx.strokeStyle = '#3a2c1e';
    ctx.lineWidth = 9;
    ctx.strokeRect(4, 4, n - 8, n - 8);
    ctx.beginPath();
    ctx.moveTo(4, 4);
    ctx.lineTo(n - 4, n - 4);
    ctx.stroke();
    ctx.fillStyle = '#8a8a80';
    for (const [a, b] of [[10, 10], [n - 14, 10], [10, n - 14], [n - 14, n - 14]] as const) ctx.fillRect(a, b, 5, 5);
  });
}

export function concrete(scene: Scene, rng: Random): DynamicTexture {
  return canvasTexture(scene, 'concrete', 256, (ctx, n) => {
    ctx.fillStyle = '#6f6a60';
    ctx.fillRect(0, 0, n, n);
    blobs(ctx, rng, n, ['#7a756a', '#5e5a52', '#837d70'], 120, 6, 30);
    speckle(ctx, rng, n, 3000, ['#4a4640', '#8e897c']);
    ctx.fillStyle = 'rgba(40,30,20,.35)';
    for (let i = 0; i < 10; i++) ctx.fillRect(rng.range(0, n), rng.range(n * 0.5, n), rng.range(2, 6), rng.range(30, 120));
    ctx.strokeStyle = 'rgba(0,0,0,.3)';
    ctx.lineWidth = 2;
    for (let b = 0; b < n; b += 64) {
      ctx.beginPath();
      ctx.moveTo(0, b);
      ctx.lineTo(n, b);
      ctx.stroke();
    }
  });
}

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
