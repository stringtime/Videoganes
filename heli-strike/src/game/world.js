// Rendering of the mountain world: HDRI sky + image based lighting, height
// fog, photo-textured terrain (grass / alpine meadow / rock / snow / dirt)
// with baked mountain shadows and ambient occlusion, gravel road, impostor
// forests, scanned boulders, base structures and props, rain.
import * as THREE from 'three';
import { GLTFLoader } from '../../lib/addons/loaders/GLTFLoader.js';
import { MAP, SITES, ROAD, ROAD_BRANCH, distToPolyline } from './terrainData.js';
import { mulberry32 } from '../core/noise.js';
import { clamp, smoothstep } from '../core/math.js';
import { SUN_DIR, SKIES, skyYaw, makeSkyMaterial, loadTex, makeNoiseTexture, canvasTexture, rng, speckle, triplanarMaterial } from './gfx.js';
import { Forest } from './trees.js';

// Look of each weather preset (linear HDR units)
const LOOK = {
  clear: { sky: 'clear', gain: 1.0, tint: [1, 1, 1], sun: 7.5, sunCol: [1.0, 0.94, 0.85], disc: 1, fog: 2.2, haze: [0.47, 0.52, 0.63], hazeAmt: 0.55, exposure: 0.5 },
  hot: { sky: 'hot', gain: 1.0, tint: [1.03, 1.0, 0.95], sun: 8.5, sunCol: [1.0, 0.93, 0.8], disc: 1, fog: 3.0, haze: [0.62, 0.64, 0.68], hazeAmt: 0.7, exposure: 0.46 },
  gusty: { sky: 'overcast', gain: 0.62, tint: [0.97, 0.99, 1.04], sun: 2.2, sunCol: [0.95, 0.95, 0.95], disc: 0.15, fog: 3.2, haze: [0.42, 0.45, 0.5], hazeAmt: 0.8, exposure: 0.72 },
  storm: { sky: 'overcast', gain: 0.36, tint: [0.92, 0.96, 1.02], sun: 0.55, sunCol: [0.85, 0.9, 1.0], disc: 0, fog: 4.0, haze: [0.25, 0.27, 0.3], hazeAmt: 0.95, exposure: 1.05 },
};

export class World {
  constructor(scene, terrain, quality = 'high', renderer = null) {
    this.scene = scene; this.T = terrain; this.quality = quality; this.renderer = renderer;
    this.colliders = [];
    this.group = new THREE.Group(); scene.add(this.group);
    this.noise = makeNoiseTexture(256, 11);
    this.look = LOOK.clear;
    this.exposure = this.look.exposure;
    this.skyTex = {};
    this.buildLights();
    this.buildSky();
    this.bakeLighting();
    const texReady = this.loadTerrainTextures();
    this.buildTerrain();
    this.buildRoad(ROAD); this.buildRoad(ROAD_BRANCH);
    this.forest = new Forest(scene, terrain, this, quality);
    this.buildPad(SITES.fob, true);
    this.buildPad(SITES.farp, false);
    this.buildRain();
    const modelsReady = this.loadModels().catch((e) => console.warn('models', e));
    this.ready = Promise.all([texReady, this.loadSky('clear'), this.forest.ready, modelsReady]).then(() => this.applyLook());
  }

  // ------------------------------------------------------------ lights & sky
  buildLights() {
    this.sun = new THREE.DirectionalLight(0xfff1dc, 7);
    this.sun.position.copy(SUN_DIR).multiplyScalar(1500);
    this.sun.castShadow = this.quality !== 'low';
    const s = this.sun.shadow; const ms = this.quality === 'high' ? 4096 : 2048; s.mapSize.set(ms, ms);
    s.camera.left = -40; s.camera.right = 40; s.camera.top = 40; s.camera.bottom = -40; s.camera.near = 100; s.camera.far = 3200;
    s.bias = -0.00015; s.normalBias = 0.03;
    this.shadowExt = 40;
    this.scene.add(this.sun, this.sun.target);
  }

