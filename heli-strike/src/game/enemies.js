// Ground units for Operation Mountain Strike: AAA (ZU-23), MANPADS teams,
// trucks / APC on the road, radar, compound structures, friendly JTAC.
import * as THREE from 'three';
import { clamp } from '../core/math.js';

import { triplanarMaterial, makeNoiseTexture, canvasTexture, rng, speckle } from './gfx.js';

const NOISE = makeNoiseTexture(128, 23);
const R = rng(91);
const paintTex = (base, dirt) => canvasTexture(256, 256, (x, w, h) => {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 500, 7, dirt, R);
  for (let i = 0; i < 25; i++) { x.fillStyle = 'rgba(60,50,35,0.12)'; x.fillRect(R() * w, R() * h, 1 + R() * 2, 10 + R() * 50); }
});
const adobeTex = canvasTexture(256, 256, (x, w, h) => {
  x.fillStyle = '#9c8463'; x.fillRect(0, 0, w, h);
  speckle(x, w, h, 1500, 5, ['#8a7254', '#ad9572', '#7c6649', '#b8a27f'], R);
  x.strokeStyle = 'rgba(70,55,38,0.25)'; x.lineWidth = 2;
  for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(0, i * 30 + R() * 6); x.bezierCurveTo(80, i * 30 + R() * 10, 160, i * 30 - R() * 10, 256, i * 30 + R() * 6); x.stroke(); }
});
const concreteTex = canvasTexture(256, 256, (x, w, h) => { x.fillStyle = '#8b877d'; x.fillRect(0, 0, w, h); speckle(x, w, h, 1800, 3, ['#77736a', '#9d998f', '#6a665e'], R); });
const sandbagTex = canvasTexture(256, 256, (x, w, h) => {
  x.fillStyle = '#8f7f5c'; x.fillRect(0, 0, w, h);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) { const ox = (r % 2) * 32; x.fillStyle = `rgba(${150 + R() * 30},${130 + R() * 25},${95 + R() * 20},1)`; x.beginPath(); x.ellipse(ox + c * 64 + 32, r * 32 + 16, 30, 14, 0, 0, Math.PI * 2); x.fill(); }
  speckle(x, w, h, 600, 4, ['#6f6146', '#a3946f'], R);
});
const tri = (map, o = {}) => triplanarMaterial({ map, noise: NOISE, scale: 2.5, grime: 0.5, objectSpace: true, ...o });
const MAT = {
  green: tri(paintTex('#4f5639', ['#3f452d', '#5c6444', '#6b5e45', '#353a27']), { roughness: 0.75, metalness: 0.15, scale: 2.2 }),
  tan: tri(paintTex('#8a7c58', ['#766a4b', '#9b8e69', '#5f553d']), { roughness: 0.85, scale: 2.2 }),
  canvas: tri(paintTex('#5d6043', ['#4c4f36', '#6c6e50', '#3f4130']), { roughness: 0.95, scale: 1.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1e201b, roughness: 0.7, metalness: 0.35 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.95 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x10171b, roughness: 0.08, metalness: 0.6 }),
  wreck: tri(paintTex('#1d1b18', ['#0e0d0c', '#2e2a25', '#3b2a1f']), { roughness: 1, scale: 1.5, grime: 0.8 }),
  mud: tri(paintTex('#b7ad98', ['#a0957f', '#c9c0ad', '#857a64']), { roughness: 0.7, metalness: 0.1, scale: 2 }),
  adobe: tri(adobeTex, { roughness: 0.97, scale: 3, grime: 0.6 }),
  concrete: tri(concreteTex, { roughness: 0.92, scale: 3 }),
  sandbag: tri(sandbagTex, { roughness: 1, scale: 1.4 }),
  blue: tri(paintTex('#6f6a4c', ['#5b5a3e', '#857b5a', '#4a4a33']), { roughness: 0.9, scale: 0.8 }),
  skin: new THREE.MeshStandardMaterial({ color: 0x8a6a52, roughness: 0.8 }),
};

