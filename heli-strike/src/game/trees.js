// Forests made of octahedral impostors. Each tree is a single camera-facing
// quad that shows one of 8x8 pre-rendered views (albedo + normals) of a
// scanned fir (Poly Haven "fir_sapling_medium", CC0), chosen by the view
// direction, so trees look right from the side and from above and are lit
// dynamically by sun, sky and baked mountain shadows.
import * as THREE from 'three';
import { MAP, SITES, ROAD, ROAD_BRANCH, distToPolyline } from './terrainData.js';
import { mulberry32 } from '../core/noise.js';
import { smoothstep } from '../core/math.js';
import { loadTex } from './gfx.js';

const IMPOSTOR_PARS = `
attribute vec3 iPos; attribute vec4 iData; attribute float iSun;
uniform float uR; uniform float uCY; uniform float uN; uniform float uVars; uniform float uTime;
varying vec2 vAUv; varying float vYaw; varying float vSun; varying float vTint;
vec3 gImpWorld; vec3 gImpNormal;
void impostorCompute() {
  float sc = iData.x, yaw = iData.y;
  vec3 tCenter = iPos + vec3(0.0, uCY * sc, 0.0);
  vec3 toCam = cameraPosition - tCenter;
  float cy = cos(yaw), sy = sin(yaw);
  vec3 dl = vec3(cy * toCam.x - sy * toCam.z, toCam.y, sy * toCam.x + cy * toCam.z);
  dl.y = max(dl.y, 0.0);
  dl = normalize(dl + vec3(0.0, 1e-3, 0.0));
  vec3 ad = dl / (abs(dl.x) + abs(dl.y) + abs(dl.z));
  vec2 ouv = vec2(ad.x + ad.z, ad.x - ad.z) * 0.5 + 0.5;
  vec2 fr = clamp(floor(ouv * (uN - 1.0) + 0.5), 0.0, uN - 1.0);
  vec2 fuv = fr / (uN - 1.0) * 2.0 - 1.0;
  vec2 pp = vec2(fuv.x + fuv.y, fuv.x - fuv.y) * 0.5;
  vec3 fd = normalize(vec3(pp.x, max(1.0 - abs(pp.x) - abs(pp.y), 0.0), pp.y));
  vec3 upv = abs(fd.y) > 0.999 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
  vec3 bx = normalize(cross(upv, fd)); vec3 by = cross(fd, bx);
  vec3 loc = (bx * position.x + by * position.y) * uR * sc;
  // gentle wind sway of the crown
  float sway = sin(uTime * 1.3 + iPos.x * 0.05 + iPos.z * 0.07) * 0.012 * max(position.y, 0.0) * uR * sc;
  vec3 wOff = vec3(cy * loc.x + sy * loc.z, loc.y, -sy * loc.x + cy * loc.z) + vec3(sway, 0.0, sway * 0.6);
  gImpWorld = tCenter + wOff;
  gImpNormal = vec3(cy * fd.x + sy * fd.z, fd.y, -sy * fd.x + cy * fd.z);
  vAUv = (vec2(iData.z * uN, 0.0) + fr + (position.xy * 0.5 + 0.5)) / vec2(uN * uVars, uN);
  vYaw = yaw; vSun = iSun; vTint = iData.w;
}
`;

const IMPOSTOR_FRAG_PARS = `
uniform sampler2D uNormal; uniform vec2 uTexSize;
varying vec2 vAUv; varying float vYaw; varying float vSun; varying float vTint;
`;

const MAP_FRAG = `
  vec4 tc = texture2D(map, vAUv);
  vec2 tdx = dFdx(vAUv * uTexSize), tdy = dFdy(vAUv * uTexSize);
  float tMip = max(0.0, 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy))));
  tc.a *= 1.0 + tMip * 0.3;
  diffuseColor *= tc;
`;

export class Forest {
  constructor(scene, terrain, world, quality = 'high') {
    this.scene = scene; this.T = terrain; this.world = world; this.quality = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.uniforms = { uR: { value: 5.76 }, uCY: { value: 4.37 }, uN: { value: 8 }, uVars: { value: 2 }, uTime: { value: 0 }, uNormal: { value: null }, uTexSize: { value: new THREE.Vector2(4096, 2048) } };
    this.ready = Promise.all([
      fetch('assets/trees/fir.json').then((r) => r.json()),
      loadTex('assets/trees/fir_albedo.webp', { repeat: false, aniso: 4 }),
      loadTex('assets/trees/fir_normal.webp', { srgb: false, repeat: false, aniso: 4 }),
    ]).then(([meta, alb, nor]) => {
      const U = this.uniforms;
      U.uR.value = meta.R; U.uCY.value = meta.centerY; U.uN.value = meta.N; U.uVars.value = meta.variants; U.uNormal.value = nor;
      alb.wrapS = alb.wrapT = nor.wrapS = nor.wrapT = THREE.ClampToEdgeWrapping;
      this.meta = meta;
      this.build(alb);
    }).catch((e) => console.warn('forest', e));
  }