  buildSky() {
    this.skyMat = makeSkyMaterial();
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), this.skyMat);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xb0bccc, 2.2 / 9000, 1 / 1300);
    // environment scene (sky without sun disc + ground hemisphere) for IBL
    this.envSkyMat = makeSkyMaterial(); this.envSkyMat.depthTest = false;
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.envSkyMat));
    this.envGroundMat = new THREE.MeshBasicMaterial({ color: 0x1a1d12, side: THREE.BackSide, depthTest: false });
    const gnd = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 8, 0, Math.PI * 2, Math.PI * 0.53, Math.PI * 0.47), this.envGroundMat);
    gnd.renderOrder = 1;
    this.envScene.add(gnd);
    if (this.renderer) this.pmrem = new THREE.PMREMGenerator(this.renderer);
  }

  loadSky(key) {
    if (this.skyTex[key]) return Promise.resolve(this.skyTex[key]);
    return (this.skyTex[key] = loadTex(SKIES[key].file, { repeat: false, aniso: 1 }).then((t) => {
      t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
      this.skyTex[key] = t; return t;
    }));
  }

  setWeather(w) {
    this.weather = w;
    this.look = LOOK[w.id] || (w.cloud > 0.8 ? LOOK.storm : w.cloud > 0.5 ? LOOK.gusty : LOOK.clear);
    this.lookVis = w.visibility;
    this.rain.visible = w.rain > 0;
    this.loadSky(this.look.sky).then(() => this.applyLook());
  }

  applyLook() {
    const L = this.look; const tex = this.skyTex[L.sky];
    if (!tex || !tex.isTexture) return;
    const sk = SKIES[L.sky];
    for (const m of [this.skyMat, this.envSkyMat]) {
      const u = m.uniforms;
      u.skyA.value = tex; u.scaleA.value = sk.scale; u.yawA.value = skyYaw(sk.sun); u.mixB.value = 0;
      u.gain.value = L.gain; u.tint.value.setRGB(...L.tint);
      u.sunColor.value.setRGB(...L.sunCol).multiplyScalar(m === this.skyMat ? 1 : 0);
      u.sunDisc.value = m === this.skyMat ? L.disc : 0;
      u.hazeColor.value.setRGB(...L.haze); u.hazeAmount.value = m === this.skyMat ? L.hazeAmt : L.hazeAmt * 0.6;
      u.groundColor.value.setRGB(L.haze[0] * 0.35, L.haze[1] * 0.35, L.haze[2] * 0.3);
    }
    this.sun.intensity = L.sun; this.sun.color.setRGB(...L.sunCol);
    const vis = this.lookVis || 9000;
    this.scene.fog.color.setRGB(...L.haze);
    this.scene.fog.near = L.fog / vis; // density at FOG_BASE
    this.scene.fog.far = 1 / 1300;
    this.exposure = L.exposure;
    // ground bounce colour for the environment: sunlit vegetation
    const g = (L.sun * 0.6 + 1.2) * 0.022;
    this.envGroundMat.color.setRGB(g * 1.0, g * 1.05, g * 0.7);
    if (this.terrainMat) this.terrainMat.userData.snowBoost = L.sky === 'overcast' ? 0.9 : 1;
    if (this.pmrem) {
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 1.0;
    }
  }

  // ------------------------------------------------------------ baked lighting
  // Per-vertex sun visibility (ray-marched against the height field, with a
  // soft penumbra) and horizon based ambient occlusion.
  bakeLighting() {
    const T = this.T, n = T.n, H = T.H, cell = MAP.cell;
    const vis = new Float32Array(n * n), ao = new Float32Array(n * n);
    let maxH = -Infinity; for (let i = 0; i < H.length; i++) if (H[i] > maxH) maxH = H[i];
    const hl = Math.hypot(SUN_DIR.x, SUN_DIR.z), dx = SUN_DIR.x / hl, dz = SUN_DIR.z / hl, tanE = SUN_DIR.y / hl;
    const dirs = []; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.3; dirs.push([Math.cos(a), Math.sin(a)]); }
    const aoD = [18, 45, 100, 200, 380];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = -MAP.half + i * cell, z = -MAP.half + j * cell, h0 = H[k] + 2;
      // sun
      let minM = 1;
      for (let d = cell * 1.5; d < 6000; d += cell * 0.6 * (1 + d / 900)) {
        const rayH = h0 + d * tanE;
        if (rayH > maxH) break;
        const m = (rayH - T.height(x + dx * d, z + dz * d)) / d;
        if (m < minM) { minM = m; if (m < -0.08) break; }
      }
      vis[k] = smoothstep(-0.07, 0.06, minM);
      // ambient occlusion
      let occ = 0;
      for (const [ax, az] of dirs) {
        let ms = 0;
        for (const d of aoD) { const s = (T.height(x + ax * d, z + az * d) - h0) / d; if (s > ms) ms = s; }
        occ += ms / Math.sqrt(1 + ms * ms);
      }
      ao[k] = clamp(1 - occ / 8 * 1.15, 0.25, 1);
    }
    // smooth both fields (removes per-vertex noise at grazing sun angles)
    for (const F of [vis, ao]) for (let pass = 0; pass < 2; pass++) {
      const S = F.slice();
      for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
        const k = j * n + i;
        F[k] = S[k] * 0.4 + (S[k - 1] + S[k + 1] + S[k - n] + S[k + n]) * 0.1 + (S[k - n - 1] + S[k - n + 1] + S[k + n - 1] + S[k + n + 1]) * 0.05;
      }
    }
    this.sunVis = vis; this.aoGrid = ao;
  }

  sunVisAt(x, z) { return this.sampleGrid(this.sunVis, x, z); }
  aoAt(x, z) { return this.sampleGrid(this.aoGrid, x, z); }
  sampleGrid(G, x, z) {
    const n = this.T.n, c = MAP.cell;
    const gx = clamp((x + MAP.half) / c, 0, MAP.seg - 1e-6), gz = clamp((z + MAP.half) / c, 0, MAP.seg - 1e-6);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const a = G[j * n + i], b = G[j * n + i + 1], cc = G[(j + 1) * n + i], d = G[(j + 1) * n + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (cc * (1 - fx) + d * fx) * fz;
  }

  // ------------------------------------------------------------ terrain
  loadTerrainTextures() {
    const names = ['grass', 'meadow', 'rock', 'snow', 'dirt'];
    this.ttex = {};
    const ps = [];
    for (const nm of names) {
      ps.push(loadTex(`assets/tex/${nm}_d.jpg`, { aniso: 16 }).then((t) => { this.ttex[nm + 'D'] = t; }));
      ps.push(loadTex(`assets/tex/${nm}_n.jpg`, { srgb: false, aniso: 16 }).then((t) => { this.ttex[nm + 'N'] = t; }));
    }
    return Promise.all(ps).then(() => {
      if (!this.terrainUniforms) return;
      for (const nm of names) { this.terrainUniforms['t' + nm + 'D'].value = this.ttex[nm + 'D']; this.terrainUniforms['t' + nm + 'N'].value = this.ttex[nm + 'N']; }
    });
  }

  forestDensity(x, z) {
    return Math.sin(x * 0.004) * Math.cos(z * 0.0035) + Math.sin((x + z) * 0.0021);
  }

  buildTerrain() {
    const n = this.T.n, seg = MAP.seg;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * n * 3), bake = new Float32Array(n * n * 4);
    const sites = Object.values(SITES);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = -MAP.half + i * MAP.cell, z = -MAP.half + j * MAP.cell, h = this.T.H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      const dr = Math.min(distToPolyline(x, z, ROAD), distToPolyline(x, z, ROAD_BRANCH));
      let dirt = 1 - smoothstep(10, 46, dr);
      for (const s of sites) { const d = Math.hypot(x - s.x, z - s.z); dirt = Math.max(dirt, 1 - smoothstep(s.r * 0.75, s.r + s.blend * 0.45, d)); }
      const nn = this.T.normal(x, z);
      const fd = this.forestDensity(x, z);
      const forest = h < 2150 && nn.y > 0.82 ? smoothstep(0.15, 0.9, fd) * (1 - dirt) * (1 - smoothstep(1950, 2150, h)) : 0;
      bake[k * 4] = this.sunVis[k]; bake[k * 4 + 1] = this.aoGrid[k]; bake[k * 4 + 2] = dirt; bake[k * 4 + 3] = forest;
    }
    const idx = new Uint32Array(seg * seg * 6);
    let p = 0;
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i, d = j * n + i + 1, b = (j + 1) * n + i, c = (j + 1) * n + i + 1;
      // matches TerrainData.height(): triangles (a,b,d) and (b,c,d)
      idx[p++] = a; idx[p++] = b; idx[p++] = d; idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('bake', new THREE.BufferAttribute(bake, 4));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
    const U = this.terrainUniforms = { tNoise: { value: this.noise } };
    for (const nm of ['grass', 'meadow', 'rock', 'snow', 'dirt']) { U['t' + nm + 'D'] = { value: null }; U['t' + nm + 'N'] = { value: null }; }
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = 'attribute vec4 bake; varying vec4 vTB; varying vec3 vTW; varying vec3 vTN;\n' + s.vertexShader
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = normalize(mat3(modelMatrix) * objectNormal); vTB = bake;');
      s.fragmentShader = TERRAIN_FRAG_PARS + s.fragmentShader
        .replace('#include <map_fragment>', TERRAIN_FRAG_MAP)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.62, wS) * mix(1.0, 0.92, wR);')
        .replace('#include <normal_fragment_maps>', TERRAIN_FRAG_NORMAL)
        .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= vTB.x;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vTB.y * tAO; reflectedLight.indirectSpecular *= vTB.y;\n#include <aomap_fragment>');
    };
    mat.customProgramCacheKey = () => 'terrain';
    this.terrainMat = mat;
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.group.add(this.terrain);
  }

  buildRoad(pts) {
    const verts = [], uvs = [];
    const W = 3.6;
    let along = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az), steps = Math.ceil(L / 8);
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps, t1 = (s + 1) / steps;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        const q = (x, z, o) => { const px = x + nx * o, pz = z + nz * o; return [px, this.T.height(px, pz) + 0.3, pz]; };
        const A = q(x0, z0, -W), B = q(x0, z0, W), C = q(x1, z1, -W), D = q(x1, z1, W);
        const v0 = along / 7, v1 = (along + L / steps) / 7;
        verts.push(...A, ...C, ...B, ...B, ...C, ...D);
        uvs.push(0, v0, 0, v1, 1, v0, 1, v0, 0, v1, 1, v1);
        along += L / steps;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    if (!this.roadMat) {
      this.roadMat = new THREE.MeshStandardMaterial({ color: 0xc8b89a, roughness: 0.95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
      loadTex('assets/tex/gravel_d.jpg').then((t) => { this.roadMat.map = t; this.roadMat.needsUpdate = true; });
      loadTex('assets/tex/gravel_n.jpg', { srgb: false }).then((t) => { this.roadMat.normalMap = t; this.roadMat.needsUpdate = true; });
      this.roadMat.onBeforeCompile = (s) => {
        s.vertexShader = 'varying vec2 vRoadUv;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vRoadUv = uv;');
        s.fragmentShader = 'varying vec2 vRoadUv;\n' + s.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
          float rEdge = smoothstep(0.0, 0.28, vRoadUv.x) * smoothstep(1.0, 0.72, vRoadUv.x);
          float rTrack = 1.0 - 0.18 * (exp(-pow((vRoadUv.x - 0.3) * 14.0, 2.0)) + exp(-pow((vRoadUv.x - 0.7) * 14.0, 2.0)));
          diffuseColor.rgb *= rTrack; diffuseColor.a *= rEdge;`);
      };
    }
    const m = new THREE.Mesh(geo, this.roadMat);
    m.receiveShadow = true; m.renderOrder = 1; this.group.add(m);
  }

  // ------------------------------------------------------------ bases
  baseMaterials() {
    if (this.bm) return this.bm;
    const r = rng(77);
    const hesco = canvasTexture(256, 256, (x, w, h) => {
      x.fillStyle = '#a38f69'; x.fillRect(0, 0, w, h);
      speckle(x, w, h, 900, 6, ['#8a7754', '#b9a47a', '#6f6045', '#c6b48c'], r);
      x.strokeStyle = 'rgba(60,58,52,0.85)'; x.lineWidth = 2;
      for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * 32, 0); x.lineTo(i * 32, h); x.stroke(); x.beginPath(); x.moveTo(0, i * 32); x.lineTo(w, i * 32); x.stroke(); }
      x.fillStyle = 'rgba(40,36,30,0.5)'; x.fillRect(0, 0, 4, h); x.fillRect(w - 4, 0, 4, h);
    });
    const metal = canvasTexture(256, 256, (x, w, h) => {
      for (let i = 0; i < w; i++) { const v = 0.5 + 0.5 * Math.sin((i / w) * Math.PI * 2 * 16); const c = Math.round(105 + v * 45); x.fillStyle = `rgb(${c - 4},${c},${c - 10})`; x.fillRect(i, 0, 1, h); }
      speckle(x, w, h, 300, 5, ['#6d4a2f', '#5a5a50', '#8f8f86'], r);
      for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(90,60,40,0.15)'; x.fillRect(r() * w, r() * h * 0.3, 2 + r() * 3, 20 + r() * 80); }
    });
    const tent = canvasTexture(256, 256, (x, w, h) => {
      x.fillStyle = '#8c7f5c'; x.fillRect(0, 0, w, h);
      speckle(x, w, h, 600, 8, ['#7a6e50', '#9a8e6a', '#6b6046'], r);
      x.strokeStyle = 'rgba(50,45,35,0.4)'; x.lineWidth = 3; for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(i * 64 + 32, 0); x.lineTo(i * 64 + 32, h); x.stroke(); }
    });
    const concrete = canvasTexture(512, 512, (x, w, h) => {
      x.fillStyle = '#8d8a83'; x.fillRect(0, 0, w, h);
      speckle(x, w, h, 4000, 3, ['#7c7972', '#a19e96', '#6e6b64', '#95918a'], r);
      speckle(x, w, h, 60, 40, ['#5d5a53', '#77736b'], r);
      x.strokeStyle = 'rgba(45,43,40,0.7)'; x.lineWidth = 3; x.strokeRect(1, 1, w - 2, h - 2);
    });
    this.bm = {
      hesco: triplanarMaterial({ map: hesco, scale: 2.2, noise: this.noise, grime: 0.45 }),
      metal: triplanarMaterial({ map: metal, scale: 3.0, noise: this.noise, roughness: 0.55, metalness: 0.55, grime: 0.6 }),
      tent: triplanarMaterial({ map: tent, scale: 3.0, noise: this.noise, roughness: 0.95, grime: 0.4 }),
      concrete: triplanarMaterial({ map: concrete, scale: 6, noise: this.noise, roughness: 0.9, grime: 0.5 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x2c2e28, roughness: 0.7, metalness: 0.4 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x1b1c19, roughness: 0.85 }),
      orange: new THREE.MeshStandardMaterial({ color: 0xd8641c, roughness: 0.85, side: THREE.DoubleSide }),
    };
    return this.bm;
  }

  padTexture() {
    const r = rng(5);
    return canvasTexture(1024, 1024, (x, w, h) => {
      x.fillStyle = '#7f7c75'; x.fillRect(0, 0, w, h);
      speckle(x, w, h, 9000, 3, ['#706d66', '#8f8b84', '#66635d', '#9a968e'], r);
      speckle(x, w, h, 140, 70, ['#5a5852', '#6b6862', '#8a877f'], r);
      // slab joints
      x.strokeStyle = 'rgba(40,38,35,0.8)'; x.lineWidth = 4;
      for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(i * w / 4, 0); x.lineTo(i * w / 4, h); x.stroke(); x.beginPath(); x.moveTo(0, i * h / 4); x.lineTo(w, i * h / 4); x.stroke(); }
      // tyre / skid marks and oil
      for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(25,22,20,${0.04 + r() * 0.08})`; x.beginPath(); x.ellipse(w / 2 + (r() - 0.5) * 300, h / 2 + (r() - 0.5) * 300, 20 + r() * 90, 8 + r() * 40, r() * 3, 0, Math.PI * 2); x.fill(); }
      // markings (worn)
      x.globalAlpha = 0.85;
      x.strokeStyle = '#e6dfc4'; x.lineWidth = 26; x.beginPath(); x.arc(w / 2, h / 2, 400, 0, Math.PI * 2); x.stroke();
      x.fillStyle = '#e6dfc4'; x.font = 'bold 560px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('H', w / 2, h / 2 + 30);
      x.globalAlpha = 1;
      x.globalCompositeOperation = 'multiply';
      speckle(x, w, h, 2500, 4, ['#8a8780', '#6d6a64'], r);
      x.globalCompositeOperation = 'source-over';
      x.strokeStyle = '#c9b13a'; x.lineWidth = 14; x.setLineDash([40, 30]); x.strokeRect(14, 14, w - 28, h - 28);
    }, { repeat: false });
  }

  buildPad(site, isBase) {
    const M = this.baseMaterials();
    const g = new THREE.Group(); g.position.set(site.x, site.h, site.z); this.group.add(g);
    if (!this.padTex) this.padTex = this.padTexture();
    const padMat = new THREE.MeshStandardMaterial({ map: this.padTex, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), padMat);
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.06; pad.receiveShadow = true; g.add(pad);
    const box = (w, h, d, px, pz, mat, collide = true, py = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(px, py + h / 2, pz); m.castShadow = true; m.receiveShadow = true; g.add(m);
      if (collide) this.colliders.push({ min: { x: site.x + px - w / 2, y: site.h, z: site.z + pz - d / 2 }, max: { x: site.x + px + w / 2, y: site.h + py + h, z: site.z + pz + d / 2 } });
      return m;
    };
    this.props = this.props || [];
    if (isBase) {
      // hangar: walls + curved roof
      box(30, 6.5, 20, -55, 10, M.metal);
      const rg = new THREE.CylinderGeometry(10.4, 10.4, 30.4, 32, 1, false, -Math.PI / 2, Math.PI); rg.rotateX(-Math.PI / 2); rg.rotateY(Math.PI / 2);
      const roof = new THREE.Mesh(rg, M.metal);
      roof.scale.set(1, 0.3, 1); roof.position.set(-55, 6.5, 10); roof.castShadow = roof.receiveShadow = true; g.add(roof);
      box(16, 5.5, 0.3, -55, -0.15, M.dark, false); // hangar door
      // tents
      for (let i = 0; i < 4; i++) {
        const tg = new THREE.CylinderGeometry(3.2, 3.2, 8, 20, 1, false, -Math.PI / 2, Math.PI); tg.rotateX(-Math.PI / 2);
        const t = new THREE.Mesh(tg, M.tent);
        t.position.set(30 + i * 10, 0, -40); t.scale.set(1, 0.85, 1);
        t.castShadow = t.receiveShadow = true; g.add(t);
        this.colliders.push({ min: { x: site.x + 30 + i * 10 - 3.2, y: site.h, z: site.z - 44 }, max: { x: site.x + 30 + i * 10 + 3.2, y: site.h + 3.4, z: site.z - 36 } });
      }
      // tower
      for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) box(0.3, 10, 0.3, 45 + ox, 30 + oz, M.dark, false);
      box(5, 0.3, 5, 45, 30, M.dark, false, 10);
      box(5, 2.4, 5, 45, 30, M.metal, false, 10.3);
      box(5.6, 0.25, 5.6, 45, 30, M.dark, false, 12.7);
      this.colliders.push({ min: { x: site.x + 42.5, y: site.h, z: site.z + 27.5 }, max: { x: site.x + 47.5, y: site.h + 13, z: site.z + 32.5 } });
      // HESCO perimeter
      for (let i = -6; i <= 6; i++) { box(1.5, 2.2, 6, 85, i * 6, M.hesco); box(6, 2.2, 1.5, i * 6 - 10, 85, M.hesco); }
      const p2 = pad.clone(); p2.position.x = 32; g.add(p2);
      // windsock
      box(0.12, 6, 0.12, 20, -22, M.dark, false);
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.22, 2.4, 12, 1, true), M.orange);
      sock.rotation.z = Math.PI / 2; sock.position.set(21.2, 5.8, -22); g.add(sock); this.windsock = sock;
      // props
      this.propSpots(site, [
        ['old_military_crate', 26, -33, 0.3], ['old_military_crate', 27.2, -33, 0.1], ['wooden_military_crate', 25.8, -31.6, 1.4],
        ['Barrel_01', 22, -30, 0], ['Barrel_01', 22.7, -30.4, 0], ['Barrel_01', 22.3, -29.4, 0], ['metal_jerrycan_green', 23.5, -29, 0.6],
        ['wooden_military_crate', -40, 22, 0.2], ['wooden_military_crate', -40, 23.2, 0.2], ['old_military_crate', -38.6, 22.6, 1.6],
        ['Barrel_01', -42, -2, 0], ['Barrel_01', -42.6, -1.6, 0], ['metal_jerrycan_green', -41.4, -2.8, 2.0],
      ]);
    } else {
      // FARP: fuel bladders + ammo
      const bl = (px, pz) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 4.5, 8, 16), M.rubber); m.rotation.z = Math.PI / 2; m.scale.set(0.5, 1, 1.2); m.position.set(px, 0.8, pz); m.castShadow = m.receiveShadow = true; g.add(m); this.colliders.push({ min: { x: site.x + px - 4, y: site.h, z: site.z + pz - 2 }, max: { x: site.x + px + 4, y: site.h + 1.2, z: site.z + pz + 2 } }); };
      bl(22, 0); bl(22, 6);
      this.propSpots(site, [
        ['wooden_military_crate', -18, -6, 0], ['wooden_military_crate', -18, -4.8, 0], ['wooden_military_crate', -18, -3.6, 0.05], ['old_military_crate', -16.6, -5.2, 1.5],
        ['old_military_crate', -18, 0, 0.2], ['metal_jerrycan_green', -16.5, -1, 0.4], ['metal_jerrycan_green', -16.1, -1.1, 0.5], ['Barrel_01', 18, -3, 0], ['Barrel_01', 18.7, -3.3, 0],
      ]);
      this.colliders.push({ min: { x: site.x - 19, y: site.h, z: site.z - 7 }, max: { x: site.x - 15.5, y: site.h + 1, z: site.z + 1 } });
    }
  }

  propSpots(site, list) { for (const [name, x, z, rot] of list) this.props.push({ name, x: site.x + x, z: site.z + z, rot }); }

  // ------------------------------------------------------------ GLB models (scanned rocks & props)
  async loadModels() {
    const loader = new GLTFLoader();
    const names = ['boulder', 'rock', 'old_military_crate', 'wooden_military_crate', 'metal_jerrycan_green', 'Barrel_01'];
    const res = {};
    await Promise.all(names.map((n) => loadPackedGLB(loader, n).then((g) => { res[n] = g.scene; }).catch((e) => console.warn('model', n, e))));
    this.models = res;
    // props
    for (const p of this.props) {
      const src = res[p.name]; if (!src) continue;
      const o = src.clone(true);
      o.position.set(p.x, this.T.height(p.x, p.z), p.z); o.rotation.y = p.rot;
      o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      this.group.add(o);
    }
    this.scatterRocks();
  }

  scatterRocks() {
    const r = mulberry32(404);
    const q = this.quality;
    const specs = [['boulder', q === 'low' ? 250 : 700, 2.6, 7.5], ['rock', q === 'low' ? 200 : 600, 22, 60]];
    const m = new THREE.Matrix4(), qu = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const sites = Object.values(SITES);
    for (const [name, count, smin, smax] of specs) {
      let mesh = null; this.models[name].traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      if (!mesh) continue;
      const mat = mesh.material; mat.envMapIntensity = 1;
      const im = new THREE.InstancedMesh(mesh.geometry, mat, count);
      im.castShadow = q === 'high'; im.receiveShadow = true;
      const col = new THREE.Color();
      let k = 0, tries = 0;
      while (k < count && tries < count * 40) {
        tries++;
        const x = (r() - 0.5) * MAP.size * 0.84, z = (r() - 0.5) * MAP.size * 0.84;
        const h = this.T.height(x, z), n = this.T.normal(x, z), slope = 1 - n.y;
        // rocks on slopes, scree under cliffs and in the alpine zone
        const want = smoothstep(0.08, 0.3, slope) * 0.8 + smoothstep(1700, 2200, h) * 0.5;
        if (r() > want || slope > 0.55) continue;
        if (sites.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + 40)) continue;
        if (Math.min(distToPolyline(x, z, ROAD), distToPolyline(x, z, ROAD_BRANCH)) < 14) continue;
        const s = smin + Math.pow(r(), 2.2) * (smax - smin);
        e.set((r() - 0.5) * 0.5, r() * 6.28, (r() - 0.5) * 0.5); qu.setFromEuler(e);
        sc.set(s * (0.8 + r() * 0.4), s * (0.7 + r() * 0.5), s * (0.8 + r() * 0.4));
        p.set(x, h - s * 0.08 * (name === 'boulder' ? 1 : 0.004), z);
        m.compose(p, qu, sc); im.setMatrixAt(k, m);
        const v = this.sunVisAt(x, z) * 0.55 + 0.45, t = 0.85 + r() * 0.25;
        im.setColorAt(k, col.setRGB(v * t, v * t * 0.98, v * t * 0.94));
        k++;
      }
      im.count = k; im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  // ------------------------------------------------------------ rain
  buildRain() {
    const r = mulberry32(99);
    const n = 9000; const rg = new THREE.BufferGeometry(); const rp = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (r() - 0.5) * 120, y = r() * 80 - 20, z = (r() - 0.5) * 120; rp.set([x, y, z, x + 0.15, y - 1.6, z + 0.1], i * 6); }
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: new THREE.Color(0.35, 0.38, 0.42), transparent: true, opacity: 0.4, depthWrite: false }));
    this.rain.visible = false; this.rain.frustumCulled = false; this.scene.add(this.rain);
  }

  // ------------------------------------------------------------ per frame
  update(dt, camPos, weather, time, focus = camPos, shadowExt = 40) {
    // stable shadow map: snap the light-space focus to whole texels
    const sc = this.sun.shadow.camera;
    if (shadowExt !== this.shadowExt) {
      this.shadowExt = shadowExt; sc.left = -shadowExt; sc.right = shadowExt; sc.top = shadowExt; sc.bottom = -shadowExt; sc.updateProjectionMatrix();
    }
    const texel = (2 * this.shadowExt) / this.sun.shadow.mapSize.x;
    this.sun.shadow.normalBias = texel * 1.2;
    const d = SUN_DIR, rgt = this._r || (this._r = new THREE.Vector3(0, 1, 0).cross(d).normalize()), up = this._u || (this._u = d.clone().cross(rgt).normalize());
    const a = Math.round(focus.dot(rgt) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel, c = focus.dot(d);
    const tgt = this.sun.target.position.set(0, 0, 0).addScaledVector(rgt, a).addScaledVector(up, b).addScaledVector(d, c);
    this.sun.position.copy(tgt).addScaledVector(d, 1500);
    this.sky.position.copy(camPos);
    if (this.rain.visible) {
      this.rain.position.set(camPos.x, camPos.y, camPos.z);
      this.rain.position.y -= (time * 30) % 20;
    }
    if (this.windsock && weather) {
      const wd = (weather.windDir || 270) * Math.PI / 180;
      const flutter = Math.sin(time * 7) * 0.05 * (weather.windSpeed || 3) / 5;
      this.windsock.parent.updateMatrixWorld();
      this.windsock.rotation.set(0, -wd - Math.PI / 2 + flutter, Math.PI / 2 - Math.min(1.3, (weather.windSpeed || 3) / 8));
    }
    this.forest.update(camPos);
  }
}