function mesh(geo, mat, x, y, z, parent) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }
const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CYL = (r0, r1, h, s = 12) => new THREE.CylinderGeometry(r0, r1, h, s);
function wheel(g, x, y, z, r = 0.5, w = 0.38) {
  const t = mesh(CYL(r, r, w, 18), MAT.tire, x, y, z, g); t.rotation.z = Math.PI / 2;
  const h = mesh(CYL(r * 0.55, r * 0.55, w + 0.02, 12), MAT.dark, x, y, z, g); h.rotation.z = Math.PI / 2;
}
function soldier(g, x, z, mat = MAT.tan, kneel = false) {
  const s = new THREE.Group(); s.position.set(x, 0, z); g.add(s);
  const hgt = kneel ? 0.75 : 1;
  mesh(new THREE.CapsuleGeometry(0.17, 0.55 * hgt, 4, 8), mat, 0, 0.75 * hgt + 0.1, 0, s);
  mesh(new THREE.SphereGeometry(0.12, 10, 8), MAT.skin, 0, 1.45 * hgt + 0.12, 0, s);
  mesh(new THREE.SphereGeometry(0.14, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, 1.5 * hgt + 0.13, 0, s);
  for (const sd of [-1, 1]) mesh(new THREE.CapsuleGeometry(0.08, 0.5 * hgt, 4, 6), mat, sd * 0.1, 0.32 * hgt, 0, s);
  mesh(BOX(0.3, 0.35, 0.18), MAT.green, 0, 1.0 * hgt, 0.2, s);
  return s;
}

const TYPES = {
  zu23: { name: 'ZU-23 FLAK', hp: 120, radius: 3, threat: true, range: 2300, build(g) {
    mesh(BOX(1.8, 0.35, 3.0), MAT.green, 0, 0.55, 0, g);
    for (const sd of [-1, 1]) { wheel(g, sd * 1.0, 0.4, 0.4, 0.38, 0.24); const leg = mesh(BOX(0.12, 0.1, 1.4), MAT.green, sd * 0.9, 0.3, -1.2, g); leg.rotation.y = sd * 0.5; }
    // sandbag ring
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; const b = mesh(BOX(1.2, 0.5, 0.5), MAT.sandbag, Math.cos(a) * 3.4, 0.25, Math.sin(a) * 3.4, g); b.rotation.y = -a + Math.PI / 2; }
    const t = new THREE.Group(); t.position.y = 0.85; g.add(t);
    mesh(CYL(0.55, 0.65, 0.35, 16), MAT.green, 0, 0.1, 0, t);
    mesh(BOX(1.1, 0.5, 0.7), MAT.green, 0, 0.5, 0.05, t);
    for (const sd of [-1, 1]) {
      mesh(BOX(0.06, 0.6, 0.9), MAT.green, sd * 0.85, 0.55, 0, t);
      const bl = mesh(CYL(0.05, 0.05, 2.6, 8), MAT.dark, sd * 0.2, 0.6, -1.45, t); bl.rotation.x = Math.PI / 2;
      const fh = mesh(CYL(0.07, 0.07, 0.35, 8), MAT.dark, sd * 0.2, 0.6, -2.7, t); fh.rotation.x = Math.PI / 2;
      mesh(BOX(0.25, 0.32, 0.4), MAT.dark, sd * 0.32, 0.45, 0.25, t);
    }
    soldier(t, 0.6, 0.7, MAT.tan, true);
    return t; } },
  manpads: { name: 'MANPADS', hp: 40, radius: 2, threat: true, range: 4200, build(g) {
    const a = soldier(g, 0, 0); soldier(g, 1.2, 0.4, MAT.tan, true);
    const tube = mesh(CYL(0.06, 0.06, 1.6, 8), MAT.green, 0.12, 1.55, 0, a); tube.rotation.x = 1.25;
    mesh(BOX(0.5, 0.3, 0.8), MAT.green, 1.6, 0.15, -0.3, g);
    return null; } },
  truck: { name: 'LKW', hp: 90, radius: 3.5, threat: false, build(g) {
    // Ural-style cab with hood, cargo bed with canvas cover
    mesh(BOX(1.1, 0.25, 7.2), MAT.dark, 0, 0.75, 0.2, g); // frame
    mesh(BOX(2.2, 1.35, 1.6), MAT.green, 0, 1.65, -1.9, g); // cab
    mesh(BOX(1.9, 0.9, 1.3), MAT.green, 0, 1.3, -3.25, g); // hood
    const ws = mesh(BOX(1.9, 0.55, 0.05), MAT.glass, 0, 2.0, -2.72, g); ws.rotation.x = 0.12;
    for (const sd of [-1, 1]) { mesh(BOX(0.04, 0.45, 0.7), MAT.glass, sd * 1.11, 1.95, -1.9, g); mesh(BOX(0.5, 0.15, 1.5), MAT.green, sd * 1.15, 1.05, -3.1, g); }
    mesh(BOX(2.3, 0.2, 0.25), MAT.dark, 0, 0.95, -3.95, g); // bumper
    mesh(BOX(2.4, 0.9, 4.2), MAT.green, 0, 1.5, 0.95, g); // bed
    const cg = new THREE.CylinderGeometry(1.2, 1.2, 4.2, 16, 1, false, -Math.PI / 2, Math.PI); cg.rotateX(-Math.PI / 2);
    const cover = mesh(cg, MAT.canvas, 0, 1.95, 0.95, g); cover.scale.set(1, 0.75, 1);
    mesh(CYL(0.3, 0.3, 1.0, 12), MAT.dark, 1.05, 0.95, -0.9, g).rotation.x = Math.PI / 2; // fuel tank
    for (const z of [-2.6, 0.4, 1.9]) for (const x of [-1.1, 1.1]) wheel(g, x, 0.55, z, 0.55, 0.4);
    return null; } },
  btr: { name: 'BTR SPW', hp: 220, radius: 4, threat: true, range: 1400, build(g) {
    mesh(BOX(2.8, 1.3, 6.4), MAT.green, 0, 1.45, 0.2, g);
    const nose = mesh(BOX(2.7, 1.0, 1.3), MAT.green, 0, 1.35, -3.3, g); nose.rotation.x = -0.55;
    const top = mesh(BOX(2.3, 0.35, 5.2), MAT.green, 0, 2.25, 0.4, g); void top;
    for (const sd of [-1, 1]) { const sl = mesh(BOX(0.4, 1.0, 6.2), MAT.green, sd * 1.35, 1.7, 0.2, g); sl.rotation.z = sd * -0.35; }
    for (const z of [-2.3, -1.0, 1.0, 2.3]) for (const x of [-1.35, 1.35]) wheel(g, x, 0.6, z, 0.58, 0.42);
    for (const sd of [-1, 1]) mesh(BOX(0.4, 0.3, 0.05), MAT.glass, sd * 0.5, 2.0, -2.75, g);
    const t = new THREE.Group(); t.position.set(0, 2.45, -0.6); g.add(t);
    mesh(CYL(0.55, 0.7, 0.55, 14), MAT.green, 0, 0.2, 0, t);
    const gn = mesh(CYL(0.05, 0.05, 2.0, 8), MAT.dark, 0, 0.25, -1.2, t); gn.rotation.x = Math.PI / 2;
    const co = mesh(CYL(0.035, 0.035, 1.2, 6), MAT.dark, 0.18, 0.25, -0.8, t); co.rotation.x = Math.PI / 2;
    return t; } },
  technical: { name: 'PICKUP MG', hp: 60, radius: 3, threat: true, range: 1200, build(g) {
    mesh(BOX(1.85, 0.6, 4.9), MAT.mud, 0, 0.85, 0, g);
    mesh(BOX(1.75, 0.75, 1.6), MAT.mud, 0, 1.5, -0.5, g);
    const ws = mesh(BOX(1.6, 0.6, 0.05), MAT.glass, 0, 1.55, -1.38, g); ws.rotation.x = -0.45;
    for (const sd of [-1, 1]) mesh(BOX(0.04, 0.45, 1.2), MAT.glass, sd * 0.88, 1.55, -0.5, g);
    mesh(BOX(1.85, 0.4, 1.9), MAT.mud, 0, 1.3, 1.45, g);
    for (const z of [-1.5, 1.5]) for (const x of [-0.92, 0.92]) wheel(g, x, 0.4, z, 0.4, 0.3);
    const t = new THREE.Group(); t.position.set(0, 2.0, 1.4); g.add(t);
    mesh(CYL(0.05, 0.05, 0.9, 6), MAT.dark, 0, -0.35, 0, t);
    const bl = mesh(CYL(0.045, 0.045, 1.6, 8), MAT.dark, 0, 0.12, -0.7, t); bl.rotation.x = Math.PI / 2;
    mesh(BOX(0.2, 0.25, 0.5), MAT.dark, 0, 0.12, 0.05, t);
    soldier(g, 0.3, 2.0, MAT.tan).position.y = 0.95;
    return t; } },
  radar: { name: 'RADAR', hp: 160, radius: 5, threat: false, build(g) {
    mesh(BOX(3, 2.4, 5.5), MAT.green, 0, 1.6, 0.4, g);
    mesh(BOX(2.6, 1.6, 1.8), MAT.green, 0, 1.6, -3.0, g);
    for (const z of [-2.8, 0.2, 2.2]) for (const x of [-1.3, 1.3]) wheel(g, x, 0.5, z, 0.5, 0.38);
    const t = new THREE.Group(); t.position.set(0, 3.0, 1.0); g.add(t);
    mesh(CYL(0.12, 0.15, 1.6, 8), MAT.dark, 0, 0.8, 0, t);
    const dish = mesh(new THREE.BoxGeometry(5.2, 1.8, 0.15, 12, 4, 1), MAT.green, 0, 1.9, 0, t);
    const pp = dish.geometry.attributes.position; for (let i = 0; i < pp.count; i++) pp.setZ(i, pp.getZ(i) - Math.pow(pp.getX(i) / 2.6, 2) * 0.4); dish.geometry.computeVertexNormals();
    return t; } },
  bunker: { name: 'BUNKER', hp: 600, radius: 6, threat: false, build(g) {
    mesh(BOX(9, 2.8, 7), MAT.concrete, 0, 1.4, 0, g);
    mesh(BOX(10, 0.6, 8), MAT.concrete, 0, 3.1, 0, g);
    mesh(BOX(2.5, 0.35, 0.1), MAT.dark, 0, 2.2, -3.51, g);
    for (let i = 0; i < 8; i++) { mesh(BOX(1.2, 0.45, 0.55), MAT.sandbag, -4.2 + i * 1.2, 3.6, -3.6, g); mesh(BOX(1.2, 0.45, 0.55), MAT.sandbag, -4.2 + i * 1.2, 3.6, 3.6, g); }
    for (let i = 0; i < 6; i++) mesh(BOX(1.2, 0.45, 0.55), MAT.sandbag, -3 + i * 1.2, 0.23, -4.4, g);
    return null; } },
  house: { name: 'GEBÄUDE', hp: 400, radius: 6, threat: false, build(g) {
    mesh(BOX(8, 3.6, 7), MAT.adobe, 0, 1.8, 0, g);
    mesh(BOX(8.3, 0.25, 7.3), MAT.adobe, 0, 3.7, 0, g);
    for (const [x, z, w, d] of [[0, -3.55, 8.3, 0.25], [0, 3.55, 8.3, 0.25], [-4.05, 0, 0.25, 7.3], [4.05, 0, 0.25, 7.3]]) mesh(BOX(w, 0.5, d), MAT.adobe, x, 4.05, z, g);
    mesh(BOX(1.1, 2.0, 0.08), MAT.dark, -1.8, 1.0, -3.52, g);
    for (const x of [1.0, 2.8]) mesh(BOX(0.8, 0.7, 0.08), MAT.dark, x, 2.2, -3.52, g);
    mesh(BOX(0.8, 0.7, 0.08), MAT.dark, 0, 2.2, 3.52, g);
    for (let i = 0; i < 3; i++) { const b = mesh(CYL(0.08, 0.08, 1.2, 5), MAT.dark, -3.5 + i * 0.4, 3.4, -3.9, g); b.rotation.x = Math.PI / 2; }
    return null; } },
  tank: { name: 'PANZER', hp: 320, radius: 4, threat: true, range: 1600, build(g) {
    mesh(BOX(3.4, 1.0, 6.6), MAT.green, 0, 1.05, 0, g); // hull
    const gl = mesh(BOX(3.2, 0.7, 1.4), MAT.green, 0, 1.15, -3.6, g); gl.rotation.x = -0.6;
    for (const sd of [-1, 1]) {
      mesh(BOX(0.7, 1.0, 7.0), MAT.dark, sd * 1.55, 0.6, 0, g); // tracks
      for (let i = 0; i < 6; i++) wheel(g, sd * 1.55, 0.45, -2.7 + i * 1.08, 0.42, 0.55);
      mesh(BOX(0.9, 0.12, 6.8), MAT.green, sd * 1.6, 1.15, 0, g); // fenders
    }
    mesh(CYL(0.35, 0.35, 1.6, 10), MAT.dark, 0, 1.45, 3.6, g).rotation.z = Math.PI / 2; // fuel drums
    const t = new THREE.Group(); t.position.set(0, 1.75, 0.3); g.add(t);
    const tur = mesh(new THREE.SphereGeometry(1.5, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), MAT.green, 0, -0.15, 0, t); tur.scale.set(1, 0.55, 1.15);
    const gun = mesh(CYL(0.11, 0.14, 5.2, 10), MAT.green, 0, 0.35, -3.6, t); gun.rotation.x = Math.PI / 2;
    mesh(CYL(0.2, 0.2, 0.6, 10), MAT.dark, 0, 0.35, -6.1, t).rotation.x = Math.PI / 2;
    mesh(CYL(0.4, 0.4, 0.3, 10), MAT.green, 0.6, 0.75, 0.3, t);
    return t; } },
  sam: { name: 'SAM-WERFER', hp: 180, radius: 4, threat: true, range: 5200, build(g) {
    mesh(BOX(2.8, 1.1, 6.8), MAT.green, 0, 1.2, 0, g);
    mesh(BOX(2.6, 1.3, 1.8), MAT.green, 0, 2.0, -2.6, g);
    for (const z of [-2.5, -0.8, 0.9, 2.6]) for (const x of [-1.35, 1.35]) wheel(g, x, 0.55, z, 0.55, 0.4);
    const t = new THREE.Group(); t.position.set(0, 2.05, 1.2); g.add(t);
    mesh(CYL(0.7, 0.8, 0.4, 14), MAT.green, 0, 0.1, 0, t);
    const rack = new THREE.Group(); rack.position.set(0, 0.75, 0); rack.rotation.x = 0.55; t.add(rack);
    for (const x of [-0.55, 0.55]) for (const y of [0, 0.62]) { const tube = mesh(CYL(0.26, 0.26, 4.2, 12), MAT.green, x, y, -0.4, rack); tube.rotation.x = Math.PI / 2; mesh(CYL(0.2, 0.2, 0.05, 10), MAT.dark, x, y, -2.52, rack).rotation.x = Math.PI / 2; }
    const ant = mesh(BOX(1.6, 1.0, 0.08), MAT.dark, 0, 1.0, 1.6, t); ant.rotation.x = -0.3;
    return t; } },
  hind: { name: 'KAMPFHUBSCHRAUBER', hp: 260, radius: 6, threat: true, range: 1500, air: true, build(g) {
    const body = new THREE.Group(); g.add(body);
    const fus = mesh(CYL(1.0, 1.15, 9, 14), MAT.green, 0, 0, 0, body); fus.rotation.x = Math.PI / 2; fus.scale.set(1, 1.25, 1);
    const nose = mesh(new THREE.SphereGeometry(1.0, 14, 10), MAT.green, 0, -0.15, -4.6, body); nose.scale.set(0.9, 1.0, 1.3);
    for (const [z, y] of [[-4.9, 0.3], [-3.3, 0.9]]) { const c = mesh(new THREE.SphereGeometry(0.62, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.glass, 0, y, z, body); c.scale.set(1, 0.9, 1.4); }
    mesh(BOX(1.6, 0.9, 3.4), MAT.green, 0, 1.3, -0.2, body); // engines
    const tb = mesh(CYL(0.28, 0.55, 7.5, 10), MAT.green, 0, 0.55, 7.6, body); tb.rotation.x = Math.PI / 2;
    mesh(BOX(0.15, 2.0, 1.4), MAT.green, 0, 1.6, 11.1, body); // fin
    for (const sd of [-1, 1]) {
      const w = mesh(BOX(2.8, 0.12, 1.1), MAT.green, sd * 2.2, -0.2, 0.2, body); w.rotation.z = sd * -0.25;
      for (const k of [0.7, 1.9]) { const pod = mesh(CYL(0.24, 0.24, 1.6, 10), MAT.dark, sd * (1.4 + k), -0.75 + k * 0.05, 0.1, body); pod.rotation.x = Math.PI / 2; }
    }
    for (const sd of [-1, 1]) mesh(BOX(0.12, 0.6, 0.12), MAT.dark, sd * 1.1, -1.3, -2, body);
    const rotor = new THREE.Group(); rotor.position.set(0, 2.15, -0.2); body.add(rotor);
    mesh(CYL(0.25, 0.25, 0.5, 10), MAT.dark, 0, 0, 0, rotor);
    for (let i = 0; i < 5; i++) { const b = mesh(BOX(0.45, 0.06, 8.6), MAT.dark, 0, 0.2, 4.3, new THREE.Group()); const arm = b.parent; arm.rotation.y = i / 5 * Math.PI * 2; rotor.add(arm); }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(8.6, 32), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.22; rotor.add(disc);
    const tr = new THREE.Group(); tr.position.set(0.25, 1.6, 11.3); body.add(tr);
    for (let i = 0; i < 3; i++) { const b = mesh(BOX(0.05, 2.6, 0.2), MAT.dark, 0, 0, 0, tr); b.rotation.x = i / 3 * Math.PI; }
    g.userData.rotor = rotor; g.userData.tailRotor = tr; g.userData.body = body;
    return null; } },
  tent: { name: 'ZELT', hp: 40, radius: 4, threat: false, build(g) {
    const cg = new THREE.CylinderGeometry(2.4, 2.4, 6, 12, 1, false, -Math.PI / 2, Math.PI); cg.rotateX(-Math.PI / 2);
    mesh(cg, MAT.canvas, 0, 0, 0, g).scale.set(1, 0.9, 1);
    return null; } },
  fueltank: { name: 'TREIBSTOFF', hp: 50, radius: 4, threat: false, build(g) {
    mesh(CYL(1.6, 1.6, 6, 16), MAT.green, 0, 1.7, 0, g).rotation.z = Math.PI / 2;
    for (const x of [-2, 2]) mesh(BOX(0.3, 1.2, 2.6), MAT.dark, x, 0.5, 0, g);
    return null; } },
  jtac: { name: 'JTAC BRAVO', hp: 1e9, radius: 2, threat: false, friendly: true, build(g) {
    for (let i = 0; i < 4; i++) soldier(g, i * 1.1, (i % 2) * 0.8, MAT.blue, i % 2 === 1);
    // light utility vehicle
    mesh(BOX(2.15, 0.9, 4.6), MAT.tan, -4, 1.0, 0, g);
    mesh(BOX(2.0, 0.7, 2.0), MAT.tan, -4, 1.8, 0.4, g);
    const ws = mesh(BOX(1.9, 0.5, 0.05), MAT.glass, -4, 1.85, -0.62, g); ws.rotation.x = -0.2;
    for (const z of [-1.5, 1.5]) for (const x of [-0.95, 0.95]) wheel(g, -4 + x, 0.45, z, 0.45, 0.35);
    const ant = mesh(CYL(0.01, 0.01, 2.5, 4), MAT.dark, -3.2, 3.2, 1.2, g); void ant;
    return null; } },
};

let NEXT_ID = 1;

export class Unit {
  constructor(scene, terrain, type, x, z, opts = {}) {
    const T = TYPES[type];
    this.id = NEXT_ID++; this.type = type; this.name = opts.name || T.name;
    this.hp = T.hp; this.maxHp = T.hp; this.radius = T.radius; this.threat = T.threat; this.range = T.range || 0; this.friendly = !!T.friendly;
    this.alive = true; this.known = !!opts.known; this.group = opts.group || null;
    this.air = !!T.air; this.score = opts.score || 0;
    this.terrain = terrain;
    this.pos = new THREE.Vector3(x, terrain.height(x, z), z);
    this.vel = new THREE.Vector3();
    this.root = new THREE.Group(); this.root.position.copy(this.pos); this.root.rotation.y = opts.heading || 0;
    this.turret = T.build(this.root);
    scene.add(this.root);
    this.cool = 1 + Math.random() * 3;
    this.burst = 0;
    this.path = opts.path || null; this.pathT = opts.pathT || 0; this.speed = opts.speed || 0;
    this.aimPoint = new THREE.Vector3();
    if (this.air) {
      // attack helicopter: starts in the air, hunts the nearest Apache or patrols
      this.alt = opts.alt || 90; this.patrol = opts.patrol || null; this.aggro = opts.aggro || 2200;
      this.pos.y += this.alt; this.root.position.copy(this.pos);
      this.heading = opts.heading || 0; this.hpitch = 0; this.hroll = 0; this.t = Math.random() * 10; this.strafe = Math.random() < 0.5 ? -1 : 1;
      this.spin = 0;
    }
  }

  center(out = new THREE.Vector3()) { return out.copy(this.pos).setY(this.pos.y + this.radius * 0.5); }

  damage(n, game) {
    if (!this.alive || this.friendly) return;
    // co-op: only the host decides about enemy damage; others report their hits
    if (game.coop?.active && game.coop.inGame && !game.coop.isHost) { game.coop.reportHit(this, n); return; }
    this.hp -= n;
    if (this.hp <= 0) this.die(game);
  }

  die(game, quiet = false) {
    if (this.air && this.alive) { this.falling = !quiet; if (quiet) this.root.visible = false; }
    this.alive = false; this.hp = 0;
    this.root.traverse((o) => { if (o.isMesh) o.material = MAT.wreck; });
    if (this.turret) this.turret.rotation.x = 0.4;
    if (quiet) return;
    {
      game.effects.explosion(this.center(), this.radius > 4 ? 1.6 : 1.1);
      game.effects.addBurning(this.pos, 30);
      game.audio.burst('explosion', 1, game.distToPlayer(this.pos));
      game.onUnitKilled(this);
    }
  }

  update(dt, game) {
    if (this.air) { this.updateAir(dt, game); return; }
    if (!this.alive) return;
    if (this.path && this.speed > 0 && !this.stopped) {
      this.pathT += (this.speed * dt) / this.pathLen();
      if (this.pathT >= 1) { this.pathT = 1; this.arrived = true; }
      const p = this.terrain.roadPoint(this.path, this.pathT);
      this.vel.set(p.x - this.pos.x, 0, p.z - this.pos.z).divideScalar(Math.max(dt, 1e-3));
      this.pos.set(p.x, this.terrain.height(p.x, p.z), p.z);
      this.root.position.copy(this.pos); this.root.rotation.y = p.dir + Math.PI;
    }
    if (!this.threat) return;
    const tgt = game.coop?.active && game.coop.inGame ? game.coop.nearestHeli(this.pos) : (game.player.dead ? null : { pos: game.playerPos, vel: game.heliVel, id: null, local: true });
    if (!tgt) { this.engaged = false; return; }
    const pl = tgt.pos;
    const d = this.pos.distanceTo(pl);
    if (d > this.range) { this.engaged = false; return; }
    const eye = this.center(this.aimPoint);
    const los = this.terrain.lineOfSight(eye, pl, 1.5);
    this.engaged = los;
    if (!los) return;
    this.known = true;
    // aim turret
    if (this.turret) { const dx = pl.x - this.pos.x, dz = pl.z - this.pos.z; this.turret.rotation.y = Math.atan2(-dx, -dz) - this.root.rotation.y; }
    this.cool -= dt;
    if (this.type === 'manpads') {
      if (this.cool <= 0 && d > 600) { this.cool = 14 + Math.random() * 6; game.weapons.enemyMissile(this, eye.clone(), tgt); }
      return;
    }
    if (this.type === 'sam') {
      // radar-guided: needs a few seconds of lock, then fires (flares help)
      this.lockT = (this.lockT || 0) + dt;
      if (this.cool <= 0 && this.lockT > 2.5 && d > 400) { this.cool = 12 + Math.random() * 5; this.lockT = 0; game.weapons.enemyMissile(this, eye.clone().setY(eye.y + 2.5), tgt); }
      return;
    }
    if (this.type === 'tank') {
      if (this.cool <= 0) { this.cool = 4.5 + Math.random() * 2; game.weapons.enemyBullet(this, eye.clone().setY(eye.y + 1.4), d, tgt); game.effects.muzzle(eye.clone().setY(eye.y + 1.4)); }
      return;
    }
    if (this.cool <= 0) { this.burst = this.type === 'zu23' ? 1.4 : 1.0; this.cool = 3 + Math.random() * 3; }
    if (this.burst > 0) {
      this.burst -= dt;
      this.fireAcc = (this.fireAcc || 0) + dt * (this.type === 'zu23' ? 16 : 9);
      while (this.fireAcc >= 1) { this.fireAcc -= 1; game.weapons.enemyBullet(this, eye.clone(), d, tgt); }
    }
  }

  // attack helicopter (adapted from Stahlfalke): approach, circle and strafe
  updateAir(dt, game) {
    const ud = this.root.userData;
    this.spin += dt * 28;
    if (ud.rotor) ud.rotor.rotation.y = this.spin;
    if (ud.tailRotor) ud.tailRotor.rotation.x = this.spin * 2;
    const T = this.terrain;
    if (this.falling) {
      this.vel.y -= 9.81 * dt; this.pos.addScaledVector(this.vel, dt); this.heading += dt * 5;
      this.root.position.copy(this.pos); this.root.rotation.set(0.3, this.heading, 0.4, 'YXZ');
      game.effects.smoke(this.pos, new THREE.Vector3(0, 2, 0), 1.2);
      const gh = T.height(this.pos.x, this.pos.z);
      if (this.pos.y < gh + 1) {
        this.pos.y = gh; this.falling = false; this.vel.set(0, 0, 0); this.root.position.copy(this.pos);
        game.effects.explosion(this.pos.clone().setY(gh + 2), 1.6); game.effects.addBurning(this.pos, 40);
        game.audio.burst('explosion', 1, game.distToPlayer(this.pos));
      }
      return;
    }
    if (!this.alive) return;
    if (this.netDriven) { this.root.position.copy(this.pos); this.root.rotation.set(-this.hpitch, this.heading, -this.hroll, 'YXZ'); return; }
    this.t += dt; this.cool -= dt;
    const tgt = game.coop?.active && game.coop.inGame ? game.coop.nearestHeli(this.pos) : (game.player.dead ? null : { pos: game.playerPos, vel: game.heliVel, id: null, local: true });
    const toT = tgt ? tgt.pos.clone().sub(this.pos) : new THREE.Vector3();
    const r = toT.length();
    const hunting = !!tgt && r < this.aggro;
    const goal = new THREE.Vector3();
    if (hunting) {
      if (r > 420) goal.copy(tgt.pos);
      else { const a = Math.atan2(this.pos.z - tgt.pos.z, this.pos.x - tgt.pos.x) + this.strafe * 0.6; goal.set(tgt.pos.x + Math.cos(a) * 320, 0, tgt.pos.z + Math.sin(a) * 320); if (Math.random() < dt * 0.1) this.strafe *= -1; }
    } else if (this.patrol) { const a = this.t * 0.15; goal.set(this.patrol.x + Math.cos(a) * 300, 0, this.patrol.z + Math.sin(a) * 300); }
    else goal.copy(this.pos);
    const gNow = T.height(this.pos.x, this.pos.z) + 40, gAhead = T.height(this.pos.x + this.vel.x * 3, this.pos.z + this.vel.z * 3) + 40;
    goal.y = Math.max(gNow, gAhead, hunting ? tgt.pos.y + 15 : gNow + this.alt * 0.5);
    const want = goal.sub(this.pos); const L = want.length();
    want.multiplyScalar(Math.min(48, L * 0.4) / Math.max(L, 1));
    const acc = want.sub(this.vel); if (acc.length() > 14) acc.setLength(14);
    this.vel.addScaledVector(acc, dt); this.pos.addScaledVector(this.vel, dt);
    // never into the mountain: hard floor with look-ahead
    const floor = Math.max(T.height(this.pos.x, this.pos.z), T.height(this.pos.x + this.vel.x * 1.5, this.pos.z + this.vel.z * 1.5)) + 18;
    if (this.pos.y < floor) { this.pos.y += Math.min(floor - this.pos.y, 30 * dt + (floor - this.pos.y) * 0.2); this.vel.y = Math.max(this.vel.y, 0); }
    const look = hunting && r < 900 ? toT : this.vel;
    const hd = Math.atan2(-look.x, -look.z);
    let dh = hd - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading += clamp(dh, -dt * 1.4, dt * 1.4);
    const fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
    const af = acc.x * fx + acc.z * fz, ar = acc.x * -fz + acc.z * fx;
    this.hpitch += (clamp(af / 14, -1, 1) * 0.35 - this.hpitch) * dt * 3;
    this.hroll += (clamp(ar / 14, -1, 1) * 0.4 - this.hroll) * dt * 3;
    this.root.position.copy(this.pos); this.root.rotation.set(-this.hpitch, this.heading, -this.hroll, 'YXZ');
    // gun runs when the Apache is in front
    this.engaged = false;
    if (!hunting || r > this.range) return;
    const eye = this.pos.clone().add(new THREE.Vector3(fx * 5, -1.2, fz * 5));
    const ang = Math.acos(clamp((toT.x * fx + toT.z * fz) / Math.max(1, Math.hypot(toT.x, toT.z)), -1, 1));
    if (ang > 0.35 || !T.lineOfSight(eye, tgt.pos, 1.5)) return;
    this.engaged = true; this.known = true;
    if (this.cool <= 0) { this.burst = 1.2; this.cool = 2.6 + Math.random() * 1.8; }
    if (this.burst > 0) {
      this.burst -= dt; this.fireAcc = (this.fireAcc || 0) + dt * 10;
      while (this.fireAcc >= 1) { this.fireAcc -= 1; game.weapons.enemyBullet(this, eye.clone(), r, tgt); }
    }
  }

  // co-op clients: turret follows the nearest Apache while the host says it engages
  aimVisual(game) {
    if (!this.alive || !this.turret || !this.engaged) return;
    const t = game.coop?.nearestHeli(this.pos) || { pos: game.playerPos };
    const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
    this.turret.rotation.y = Math.atan2(-dx, -dz) - this.root.rotation.y;
  }

  pathLen() {
    if (this._len) return this._len;
    let L = 0; for (let i = 0; i < this.path.length - 1; i++) L += Math.hypot(this.path[i + 1][0] - this.path[i][0], this.path[i + 1][1] - this.path[i][1]);
    return (this._len = L);
  }
}

export function makeUnit(scene, terrain, type, x, z, opts) { return new Unit(scene, terrain, type, x, z, opts); }
export { TYPES, clamp };
