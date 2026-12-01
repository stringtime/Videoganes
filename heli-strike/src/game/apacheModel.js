// Procedural external AH-64D Longbow Apache (body frame: -Z forward, +Y up,
// origin at the centre of gravity). Dimensions follow public AH-64D
// figures: rotor Ø 14.63 m, tail rotor Ø 2.79 m, fuselage ~14.5 m.
//
// Static parts are built in body space and merged per material (few draw
// calls). The paint shader adds panel seams (with real groove normals),
// per-panel shade variation, dirt streaks, exhaust soot and low-visibility
// markings without any UV mapping.
import * as THREE from 'three';
import { mergeGeometries } from '../../lib/addons/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ geometry helpers
const catmull = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

// Loft through superellipse sections {z, w, top, bot, n, x}. Returns an
// indexed BufferGeometry with smooth outward normals.
function loft(sections, { radial = 28, sub = 4, capStart = true, capEnd = true, zMin = -Infinity, zMax = Infinity } = {}) {
  const keys = ['z', 'w', 'top', 'bot', 'n', 'x'];
  const S = sections.map((s) => ({ x: 0, n: 2.5, ...s }));
  const rings = [];
  for (let i = 0; i < S.length - 1; i++) {
    const steps = i === S.length - 2 ? sub + 1 : sub;
    for (let k = 0; k < steps; k++) {
      const t = k / sub;
      const g = (j) => S[Math.max(0, Math.min(S.length - 1, j))];
      const r = {};
      for (const key of keys) r[key] = catmull(g(i - 1)[key], g(i)[key], g(i + 1)[key], g(i + 2)[key], t);
      rings.push(r);
    }
  }
  if (zMin > -Infinity || zMax < Infinity) {
    const keep = rings.filter((r) => r.z >= zMin - 1e-6 && r.z <= zMax + 1e-6);
    rings.length = 0; rings.push(...keep);
  }
  const pos = [], idx = [];
  for (const r of rings) {
    const yc = (r.top + r.bot) / 2, hh = Math.max(1e-4, (r.top - r.bot) / 2), w = Math.max(1e-4, r.w), e = 2 / Math.max(r.n, 0.5);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      pos.push(r.x + w * Math.sign(c) * Math.pow(Math.abs(c), e), yc + hh * Math.sign(s) * Math.pow(Math.abs(s), e), r.z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = (i + 1) * radial + j, d = (i + 1) * radial + ((j + 1) % radial);
    idx.push(a, c, b, b, c, d);
  }
  const cap = (ri, flip) => {
    const r = rings[ri]; const ci = pos.length / 3; pos.push(r.x, (r.top + r.bot) / 2, r.z);
    for (let j = 0; j < radial; j++) { const a = ri * radial + j, b = ri * radial + ((j + 1) % radial); if (flip) idx.push(ci, b, a); else idx.push(ci, a, b); }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(rings.length - 1, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // make sure normals point outwards
  const mid = Math.floor(rings.length / 2) * radial, n = geo.attributes.normal, p = geo.attributes.position, r = rings[Math.floor(rings.length / 2)];
  const out = (p.getX(mid) - r.x) * n.getX(mid) + (p.getY(mid) - (r.top + r.bot) / 2) * n.getY(mid);
  if (out < 0) { const ix = geo.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } geo.computeVertexNormals(); }
  return geo;
}

// Faceted surface from a list of stations, each a polyline of [x,y] points (z given)
function facetStrip(stations) {
  const pos = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const A = stations[i], B = stations[i + 1];
    for (let k = 0; k < A.pts.length - 1; k++) {
      const a0 = [A.pts[k][0], A.pts[k][1], A.z], a1 = [A.pts[k + 1][0], A.pts[k + 1][1], A.z];
      const b0 = [B.pts[k][0], B.pts[k][1], B.z], b1 = [B.pts[k + 1][0], B.pts[k + 1][1], B.z];
      pos.push(...a0, ...b0, ...a1, ...a1, ...b0, ...b1);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

// NACA 00xx style blade section, lofted along +X with twist, taper and swept tip
function bladeGeometry({ r0 = 0.6, r1 = 7.32, chord = 0.533, thick = 0.09, twistRoot = 0.16, twistTip = 0.02, sweepStart = 6.85, sweep = 0.22 }) {
  const af = []; const N = 9;
  for (let i = 0; i <= N; i++) { const x = 1 - Math.pow(i / N, 1.8); af.push(x); }
  const sec = []; // closed loop of [chordwise, thickness] from TE over upper to LE and back lower
  const yt = (x) => 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  for (const x of af) sec.push([x, yt(x)]);
  for (let i = af.length - 2; i >= 1; i--) sec.push([af[i], -yt(af[i])]);
  const spans = [];
  for (let i = 0; i <= 26; i++) spans.push(r0 + (r1 - r0) * (i / 26));
  spans.splice(spans.length - 1, 0, (sweepStart + r1) / 2);
  spans.sort((a, b) => a - b);
  const pos = [], idx = [];
  const M = sec.length;
  for (const r of spans) {
    const f = (r - r0) / (r1 - r0);
    const tw = twistRoot + (twistTip - twistRoot) * f;
    const tipT = Math.max(0, (r - sweepStart) / (r1 - sweepStart));
    const c = chord * (r < 1.2 ? 0.55 + 0.45 * Math.min(1, (r - r0) / 0.6) : 1) * (1 - tipT * 0.45);
    const zoff = sweep * tipT * tipT; // swept tip: section moves aft (+z)
    for (const [x, y] of sec) {
      const zq = -c * 0.25 + x * c; // leading edge (x=0) faces -z, quarter chord at 0
      const yy = y * c * (1 - tipT * 0.3);
      // twist about the quarter chord (positive = leading edge up)
      pos.push(r, yy * Math.cos(tw) - zq * Math.sin(tw), yy * Math.sin(tw) + zq * Math.cos(tw) + zoff);
    }
  }
  for (let i = 0; i < spans.length - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + ((j + 1) % M), c = (i + 1) * M + j, d = (i + 1) * M + ((j + 1) % M);
    idx.push(a, b, c, b, d, c);
  }
  // tip & root caps
  const capAt = (i, flip) => { const base = i * M; for (let j = 1; j < M - 1; j++) flip ? idx.push(base, base + j + 1, base + j) : idx.push(base, base + j, base + j + 1); };
  capAt(0, true); capAt(spans.length - 1, false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ materials
const PAINT_PARS = `
varying vec3 vBody; varying vec3 vBodyN;
uniform sampler2D decalTex;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 perturbB(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = dFdx(surf_pos); vec3 vSigmaY = dFdy(surf_pos);
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

const PAINT_MAP = `
  vec3 bp = vBody; vec3 bn = normalize(vBodyN); vec3 an = abs(bn);
  vec2 pc; vec2 per;
  if (an.x > an.y && an.x > an.z) { pc = bp.zy; per = vec2(0.74, 0.52); }
  else if (an.y > an.z) { pc = bp.zx; per = vec2(0.74, 0.58); }
  else { pc = bp.xy; per = vec2(0.58, 0.5); }
  vec2 pq = pc / per + vec2(0.31, 0.17);
  vec2 cell = floor(pq);
  vec2 dl = (0.5 - abs(fract(pq) - 0.5)) * per;
  float hx = hash13(vec3(cell, 3.1)), hy = hash13(vec3(cell, 5.3));
  float dEdge = min(dl.x + step(0.72, hy) * 9.0, dl.y + step(0.55, hx) * 9.0);
  float pfw = max(fwidth(pc.x), fwidth(pc.y));
  float pLine = 1.0 - smoothstep(0.0035, 0.0035 + pfw * 1.5, dEdge);
  // rivet rows next to the seams
  float rv = (1.0 - smoothstep(0.004, 0.006 + pfw, abs(dEdge - 0.018))) * (1.0 - smoothstep(0.35, 0.45, abs(fract((pc.x + pc.y) / 0.045) - 0.5))) * step(pfw, 0.01);
  float ph = hash13(vec3(cell, 7.7));
  vec3 pcol = diffuseColor.rgb * (0.9 + ph * 0.18) * vec3(1.0, 1.0 + (hy - 0.5) * 0.04, 1.0);
  float gN = vnoise(bp * vec3(2.2, 0.7, 2.2)) * 0.6 + vnoise(bp * 8.0) * 0.4;
  float streak = vnoise(vec3(bp.x * 11.0, bp.y * 0.9, bp.z * 11.0));
  float lower = smoothstep(0.3, -1.0, bp.y);
  float grime = clamp(gN * 0.55 + streak * 0.4 + lower * 0.35 - 0.42, 0.0, 1.0);
  float soot = smoothstep(1.9, 3.0, bp.z) * (1.0 - smoothstep(3.5, 7.5, bp.z)) * smoothstep(0.35, 0.85, bp.y) * (0.55 + 0.45 * streak) * step(abs(bp.x), 0.7);
  float edgeWear = smoothstep(0.92, 0.99, vnoise(bp * 23.0)) * (1.0 - lower);
  pcol *= (1.0 - grime * 0.3) * (1.0 - soot * 0.62);
  pcol = mix(pcol, vec3(0.16, 0.16, 0.15), edgeWear * 0.35);
  pcol *= 1.0 - pLine * 0.5 - rv * 0.12;
  // low-visibility markings
  if (an.x > 0.55) {
    float sd = sign(bp.x);
    vec2 du = vec2((sd > 0.0 ? (6.5 - bp.z) : (bp.z - 4.5)) / 2.0, (bp.y - 0.38) / 0.25);
    if (du.x > 0.0 && du.x < 1.0 && du.y > 0.0 && du.y < 1.0) pcol = mix(pcol, vec3(0.015), texture2D(decalTex, vec2(du.x * 0.5, du.y)).a * 0.9);
    vec2 dv = vec2((sd > 0.0 ? (10.15 - bp.z) : (bp.z - 9.15)) / 1.0, (bp.y - 1.28) / 0.2);
    if (dv.x > 0.0 && dv.x < 1.0 && dv.y > 0.0 && dv.y < 1.0 && bp.y > 1.0) pcol = mix(pcol, vec3(0.015), texture2D(decalTex, vec2(0.5 + dv.x * 0.5, dv.y)).a * 0.9);
  }
  diffuseColor.rgb = pcol;
  float pRough = clamp(roughness + (ph - 0.5) * 0.14 + grime * 0.18 - soot * 0.08, 0.25, 1.0);
`;

function paintMaterial(color, decalTex, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.18, ...opts });
  m.onBeforeCompile = (s) => {
    s.uniforms.decalTex = { value: decalTex };
    s.vertexShader = 'varying vec3 vBody; varying vec3 vBodyN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBody = position; vBodyN = normal;');
    s.fragmentShader = PAINT_PARS + s.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + PAINT_MAP)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = pRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { float bh = (pLine * 0.0016 + rv * -0.0006); normal = perturbB(-vViewPosition, normal, vec2(dFdx(bh), dFdy(bh)), faceDirection); }');
  };
  m.customProgramCacheKey = () => 'apachePaint';
  return m;
}

function decalTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.font = 'bold 92px "Arial Narrow", Arial, sans-serif'; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.fillText('U.S. ARMY', 256, 68);
  x.font = 'bold 84px "Arial Narrow", Arial, sans-serif';
  x.fillText('05-07004', 768, 68);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  return t;
}

function blurDiscTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d');
  const img = x.createImageData(512, 512);
  for (let j = 0; j < 512; j++) for (let i = 0; i < 512; i++) {
    const dx = (i - 256) / 256, dy = (j - 256) / 256, r = Math.hypot(dx, dy);
    let a = 0;
    if (r < 1 && r > 0.075) {
      a = 0.55 * (1 - Math.pow(r, 3)) + 0.25;
      a *= 0.85 + 0.15 * Math.sin(r * 90);
      a *= Math.min(1, (1 - r) * 40) * Math.min(1, (r - 0.075) * 30);
      if (r > 0.93) a *= 0.6;
    }
    const k = (j * 512 + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 20; img.data[k + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

// ------------------------------------------------------------------ model
export function makeApacheModel() {
  const g = new THREE.Group();
  const decal = decalTexture();
  const MAT = {
    paint: paintMaterial(0x3b4031, decal),
    dark: new THREE.MeshStandardMaterial({ color: 0x1e201c, roughness: 0.55, metalness: 0.35 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x6b6e6a, roughness: 0.35, metalness: 0.85 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0b0c0b, roughness: 0.75, metalness: 0.1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x121c20, roughness: 0.03, metalness: 0.0, transparent: true, opacity: 0.62, envMapIntensity: 2.6, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }),
    sensor: new THREE.MeshPhysicalMaterial({ color: 0x18242a, roughness: 0.05, metalness: 0.4, clearcoat: 1, envMapIntensity: 2 }),
    blade: new THREE.MeshStandardMaterial({ color: 0x23251f, roughness: 0.5, metalness: 0.2, transparent: true, opacity: 1 }),
  };
  // part lists: [geometry, visibleInCockpit]
  const L = { paint: [], paintIn: [], dark: [], darkIn: [], metal: [], black: [], blackIn: [], rubber: [], glass: [], glassIn: [], sensor: [], sensorIn: [] };
  const m4 = new THREE.Matrix4(), e = new THREE.Euler(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1);
  const put = (list, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    e.set(rx, ry, rz); q.setFromEuler(e); m4.compose(new THREE.Vector3(x, y, z), q, s1.set(sx, sy, sz));
    const gg = geo.index ? geo.toNonIndexed() : geo.clone(); gg.applyMatrix4(m4);
    for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
    if (!gg.attributes.normal) gg.computeVertexNormals();
    L[list].push(gg); return gg;
  };
  const bar = (list, a, b, r, seg = 8) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    const geo = new THREE.CylinderGeometry(r, r, len, seg); geo.translate(0, len / 2, 0);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); geo.translate(A.x, A.y, A.z);
    put(list, geo);
  };
  const box = (list, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => put(list, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const cyl = (list, r0, r1, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) => put(list, new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, ry, rz);
  const sph = (list, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 16) => put(list, new THREE.SphereGeometry(r, seg, Math.max(8, seg / 2)), x, y, z, 0, 0, 0, sx, sy, sz);

  // ---------------------------------------------------------------- fuselage
  const FUSE = [
    { z: -4.32, w: 0.16, top: -0.02, bot: -0.5, n: 2.2 },
    { z: -4.12, w: 0.36, top: 0.2, bot: -0.8, n: 2.6 },
    { z: -3.6, w: 0.48, top: 0.36, bot: -0.95, n: 3.0 },
    { z: -2.9, w: 0.52, top: 0.42, bot: -1.0, n: 3.3 },
    { z: -2.4, w: 0.54, top: 0.5, bot: -1.02, n: 3.4 },
    { z: -1.9, w: 0.56, top: 0.64, bot: -1.02, n: 3.5 },
    { z: -0.9, w: 0.58, top: 0.78, bot: -1.0, n: 3.6 },
    { z: 0.0, w: 0.6, top: 0.92, bot: -0.96, n: 3.6 },
    { z: 1.2, w: 0.58, top: 0.94, bot: -0.84, n: 3.4 },
    { z: 2.2, w: 0.48, top: 0.88, bot: -0.5, n: 3.0 },
    { z: 3.2, w: 0.37, top: 0.82, bot: -0.02, n: 2.8 },
    { z: 5.0, w: 0.3, top: 0.74, bot: 0.16, n: 2.7 },
    { z: 7.0, w: 0.25, top: 0.7, bot: 0.27, n: 2.6 },
    { z: 8.7, w: 0.21, top: 0.72, bot: 0.33, n: 2.5 },
    { z: 9.9, w: 0.12, top: 0.8, bot: 0.45, n: 2.2 },
  ];
  // nose + gunner station stay visible from the pilot seat (sub 5 => ring at z=-2.4)
  put('paintIn', loft(FUSE, { radial: 36, sub: 5, zMax: -2.4, capEnd: false }));
  put('paint', loft(FUSE, { radial: 36, sub: 5, zMin: -2.4, capStart: false }));
  // avionics sponsons (cheek fairings)
  for (const sd of [-1, 1]) {
    put('paint', loft([
      { z: -2.75, w: 0.05, top: -0.05, bot: -0.55, n: 3, x: sd * 0.5 },
      { z: -2.35, w: 0.22, top: 0.12, bot: -0.8, n: 4, x: sd * 0.66 },
      { z: -1.2, w: 0.3, top: 0.18, bot: -0.86, n: 4.5, x: sd * 0.74 },
      { z: 0.2, w: 0.3, top: 0.16, bot: -0.84, n: 4.5, x: sd * 0.74 },
      { z: 1.1, w: 0.2, top: 0.08, bot: -0.62, n: 4, x: sd * 0.64 },
      { z: 1.55, w: 0.05, top: 0.0, bot: -0.4, n: 3, x: sd * 0.52 },
    ], { radial: 24, sub: 4 }));
  }
  // transmission / mast fairing ("doghouse") behind the canopy
  put('paint', loft([
    { z: -0.7, w: 0.42, top: 1.3, bot: 0.55, n: 3 },
    { z: -0.2, w: 0.46, top: 1.42, bot: 0.6, n: 3.4 },
    { z: 0.6, w: 0.48, top: 1.42, bot: 0.6, n: 3.6 },
    { z: 1.6, w: 0.42, top: 1.28, bot: 0.6, n: 3.4 },
    { z: 2.6, w: 0.3, top: 0.98, bot: 0.6, n: 3 },
    { z: 3.3, w: 0.16, top: 0.84, bot: 0.62, n: 2.6 },
  ], { radial: 28, sub: 4 }));
  // engine nacelles + intakes + "Black Hole" exhaust suppressors (visible from the cockpit)
  for (const sd of [-1, 1]) {
    const x0 = sd * 0.93;
    put('paintIn', loft([
      { z: -0.5, w: 0.3, top: 1.18, bot: 0.58, n: 2, x: x0 },
      { z: -0.3, w: 0.38, top: 1.27, bot: 0.5, n: 2.1, x: x0 },
      { z: 0.6, w: 0.42, top: 1.32, bot: 0.46, n: 2.3, x: x0 },
      { z: 1.6, w: 0.4, top: 1.3, bot: 0.5, n: 2.3, x: x0 },
      { z: 2.1, w: 0.33, top: 1.2, bot: 0.6, n: 2.6, x: x0 + sd * 0.05 },
    ], { radial: 28, sub: 4 }));
    // engine pylon to the fuselage
    box('paintIn', 0.5, 0.3, 2.0, sd * 0.62, 0.7, 0.7);
    // intake: dark ring + inlet guide
    put('blackIn', new THREE.TorusGeometry(0.255, 0.05, 8, 24), x0, 0.88, -0.5);
    put('blackIn', new THREE.CircleGeometry(0.24, 24), x0, 0.88, -0.48, 0, Math.PI, 0);
    cyl('darkIn', 0.07, 0.04, 0.14, x0, 0.88, -0.52, Math.PI / 2, 0, 0, 12);
    // exhaust: rectangular duct turning outboard, dark opening
    put('paintIn', loft([
      { z: 2.0, w: 0.28, top: 1.15, bot: 0.65, n: 3, x: x0 + sd * 0.05 },
      { z: 2.45, w: 0.26, top: 1.17, bot: 0.73, n: 3.5, x: x0 + sd * 0.16 },
      { z: 2.85, w: 0.22, top: 1.2, bot: 0.8, n: 4, x: x0 + sd * 0.32 },
    ], { radial: 20, sub: 3, capEnd: false }));
    put('blackIn', new THREE.CircleGeometry(1, 20), x0 + sd * 0.32, 1.0, 2.84, 0, 0, 0, 0.2, 0.18, 1);
    // engine access panel hinges / cowl latches
    for (const z of [0.0, 0.6, 1.2]) box('darkIn', 0.02, 0.05, 0.12, x0 + sd * 0.41, 0.98, z);
  }
  // stub wings (visible from the cockpit)
  for (const sd of [-1, 1]) {
    const wg = loft([
      { z: 0, w: 0.6, top: 0.085, bot: -0.085, n: 2, x: 0 },
      { z: 1, w: 0.5, top: 0.06, bot: -0.06, n: 2, x: 0 },
    ], { radial: 20, sub: 1 });
    // loft is along z: map z->span(x), x->chord(z)
    wg.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
    const sp = 2.1;
    put('paintIn', wg, sd > 0 ? 0.6 : -0.6, 0.02, -0.25, 0, 0, sd * 0.03, sd * sp, 1, 1);
    // wing tip fairing / countermeasure pod
    put('paintIn', loft([{ z: -0.55, w: 0.02, top: 0.03, bot: -0.03 }, { z: -0.3, w: 0.09, top: 0.1, bot: -0.12 }, { z: 0.45, w: 0.09, top: 0.1, bot: -0.12 }, { z: 0.6, w: 0.03, top: 0.03, bot: -0.04 }], { radial: 14, sub: 2 }), sd * 2.72, 0.02 + 0.03 * 2.1, -0.25);
    // pylons
    for (const px of [1.75, 2.55]) {
      put('paintIn', loft([{ z: -0.55, w: 0.07, top: -0.06, bot: -0.12 }, { z: -0.3, w: 0.07, top: -0.06, bot: -0.42 }, { z: 0.35, w: 0.07, top: -0.06, bot: -0.42 }, { z: 0.6, w: 0.05, top: -0.06, bot: -0.2 }], { radial: 12, sub: 2 }), sd * px, 0, -0.3);
    }
  }
  // ---------------------------------------------------------------- canopy (flat plates)
  const canopyStations = (list) => list.map(([z, ws, ys, wh, yh, wt, yt]) => ({ z, pts: [[-ws, ys], [-wh, yh], [-wt, yt], [wt, yt], [wh, yh], [ws, ys]] }));
  const gunnerC = canopyStations([
    [-4.12, 0.36, 0.2, 0.3, 0.28, 0.12, 0.33],
    [-3.55, 0.48, 0.36, 0.44, 0.6, 0.2, 0.74],
    [-2.42, 0.54, 0.48, 0.5, 0.64, 0.23, 0.8],
  ]);
  const pilotC = canopyStations([
    [-2.44, 0.55, 0.58, 0.51, 0.72, 0.24, 0.82],
    [-1.85, 0.56, 0.64, 0.52, 1.12, 0.27, 1.42],
    [-0.85, 0.58, 0.78, 0.53, 1.14, 0.27, 1.45],
    [-0.62, 0.52, 0.86, 0.47, 1.1, 0.24, 1.36],
  ]);
  put('glassIn', facetStrip(gunnerC)); put('glass', facetStrip(pilotC));
  // windscreen front faces (close the stations)
  const frontFace = (st) => { const shape = new THREE.Shape(st.pts.map(([x, y]) => new THREE.Vector2(x, y))); const gg = new THREE.ShapeGeometry(shape); gg.translate(0, 0, st.z); return gg; };
  put('glass', frontFace(pilotC[0]));
  // frames along stations and longitudinal edges
  for (const C of [gunnerC, pilotC]) {
    const fl = C === gunnerC ? 'paintIn' : 'paint';
    for (const st of C) for (let k = 0; k < st.pts.length - 1; k++) bar(fl, [st.pts[k][0], st.pts[k][1], st.z], [st.pts[k + 1][0], st.pts[k + 1][1], st.z], 0.024, 6);
    for (let k = 0; k < C[0].pts.length; k++) for (let i = 0; i < C.length - 1; i++) bar(fl, [C[i].pts[k][0], C[i].pts[k][1], C[i].z], [C[i + 1].pts[k][0], C[i + 1].pts[k][1], C[i + 1].z], k === 0 || k === 5 ? 0.035 : 0.016, 6);
  }
  // blast shield between crew stations
  // gunner station interior (seen through the front canopy): glare shield, optical relay tube, seat back
  box('blackIn', 0.8, 0.12, 0.45, 0, 0.36, -3.8); box('darkIn', 0.3, 0.24, 0.32, 0, 0.5, -3.42, -0.3); box('blackIn', 0.44, 0.3, 0.1, 0, 0.55, -2.62);
  // wire strike protection cutters
  for (const [y, z, h, rx] of [[1.46, -1.6, 0.28, -0.4], [0.76, -3.3, 0.2, -0.5], [-0.98, -3.85, 0.25, 0.5]]) {
    box(z < -2.5 ? 'darkIn' : 'metal', 0.03, h, 0.12, 0, y + (rx < 0 ? h / 2 : -h / 2), z, rx, 0, 0);
  }
  // ---------------------------------------------------------------- nose sensors
  const tads = new THREE.Group(); tads.position.set(0, -0.42, -4.42); g.add(tads);
  const tadsDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.5, 24), MAT.dark); tadsDrum.rotation.z = Math.PI / 2; tads.add(tadsDrum);
  for (const sd of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.5), MAT.paint); ear.position.set(sd * 0.34, 0, 0.02); tads.add(ear);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.2), MAT.sensor); win.position.set(sd * 0.34, 0.03, -0.231); win.rotation.y = Math.PI; tads.add(win);
  }
  const tWin = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.24), MAT.sensor); tWin.position.set(0, 0, -0.312); tWin.rotation.y = Math.PI; tads.add(tWin);
  tads.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  // PNVS turret on top of the nose
  sph('darkIn', 0.17, 0, 0.12, -4.25, 1, 0.9, 1);
  put('sensorIn', new THREE.PlaneGeometry(0.1, 0.1), 0, 0.12, -4.42, 0, Math.PI, 0);
  // radar warning sensors
  for (const sd of [-1, 1]) sph('darkIn', 0.07, sd * 0.32, 0.05, -3.95, 1, 1, 1.4);
  // ---------------------------------------------------------------- top systems
  cyl('metal', 0.14, 0.17, 0.62, 0, 1.68, 0); // mast
  // Longbow fire control radar dome (non-rotating, on top of the mast)
  cyl('metal', 0.07, 0.08, 0.5, 0, 2.3, 0);
  put('paint', new THREE.LatheGeometry([[0.001, 0], [0.38, 0.02], [0.52, 0.1], [0.55, 0.2], [0.5, 0.32], [0.32, 0.42], [0.001, 0.45]].map(([x, y]) => new THREE.Vector2(x, y)), 28), 0, 2.48, 0);
  // IR jammer "disco ball"
  cyl('dark', 0.16, 0.16, 0.3, 0, 1.55, 1.55, 0, 0, 0, 16);
  cyl('sensor', 0.15, 0.15, 0.22, 0, 1.56, 1.55, 0, 0, 0, 12);
  // blade antennas & air data sensors
  box('dark', 0.02, 0.22, 0.3, 0, 0.88, 4.2, 0.25); box('dark', 0.02, 0.18, 0.25, 0, -0.1, 3.4, -0.3); box('dark', 0.02, 0.2, 0.26, 0, -1.08, -0.4, -0.3);
  bar('metal', [-0.3, 1.38, -0.4], [-0.3, 1.75, -0.55], 0.012); bar('metal', [0.3, 1.38, -0.4], [0.3, 1.75, -0.55], 0.012);
  // ---------------------------------------------------------------- empennage
  // vertical fin (swept), cambered plate
  {
    const finStations = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, y = 0.55 + t * 2.15;
      const le = 8.55 + t * 0.95, te = 9.95 + t * 0.55, th = 0.11 - t * 0.04;
      finStations.push({ y, le, te, th });
    }
    const pos = [], idx = []; const M = 12;
    for (const s of finStations) for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const zc = (s.le + s.te) / 2, hz = (s.te - s.le) / 2;
      pos.push(-0.03 + s.th * Math.sign(sn) * Math.pow(Math.abs(sn), 0.8) * (0.55 + 0.45 * (1 - Math.abs(c))), s.y, zc + hz * c);
    }
    for (let i = 0; i < finStations.length - 1; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M, c = (i + 1) * M + j, d = (i + 1) * M + (j + 1) % M; idx.push(a, b, c, b, d, c); }
    const top = finStations.length - 1; for (let j = 1; j < M - 1; j++) idx.push(top * M, top * M + j, top * M + j + 1);
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setIndex(idx); fg.computeVertexNormals();
    put('paint', fg);
  }
  // tail rotor gearbox fairing on top-left of the fin
  sph('paint', 0.2, -0.12, 2.3, 10.05, 0.9, 0.9, 1.4);
  cyl('dark', 0.08, 0.08, 0.3, -0.28, 2.3, 10.05, 0, 0, Math.PI / 2, 12);
  // horizontal stabilator
  {
    const st = loft([{ z: -1.75, w: 0.3, top: 0.03, bot: -0.03, n: 2 }, { z: 0, w: 0.42, top: 0.05, bot: -0.05, n: 2 }, { z: 1.75, w: 0.3, top: 0.03, bot: -0.03, n: 2 }], { radial: 16, sub: 3 });
    st.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1));
    put('paint', st, 0, 0.5, 9.75);
    for (const sd of [-1, 1]) box('paint', 0.04, 0.22, 0.6, sd * 1.75, 0.55, 9.78);
  }
  // ---------------------------------------------------------------- landing gear
  for (const sd of [-1, 1]) {
    const wx = sd * 1.0, wy = -1.57, wz = -1.6;
    bar('metal', [sd * 0.72, -0.55, -2.25], [wx, wy + 0.08, wz], 0.06, 10); // trailing arm
    bar('metal', [sd * 0.74, -0.35, -1.35], [wx * 0.96, wy + 0.25, wz + 0.05], 0.075, 10); // oleo
    bar('metal', [sd * 0.74, -0.35, -1.35], [sd * 0.8, -0.9, -1.48], 0.095, 10);
    const tire = new THREE.LatheGeometry([[0.2, -0.1], [0.27, -0.11], [0.32, -0.08], [0.335, 0], [0.32, 0.08], [0.27, 0.11], [0.2, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
    put('rubber', tire, wx + sd * 0.06, wy, wz, 0, 0, Math.PI / 2);
    cyl('metal', 0.2, 0.2, 0.2, wx + sd * 0.06, wy, wz, 0, 0, Math.PI / 2, 18);
    cyl('dark', 0.08, 0.08, 0.24, wx + sd * 0.06, wy, wz, 0, 0, Math.PI / 2, 10);
    bar('metal', [wx, wy, wz], [wx - sd * 0.12, wy + 0.06, wz], 0.04, 8);
  }
  // tail wheel
  bar('metal', [0, 0.32, 9.05], [0, -1.35, 9.3], 0.06, 10);
  bar('metal', [0, 0.2, 8.7], [0, -1.15, 9.25], 0.04, 8);
  box('metal', 0.26, 0.1, 0.12, 0, -1.37, 9.3);
  for (const sd of [-1, 1]) bar('metal', [sd * 0.11, -1.37, 9.3], [sd * 0.11, -1.5, 9.33], 0.02, 6);
  const tw = new THREE.LatheGeometry([[0.08, -0.05], [0.13, -0.06], [0.155, 0], [0.13, 0.06], [0.08, 0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 18);
  put('rubber', tw, 0, -1.5, 9.33, 0, 0, Math.PI / 2);
  // steps / handholds
  for (const sd of [-1, 1]) for (const [y, z] of [[-0.3, -3.0], [0.1, -2.75]]) box('metal', 0.03, 0.03, 0.22, sd * 0.56, y, z);

  // ---------------------------------------------------------------- gun (M230 30 mm)
  const gun = new THREE.Group(); gun.position.set(0, -1.08, -2.62); g.add(gun);
  const gunParts = [
    [new THREE.CylinderGeometry(0.2, 0.22, 0.22, 16), MAT.dark, 0, 0.08, 0, 0, 0, 0],
    [new THREE.BoxGeometry(0.3, 0.24, 0.62), MAT.dark, 0, -0.08, -0.12, 0, 0, 0],
    [new THREE.CylinderGeometry(0.045, 0.05, 1.45, 12), MAT.metal, 0, -0.1, -1.1, Math.PI / 2, 0, 0],
    [new THREE.CylinderGeometry(0.07, 0.07, 0.42, 12), MAT.dark, 0, -0.1, -0.58, Math.PI / 2, 0, 0],
    [new THREE.CylinderGeometry(0.06, 0.06, 0.22, 10), MAT.dark, 0, -0.1, -1.75, Math.PI / 2, 0, 0],
    [new THREE.BoxGeometry(0.1, 0.09, 0.5), MAT.dark, 0.17, -0.02, 0.05, 0, 0, 0],
  ];
  for (const [geo, mat, x, y, z, rx, ry, rz] of gunParts) { const mm = new THREE.Mesh(geo, mat); mm.position.set(x, y, z); mm.rotation.set(rx, ry, rz); mm.castShadow = true; gun.add(mm); }
  bar('dark', [0.25, -0.9, -2.5], [0.35, -0.6, -1.4], 0.06, 8); // ammo chute

  // ---------------------------------------------------------------- main rotor
  const rotor = new THREE.Group(); rotor.position.set(0, 2.0, 0); g.add(rotor);
  const hub = new THREE.Group(); hub.position.copy(rotor.position); g.add(hub);
  const bladeGeo = bladeGeometry({});
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(bladeGeo, MAT.blade); b.rotation.set(0, i * Math.PI / 2, 0.02); b.castShadow = true; rotor.add(b);
  }
  // hub: plates, pitch housings, pitch links, swashplate
  const hubMeshes = [];
  const hubAdd = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const mm = new THREE.Mesh(geo, mat); mm.position.set(x, y, z); mm.rotation.set(rx, ry, rz); mm.castShadow = true; hub.add(mm); hubMeshes.push(mm); return mm; };
  hubAdd(new THREE.CylinderGeometry(0.26, 0.3, 0.2, 16), MAT.dark, 0, 0, 0);
  hubAdd(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 20), MAT.metal, 0, -0.28, 0);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
    hubAdd(new THREE.BoxGeometry(0.62, 0.06, 0.2), MAT.metal, ca * 0.42, 0.04, -sa * 0.42, 0, a, 0);
    hubAdd(new THREE.BoxGeometry(0.62, 0.06, 0.2), MAT.metal, ca * 0.42, -0.06, -sa * 0.42, 0, a, 0);
    const ph = hubAdd(new THREE.CylinderGeometry(0.07, 0.085, 0.5, 12), MAT.dark, ca * 0.72, 0, -sa * 0.72, 0, a, Math.PI / 2);
    void ph;
    // pitch link
    const lx = ca * 0.5 - sa * 0.14, lz = -sa * 0.5 - ca * 0.14;
    const link = hubAdd(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 6), MAT.metal, lx, -0.14, lz); void link;
    // lead-lag damper
    hubAdd(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8), MAT.dark, ca * 0.6 + sa * 0.15, 0.08, -sa * 0.6 + ca * 0.15, 0, a, Math.PI / 2);
  }
  // rotor blur disc
  const disc = new THREE.Mesh(new THREE.CircleGeometry(7.32, 64), new THREE.MeshBasicMaterial({ map: blurDiscTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = -Math.PI / 2; disc.position.set(0, 2.02, 0); disc.renderOrder = 2; g.add(disc);

  // ---------------------------------------------------------------- tail rotor (scissor, left side of the fin)
  const tail = new THREE.Group(); tail.position.set(-0.36, 2.3, 10.05); g.add(tail);
  const trb = bladeGeometry({ r0: 0.12, r1: 1.395, chord: 0.25, thick: 0.1, twistRoot: 0.1, twistTip: 0.05, sweepStart: 1.39, sweep: 0 });
  trb.rotateZ(Math.PI / 2); // span along +Y, chord along Z, thickness along X
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(trb, MAT.blade); b.rotation.x = (i < 2 ? 0 : 0.96) + (i % 2) * Math.PI; b.position.x = i < 2 ? -0.04 : -0.1; b.castShadow = true; tail.add(b);
  }
  const thub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 12), MAT.dark); thub.rotation.z = Math.PI / 2; thub.position.x = -0.07; tail.add(thub);
  const tailDisc = new THREE.Mesh(new THREE.CircleGeometry(1.4, 36), new THREE.MeshBasicMaterial({ map: disc.material.map, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  tailDisc.rotation.y = Math.PI / 2; tailDisc.position.set(-0.43, 2.3, 10.05); g.add(tailDisc);

  // ---------------------------------------------------------------- lights
  const antiCol = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 0.3, 0.2) }));
  antiCol.position.set(0, 1.47, 1.95); g.add(antiCol);
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 0.1) })); navL.position.set(-2.72, 0.06, -0.62); g.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 3, 0.4) })); navR.position.set(2.72, 0.06, -0.62); g.add(navR);
  const navT = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 3) })); navT.position.set(0, 0.8, 9.95); g.add(navT);
  const landLight = new THREE.SpotLight(0xfff2d0, 0, 260, 0.45, 0.5, 1.3);
  landLight.position.set(0, -0.95, -2.9); landLight.target.position.set(0, -10, -14);
  g.add(landLight, landLight.target);
  cyl('sensor', 0.09, 0.09, 0.03, 0, -1.0, -2.95);

  // ---------------------------------------------------------------- merge static parts
  const exterior = [], inner = [];
  const merged = (list, mat, ext) => {
    if (!L[list].length) return null;
    const geo = mergeGeometries(L[list], false);
    const mm = new THREE.Mesh(geo, mat); mm.castShadow = list !== 'glass'; mm.receiveShadow = true;
    g.add(mm); (ext ? exterior : inner).push(mm); return mm;
  };
  merged('paint', MAT.paint, true); merged('paintIn', MAT.paint, false);
  merged('dark', MAT.dark, true); merged('darkIn', MAT.dark, false);
  merged('metal', MAT.metal, true); merged('black', MAT.black, true); merged('blackIn', MAT.black, false);
  merged('rubber', MAT.rubber, true); merged('sensor', MAT.sensor, true);
  merged('sensorIn', MAT.sensor, false);
  const glass = merged('glass', MAT.glass, true); glass.renderOrder = 3;
  const glassIn = merged('glassIn', MAT.glass, false); glassIn.renderOrder = 3;
  exterior.push(gun, navT);

  // ---------------------------------------------------------------- stores
  const storeMeshes = [];
  const tubeFace = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = '#3c4232'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#0c0c0b';
    const pts = [[0, 0]]; for (let i = 0; i < 6; i++) pts.push([Math.cos(i * Math.PI / 3) * 0.36, Math.sin(i * Math.PI / 3) * 0.36]);
    for (let i = 0; i < 12; i++) pts.push([Math.cos(i * Math.PI / 6 + 0.26) * 0.72, Math.sin(i * Math.PI / 6 + 0.26) * 0.72]);
    for (const [px, py] of pts) { x.beginPath(); x.arc(128 + px * 118, 128 + py * 118, 21, 0, Math.PI * 2); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const faceMat = new THREE.MeshStandardMaterial({ map: tubeFace, roughness: 0.8 });
  const storeTemplates = {
    m261: () => {
      const s = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 1.62, 24, 1, true), MAT.paint); body.rotation.x = Math.PI / 2; s.add(body);
      for (const z of [-0.81, 0.81]) { const f = new THREE.Mesh(new THREE.CircleGeometry(0.29, 24), faceMat); f.position.z = z; f.rotation.y = z < 0 ? Math.PI : 0; s.add(f); const ring = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.018, 6, 24), MAT.dark); ring.position.z = z; s.add(ring); }
      for (const z of [-0.45, 0.45]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.012, 6, 24), MAT.dark); band.position.z = z; s.add(band); }
      return s;
    },
    m299: () => {
      const s = new THREE.Group();
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.38, 1.5), MAT.paint); rail.position.y = 0.04; s.add(rail);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 1.3), MAT.paint); arm.position.y = -0.02; s.add(arm);
      const mg = new THREE.CylinderGeometry(0.089, 0.089, 1.45, 14); mg.rotateX(Math.PI / 2);
      const ng = new THREE.SphereGeometry(0.089, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); ng.rotateX(-Math.PI / 2);
      const fg = new THREE.BoxGeometry(0.34, 0.012, 0.16);
      const msl = new THREE.MeshStandardMaterial({ color: 0x4a5040, roughness: 0.6, metalness: 0.2 });
      for (const [x, y] of [[-0.21, 0.12], [0.21, 0.12], [-0.21, -0.17], [0.21, -0.17]]) {
        const m = new THREE.Mesh(mg, msl); m.position.set(x, y, 0.05); s.add(m);
        const n = new THREE.Mesh(ng, MAT.sensor); n.position.set(x, y, -0.675); s.add(n);
        for (const r of [0, Math.PI / 2]) { const f = new THREE.Mesh(fg, MAT.dark); f.position.set(x, y, 0.65); f.rotation.z = r + Math.PI / 4; s.add(f); }
      }
      return s;
    },
    tank: () => { const s = new THREE.Group(); const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.9, 8, 20), MAT.paint); t.rotation.x = Math.PI / 2; s.add(t); return s; },
  };

  const model = {
    group: g, rotor, hub, tail, disc, tailDisc, gun, tads, antiCol, landLight, exterior,
    // gunner: sits in the front seat, so the nose and front canopy are hidden too
    setCockpitView(on, gunner = false) { for (const m of exterior) m.visible = !on; for (const m of inner) m.visible = !(on && gunner); tads.visible = !(on && gunner); for (const m of storeMeshes) m.visible = true; },
    setStores(stations) {
      for (const m of storeMeshes) g.remove(m);
      storeMeshes.length = 0;
      for (const s of stations) {
        if (s.store === 'empty' || s.jettisoned || !storeTemplates[s.store]) continue;
        const m = storeTemplates[s.store]();
        m.position.set(s.x, s.y - 0.3 + (s.store === 'm299' ? 0.08 : 0), s.z - 0.1);
        m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        g.add(m); storeMeshes.push(m);
      }
    },
    // per-frame animation: rotor speed blur, coning, lights
    update({ nr = 0, angle = 0, cockpit = false, thrust = 0.5 }) {
      rotor.rotation.y = angle; hub.rotation.y = angle;
      tail.rotation.x = -angle * 4.6;
      const blur = THREE.MathUtils.smoothstep(nr, 0.35, 0.9);
      MAT.blade.opacity = cockpit ? 1 : 1 - blur * 0.6;
      MAT.blade.depthWrite = MAT.blade.opacity > 0.95;
      disc.material.opacity = blur * (cockpit ? 0.5 : 0.9);
      tailDisc.material.opacity = blur * 0.8;
      const cone = 0.012 + nr * nr * 0.045 * (0.6 + thrust * 0.6) - (1 - nr) * 0.03;
      for (const b of rotor.children) b.rotation.z = cone;
    },
  };
  return model;
}