  makeMaterials(alb) {
    const U = this.uniforms;
    const mat = new THREE.MeshStandardMaterial({ map: alb, alphaTest: 0.5, alphaToCoverage: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = IMPOSTOR_PARS + s.vertexShader
        .replace('#include <beginnormal_vertex>', 'impostorCompute();\nvec3 objectNormal = gImpNormal;')
        .replace('#include <begin_vertex>', 'vec3 transformed = gImpWorld;');
      s.fragmentShader = IMPOSTOR_FRAG_PARS + s.fragmentShader
        .replace('#include <map_fragment>', MAP_FRAG + `
          vec3 tint = mix(vec3(1.35, 1.7, 1.2), vec3(1.75, 1.8, 1.35), vTint);
          diffuseColor.rgb *= tint;`)
        .replace('#include <normal_fragment_maps>', `
          vec3 tn = texture2D(uNormal, vAUv).xyz * 2.0 - 1.0;
          float cyf = cos(vYaw), syf = sin(vYaw);
          vec3 tnw = normalize(vec3(cyf * tn.x + syf * tn.z, tn.y, -syf * tn.x + cyf * tn.z));
          normal = normalize((viewMatrix * vec4(tnw, 0.0)).xyz);`)
        .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= vSun;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= 1.1; reflectedLight.indirectSpecular *= 0.4;\n#include <aomap_fragment>');
    };
    mat.customProgramCacheKey = () => 'impostor';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: alb, alphaTest: 0.5, side: THREE.DoubleSide });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = IMPOSTOR_PARS + s.vertexShader.replace('#include <begin_vertex>', 'impostorCompute();\nvec3 transformed = gImpWorld;');
      s.fragmentShader = IMPOSTOR_FRAG_PARS + s.fragmentShader.replace('#include <map_fragment>', MAP_FRAG);
    };
    depth.customProgramCacheKey = () => 'impostorDepth';
    return { mat, depth };
  }

  build(alb) {
    const { mat, depth } = this.makeMaterials(alb);
    const count = this.quality === 'low' ? 8000 : this.quality === 'medium' ? 20000 : 38000;
    const CH = 8, chunk = MAP.size / CH;
    const buckets = Array.from({ length: CH * CH }, () => []);
    const r = mulberry32(31);
    const sites = Object.values(SITES);
    let k = 0, tries = 0;
    while (k < count && tries < count * 12) {
      tries++;
      const x = (r() - 0.5) * MAP.size * 0.86, z = (r() - 0.5) * MAP.size * 0.86;
      const h = this.T.height(x, z);
      if (h > 2180) continue;
      const n = this.T.normal(x, z);
      if (n.y < 0.8) continue;
      if (sites.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 55)) continue;
      const fd = this.world.forestDensity(x, z);
      const p = smoothstep(0.1, 0.85, fd) * 0.97 + 0.025;
      const treeline = 1 - smoothstep(1950, 2180, h + (r() - 0.5) * 120);
      if (r() > p * treeline) continue;
      if (Math.min(distToPolyline(x, z, ROAD), distToPolyline(x, z, ROAD_BRANCH)) < 11) continue;
      const alt = smoothstep(1300, 2100, h);
      const sc = (1.25 + r() * 1.35) * (1 - alt * 0.45);
      const ci = Math.min(CH - 1, Math.floor((x + MAP.half) / chunk)) + CH * Math.min(CH - 1, Math.floor((z + MAP.half) / chunk));
      buckets[ci].push([x, h - 0.4 * sc, z, sc, r() * Math.PI * 2, r() < 0.55 ? 0 : 1, r(), this.world.sunVisAt(x, z)]);
      k++;
    }
    const quad = new THREE.PlaneGeometry(2, 2);
    for (const b of buckets) {
      if (!b.length) continue;
      const g = new THREE.InstancedBufferGeometry();
      g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setAttribute('normal', quad.attributes.normal);
      const P = new Float32Array(b.length * 3), D = new Float32Array(b.length * 4), S = new Float32Array(b.length);
      const box = new THREE.Box3();
      b.forEach((t, i) => { P.set([t[0], t[1], t[2]], i * 3); D.set([t[3], t[4], t[5], t[6]], i * 4); S[i] = t[7]; box.expandByPoint(new THREE.Vector3(t[0], t[1], t[2])); });
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 3));
      g.setAttribute('iData', new THREE.InstancedBufferAttribute(D, 4));
      g.setAttribute('iSun', new THREE.InstancedBufferAttribute(S, 1));
      g.instanceCount = b.length;
      box.max.y += 40; box.expandByScalar(20);
      g.boundingBox = box; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, mat);
      m.customDepthMaterial = depth;
      m.castShadow = this.quality !== 'low'; m.receiveShadow = false;
      this.group.add(m);
    }
    this.count = k;
  }

  update() { this.uniforms.uTime.value = performance.now() / 1000; }
}