// Models are stored as {gltf, bin(base64)} JSON plus external .webp textures
// (the artifact host does not serve .glb). Re-assemble a GLB in memory.
async function loadPackedGLB(loader, name) {
  const pk = await (await fetch(`assets/models/${name}.json`)).json();
  const enc = new TextEncoder().encode(JSON.stringify(pk.gltf));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const raw = atob(pk.bin); const binLen = Math.ceil(raw.length / 4) * 4;
  const buf = new ArrayBuffer(12 + 8 + jsonLen + 8 + binLen); const dv = new DataView(buf); const u8 = new Uint8Array(buf);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, buf.byteLength, true);
  dv.setUint32(12, jsonLen, true); dv.setUint32(16, 0x4E4F534A, true);
  u8.fill(0x20, 20, 20 + jsonLen); u8.set(enc, 20);
  const o = 20 + jsonLen; dv.setUint32(o, binLen, true); dv.setUint32(o + 4, 0x004E4942, true);
  for (let i = 0; i < raw.length; i++) u8[o + 8 + i] = raw.charCodeAt(i);
  return loader.parseAsync(buf, 'assets/models/');
}

// ------------------------------------------------------------------ terrain shader
const TERRAIN_FRAG_PARS = `
uniform sampler2D tgrassD; uniform sampler2D tgrassN; uniform sampler2D tmeadowD; uniform sampler2D tmeadowN;
uniform sampler2D trockD; uniform sampler2D trockN; uniform sampler2D tsnowD; uniform sampler2D tsnowN;
uniform sampler2D tdirtD; uniform sampler2D tdirtN; uniform sampler2D tNoise;
varying vec4 vTB; varying vec3 vTW; varying vec3 vTN;
vec3 unpackN(vec4 t) { return t.xyz * 2.0 - 1.0; }
vec3 planarN(vec3 t, vec3 N) { return normalize(vec3(t.x + N.x, abs(t.z) * N.y, t.y + N.z)); }
`;

