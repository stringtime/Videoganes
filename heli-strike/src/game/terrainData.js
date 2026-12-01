// Mountain terrain for "Operation Mountain Strike". Pure (no Three.js):
// a height grid whose triangle interpolation matches the render mesh exactly,
// so physics contact, AI line of sight and graphics agree.
import { createNoise2D, fbm, mulberry32 } from '../core/noise.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

export const MAP = { size: 10240, seg: 384 };
MAP.half = MAP.size / 2;
MAP.cell = MAP.size / MAP.seg;

// Named sites. h is filled in after generation. r = flat radius, blend = transition.
export const SITES = {
  fob:     { x: 0, z: 0, r: 70, blend: 140, label: 'FOB FALKE' },
  farp:    { x: -1900, z: -1500, r: 40, blend: 110, label: 'FARP SATTEL' },
  pass:    { x: -700, z: -3300, r: 55, blend: 120, label: 'ADLERPASS' },
  convoyA: { x: 1600, z: -2000, r: 25, blend: 80 },
  convoyB: { x: 300, z: -4200, r: 25, blend: 80 },
  jtac:    { x: 1400, z: -4300, r: 35, blend: 90, label: 'JTAC BRAVO' },
  compound:{ x: 2300, z: -5100 + 400, r: 75, blend: 130, label: 'GEHÖFT HAMMER' },
  radar:   { x: -2200, z: -3900, r: 30, blend: 100, label: 'RADAR' },
  // sites of the additional missions
  hikers:  { x: -1900, z: -600, r: 28, blend: 90, label: 'GRAT' },
  crash:   { x: 3000, z: -1000, r: 32, blend: 100, label: 'ABSTURZSTELLE' },
  fortress:{ x: 2600, z: -2800, r: 95, blend: 150, label: 'FESTUNG' },
};

// Valley floor path (the road follows it)
export const ROAD = [
  [0, 150], [150, -700], [900, -1400], [1600, -2000], [1700, -2800], [1100, -3600], [300, -4200], [-200, -4700], [-600, -5000],
];
export const ROAD_BRANCH = [[1100, -3600], [1600, -4100], [2300, -4700]];

export function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) best = d;
  }
  return best;
}

export class TerrainData {
  constructor(seed = 7) {
    this.nA = createNoise2D(seed); this.nB = createNoise2D(seed * 3 + 1); this.nC = createNoise2D(seed * 7 + 5);
    this.rand = mulberry32(seed);
    for (const s of Object.values(SITES)) s.h = undefined;
    this.build();
  }

  raw(x, z) {
    // big mountain masses + ridges
    const base = 1300 + fbm(this.nA, x * 0.00022, z * 0.00022, 4) * 650;
    const r = 1 - Math.abs(this.nB(x * 0.00045, z * 0.00045));
    let h = base + Math.pow(r, 2.6) * 900;
    h += fbm(this.nC, x * 0.0021, z * 0.0021, 4) * 60;
    // valley along the road
    const dv = Math.min(distToPolyline(x, z, ROAD), distToPolyline(x, z, ROAD_BRANCH) * 1.2);
    const valley = smoothstep(120, 1100, dv);
    const floor = 1120 + (-z) * 0.03 + fbm(this.nA, x * 0.001 + 9, z * 0.001, 2) * 25;
    h = lerp(floor, Math.max(h, floor + 40), valley);
    // map rim raised (natural boundary)
    const edge = Math.max(Math.abs(x), Math.abs(z)) / MAP.half;
    h += smoothstep(0.82, 1.0, edge) * 900;
    return h;
  }

  build() {
    const n = MAP.seg + 1;
    const H = new Float32Array(n * n);
    // site base heights from raw terrain (min of area for pads)
    for (const s of Object.values(SITES)) s.h = this.raw(s.x, s.z);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = -MAP.half + i * MAP.cell, z = -MAP.half + j * MAP.cell;
        let h = this.raw(x, z);
        for (const s of Object.values(SITES)) {
          const d = Math.hypot(x - s.x, z - s.z);
          if (d < s.r + s.blend) h = lerp(s.h, h, smoothstep(s.r, s.r + s.blend, d));
        }
        // road bed slightly flattened
        H[j * n + i] = h;
      }
    }
    // soften the sharpest mountain crests (zig-zag at grid resolution), valleys untouched
    for (let pass = 0; pass < 4; pass++) {
      const S = H.slice();
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
        const k = j * n + i, h = S[k];
        const w = smoothstep(1500, 2200, h) * 0.85;
        if (w <= 0) continue;
        const avg = (S[k - 1] + S[k + 1] + S[k - n] + S[k + n]) * 0.15 + (S[k - n - 1] + S[k - n + 1] + S[k + n - 1] + S[k + n + 1]) * 0.1;
        H[k] = h + (avg - h) * w;
      }
    }
    this.H = H; this.n = n;
  }

  // Height with triangle interpolation identical to the render mesh
  height(x, z) {
    const n = this.n, c = MAP.cell;
    const gx = clamp((x + MAP.half) / c, 0, MAP.seg - 1e-6), gz = clamp((z + MAP.half) / c, 0, MAP.seg - 1e-6);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const H = this.H;
    const ha = H[j * n + i], hd = H[j * n + i + 1], hb = H[(j + 1) * n + i], hc = H[(j + 1) * n + i + 1];
    if (fx + fz <= 1) return ha + (hd - ha) * fx + (hb - ha) * fz;
    return hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fz);
  }

  normal(x, z) {
    const e = 2;
    const hx = this.height(x + e, z) - this.height(x - e, z);
    const hz = this.height(x, z + e) - this.height(x, z - e);
    const l = Math.hypot(hx, 2 * e, hz);
    return { x: -hx / l, y: 2 * e / l, z: -hz / l };
  }

  // true if the straight segment a->b clears the terrain
  lineOfSight(a, b, clearance = 2) {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const steps = Math.max(4, Math.ceil(d / 40));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (y < this.height(x, z) + clearance) return false;
    }
    return true;
  }

  // ray march along dir from origin; returns distance or null
  raycast(o, dir, maxDist = 8000) {
    let prev = 0;
    for (let t = 5; t < maxDist; t += Math.max(4, t * 0.02)) {
      const y = o.y + dir.y * t, x = o.x + dir.x * t, z = o.z + dir.z * t;
      if (y < this.height(x, z)) {
        let lo = prev, hi = t;
        for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; if (o.y + dir.y * m < this.height(o.x + dir.x * m, o.z + dir.z * m)) hi = m; else lo = m; }
        return hi;
      }
      prev = t;
    }
    return null;
  }

  roadPoint(pts, t) {
    // t in [0,1] along the polyline by length
    const lens = []; let L = 0;
    for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); lens.push(l); L += l; }
    let d = clamp(t, 0, 1) * L;
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i]) { const f = d / lens[i]; return { x: lerp(pts[i][0], pts[i + 1][0], f), z: lerp(pts[i][1], pts[i + 1][1], f), dir: Math.atan2(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) }; }
      d -= lens[i];
    }
    const k = pts.length - 1; return { x: pts[k][0], z: pts[k][1], dir: 0 };
  }
}