const TERRAIN_FRAG_MAP = `
  vec3 tWP = vTW; vec3 tGN = normalize(vTN);
  float tDist = length(tWP - cameraPosition);
  vec4 nzA = texture2D(tNoise, tWP.xz / 1700.0);
  vec4 nzB = texture2D(tNoise, tWP.xz / 260.0);
  vec4 nzC = texture2D(tNoise, tWP.xz / 37.0);
  float tSlope = 1.0 - tGN.y;
  float tH = tWP.y;
  // ---- layer weights
  float wR = smoothstep(0.17, 0.34, tSlope + (nzB.r - 0.5) * 0.16 + (nzC.g - 0.5) * 0.05);
  float wS = smoothstep(2180.0, 2420.0, tH + (nzA.g - 0.5) * 320.0 + (nzC.b - 0.5) * 60.0) * (1.0 - smoothstep(0.28, 0.5, tSlope));
  float wM = clamp(smoothstep(1420.0, 1820.0, tH + (nzA.b - 0.5) * 500.0) + smoothstep(0.08, 0.2, tSlope) * 0.7, 0.0, 1.0);
  float wD = smoothstep(0.25, 0.75, vTB.z + (nzC.r - 0.5) * 0.45);
  float wF = vTB.w;
  // ---- albedo
  vec2 uvG = tWP.xz / 19.0;
  vec2 uvG2 = vec2(0.8 * tWP.x - 0.6 * tWP.z, 0.6 * tWP.x + 0.8 * tWP.z) / 71.0;
  vec2 uvG3 = vec2(-0.5 * tWP.x - 0.866 * tWP.z, 0.866 * tWP.x - 0.5 * tWP.z) / 263.0;
  float tFar = smoothstep(120.0, 700.0, tDist);
  float tSwap = smoothstep(0.25, 0.75, nzB.g);
  vec3 g1 = texture2D(tgrassD, uvG).rgb, g2 = texture2D(tgrassD, uvG2).rgb, g3 = texture2D(tgrassD, uvG3).rgb;
  vec3 cG = mix(mix(g1, g2, tSwap * 0.7), mix(g2, g3, smoothstep(0.3, 0.7, nzA.a)), tFar);
  cG *= vec3(0.86, 1.0, 0.7) * mix(0.72, 1.18, nzA.r) * mix(0.9, 1.08, nzB.a);
  vec3 m1 = texture2D(tmeadowD, tWP.xz / 26.0).rgb, m2 = texture2D(tmeadowD, uvG2 * 71.0 / 97.0).rgb;
  vec3 cM = mix(m1, m2, max(tSwap * 0.6, tFar * 0.8)) * vec3(0.95, 1.0, 0.9) * mix(0.85, 1.1, nzA.g);
  vec3 col = mix(cG, cM, wM);
  // forest floor: needles and shade
  col = mix(col, col * vec3(0.55, 0.52, 0.42), wF * 0.85);
  vec3 cD = texture2D(tdirtD, tWP.xz / 7.0).rgb; cD = mix(vec3(dot(cD, vec3(0.3, 0.5, 0.2))), cD, 0.55) * vec3(0.92, 0.9, 0.86);
  col = mix(col, cD, wD);
  // rock: triplanar
  vec3 tBw = pow(abs(tGN), vec3(4.0)); tBw /= (tBw.x + tBw.y + tBw.z);
  vec3 rP = tWP / 31.0;
  vec3 rP2 = vec3(0.8 * tWP.x - 0.6 * tWP.z, tWP.y, 0.6 * tWP.x + 0.8 * tWP.z) / 113.0;
  float rMix = clamp(0.35 + (nzB.r - 0.5) * 0.7 + tFar * 0.4, 0.0, 1.0);
  vec3 cR = vec3(0.0);
  if (wR > 0.01) {
    cR = texture2D(trockD, rP.zy).rgb * tBw.x + texture2D(trockD, rP.xz).rgb * tBw.y + texture2D(trockD, rP.xy).rgb * tBw.z;
    vec3 cR2 = texture2D(trockD, rP2.zy).rgb * tBw.x + texture2D(trockD, rP2.xz).rgb * tBw.y + texture2D(trockD, rP2.xy).rgb * tBw.z;
    cR = mix(cR, cR2, rMix);
    cR = mix(cR, vec3(dot(cR, vec3(0.33))), 0.35) * vec3(1.0, 0.98, 0.95) * mix(0.85, 1.1, nzB.b);
    col = mix(col, cR, wR);
  }
  vec3 cS = texture2D(tsnowD, tWP.xz / 9.0).rgb * 1.02;
  col = mix(col, cS, wS);
  float tAO = mix(1.0, 0.75, wF);
  diffuseColor.rgb *= col;
`;

const TERRAIN_FRAG_NORMAL = `
  {
    float nK = 1.0 - smoothstep(60.0, 900.0, tDist) * 0.85;
    vec3 nG = unpackN(texture2D(tgrassN, mix(uvG, uvG2, tFar))); nG.xy *= 0.9 * nK;
    vec3 nM = unpackN(texture2D(tmeadowN, mix(tWP.xz / 26.0, uvG2 * 71.0 / 97.0, tFar))); nM.xy *= 1.1 * nK;
    vec3 nD = unpackN(texture2D(tdirtN, tWP.xz / 7.0)); nD.xy *= nK;
    vec3 nS = unpackN(texture2D(tsnowN, tWP.xz / 9.0)); nS.xy *= 0.7 * nK;
    vec3 nw = planarN(mix(mix(nG, nM, wM), nD, wD), tGN);
    if (wR > 0.01) {
      vec3 rN = rP2 * 1.6; // large-scale rock normals (no visible tiling)
      float rK = 1.0 - smoothstep(150.0, 2500.0, tDist) * 0.6;
      vec3 nX = unpackN(texture2D(trockN, rN.zy)); vec3 nY = unpackN(texture2D(trockN, rN.xz)); vec3 nZ = unpackN(texture2D(trockN, rN.xy));
      nX.xy *= 1.3 * rK; nY.xy *= 1.3 * rK; nZ.xy *= 1.3 * rK;
      nX = vec3(nX.xy + tGN.zy, abs(nX.z) * tGN.x); nY = vec3(nY.xy + tGN.xz, abs(nY.z) * tGN.y); nZ = vec3(nZ.xy + tGN.xy, abs(nZ.z) * tGN.z);
      vec3 nR = normalize(nX.zyx * tBw.x + nY.xzy * tBw.y + nZ.xyz * tBw.z);
      nw = normalize(mix(nw, nR, wR));
    }
    nw = normalize(mix(nw, planarN(nS, tGN), wS));
    normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
  }
`;
