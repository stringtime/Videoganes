// Rendering of the mountain world: sky, sun, fog, terrain mesh with vertex
// colours (grass / rock / snow), road, forests, base structures, clouds and rain.
import * as THREE from 'three';
import { MAP, SITES, ROAD, ROAD_BRANCH } from './terrainData.js';
import { mulberry32 } from '../core/noise.js';
import { clamp, smoothstep } from '../core/math.js';

export class World {
  constructor(scene, terrain, quality = 'high') {
    this.scene = scene; this.T = terrain; this.quality = quality;
    this.colliders = [];
    this.group = new THREE.Group(); scene.add(this.group);
    this.buildLights();
    this.buildSky();
    this.buildTerrain();
    this.buildRoad(ROAD); this.buildRoad(ROAD_BRANCH);
    this.buildTrees();
    this.buildPad(SITES.fob, true);
    this.buildPad(SITES.farp, false);
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4030, 1.0);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    this.sun.position.set(-600, 900, 400);
    this.sun.castShadow = this.quality !== 'low';
    const s = this.sun.shadow; s.mapSize.set(2048, 2048);
    s.camera.left = -60; s.camera.right = 60; s.camera.top = 60; s.camera.bottom = -60; s.camera.near = 10; s.camera.far = 2500;
    s.bias = -0.0004; s.normalBias = 0.6;
    this.scene.add(this.hemi, this.sun, this.sun.target);
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(30000, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3d6fb0) }, horizon: { value: new THREE.Color(0xcfe0ee) }, sunDir: { value: new THREE.Vector3(-0.5, 0.7, 0.35).normalize() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vP;
        void main(){ float h = clamp(vP.y,0.0,1.0); vec3 c = mix(horizon, top, pow(h,0.55));
        float s = max(dot(vP, sunDir),0.0); c += vec3(1.0,0.9,0.7)*pow(s,400.0)*2.0 + vec3(1.0,0.85,0.6)*pow(s,8.0)*0.15;
        if (vP.y < 0.0) c = horizon*0.92; gl_FragColor = vec4(c,1.0); }`,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat); this.sky.renderOrder = -1; this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xcfe0ee, 800, 9000);
    // clouds: instanced soft quads
    const tex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); return t;
    })();
    this.cloudMat = new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, fog: true });
    this.clouds = new THREE.Group(); this.scene.add(this.clouds);
    const r = mulberry32(99);
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(this.cloudMat);
      const x = (r() - 0.5) * MAP.size * 1.2, z = (r() - 0.5) * MAP.size * 1.2;
      s.position.set(x, 3200 + r() * 600, z); const sc = 500 + r() * 900; s.scale.set(sc * 2, sc * 0.6, 1);
      this.clouds.add(s);
    }
    // rain
    const n = 6000; const rg = new THREE.BufferGeometry(); const rp = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (r() - 0.5) * 120, y = r() * 80 - 20, z = (r() - 0.5) * 120; rp.set([x, y, z, x, y - 1.2, z], i * 6); }
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0.35 }));
    this.rain.visible = false; this.rain.frustumCulled = false; this.scene.add(this.rain);
  }

  setWeather(w) {
    const dark = w.cloud;
    const hz = new THREE.Color(0xcfe0ee).lerp(new THREE.Color(0x8d969e), dark);
    this.skyMat.uniforms.horizon.value.copy(hz);
    this.skyMat.uniforms.top.value.copy(new THREE.Color(0x3d6fb0).lerp(new THREE.Color(0x5a636b), dark));
    this.scene.fog.color.copy(hz);
    this.scene.fog.near = Math.min(800, w.visibility * 0.1); this.scene.fog.far = w.visibility;
    this.sun.intensity = 2.4 * (1 - dark * 0.7); this.hemi.intensity = 1.0 - dark * 0.3;
    this.cloudMat.opacity = 0.3 + dark * 0.6;
    this.cloudMat.color.setScalar(1 - dark * 0.45);
    for (const c of this.clouds.children) c.position.y = dark > 0.8 ? 2300 + (c.id % 5) * 80 : 3200 + (c.id % 7) * 90;
    this.rain.visible = w.rain > 0;
  }

  buildTerrain() {
    const n = this.T.n, seg = MAP.seg;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3);
    const cGrass = new THREE.Color(0x5d6b3a), cDry = new THREE.Color(0x8a7a50), cRock = new THREE.Color(0x77716a), cSnow = new THREE.Color(0xeef2f5), cDark = new THREE.Color(0x3e4a2c);
    const tmp = new THREE.Color();
    const r = mulberry32(5);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = -MAP.half + i * MAP.cell, z = -MAP.half + j * MAP.cell, h = this.T.H[k];
      pos.set([x, h, z], k * 3);
      const nn = this.T.normal(x, z);
      const slope = 1 - nn.y;
      tmp.copy(cGrass).lerp(cDry, clamp((h - 1300) / 700, 0, 1) * 0.7 + r() * 0.15);
      tmp.lerp(cDark, smoothstep(0.02, 0.0, slope) * 0.15);
      tmp.lerp(cRock, smoothstep(0.12, 0.3, slope));
      tmp.lerp(cSnow, smoothstep(2250, 2500, h + r() * 80) * (1 - smoothstep(0.35, 0.55, slope)));
      col.set([tmp.r, tmp.g, tmp.b], k * 3);
    }
    const idx = new Uint32Array(seg * seg * 6);
    let p = 0;
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i, d = j * n + i + 1, b = (j + 1) * n + i, c = (j + 1) * n + i + 1;
      // matches TerrainData.height(): triangles (a,b,d) and (b,c,d)
      idx.set([a, b, d, b, c, d], p); p += 6;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.group.add(this.terrain);
  }

  buildRoad(pts) {
    const verts = [];
    const W = 4;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az), steps = Math.ceil(L / 12);
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps, t1 = (s + 1) / steps;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        const q = (x, z, o) => [x + nx * o, this.T.height(x + nx * o, z + nz * o) + 0.25, z + nz * o];
        const A = q(x0, z0, -W), B = q(x0, z0, W), C = q(x1, z1, -W), D = q(x1, z1, W);
        verts.push(...A, ...C, ...B, ...B, ...C, ...D);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x7c6e58, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.receiveShadow = true; this.group.add(m);
  }

  buildTrees() {
    const count = this.quality === 'low' ? 2500 : this.quality === 'medium' ? 6000 : 11000;
    const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5); trunk.translate(0, 1.5, 0);
    const crown = new THREE.ConeGeometry(2.4, 9, 7); crown.translate(0, 7, 0);
    const mTrunk = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 });
    const mCrown = new THREE.MeshStandardMaterial({ color: 0x2d4a2a, roughness: 0.95 });
    const it = new THREE.InstancedMesh(trunk, mTrunk, count), ic = new THREE.InstancedMesh(crown, mCrown, count);
    ic.castShadow = this.quality === 'high';
    const r = mulberry32(31); const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const s = new THREE.Vector3(); const p = new THREE.Vector3();
    let k = 0, tries = 0;
    const clear = Object.values(SITES);
    while (k < count && tries < count * 8) {
      tries++;
      const x = (r() - 0.5) * MAP.size * 0.85, z = (r() - 0.5) * MAP.size * 0.85;
      const h = this.T.height(x, z), n = this.T.normal(x, z);
      if (h > 2150 || n.y < 0.82) continue;
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 60)) continue;
      const cluster = Math.sin(x * 0.004) * Math.cos(z * 0.0035) + Math.sin((x + z) * 0.0021);
      if (cluster < 0.2 && r() > 0.25) continue;
      const sc = 0.7 + r() * 0.8;
      p.set(x, h - 0.3, z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28); s.set(sc, sc * (0.85 + r() * 0.4), sc);
      m.compose(p, q, s); it.setMatrixAt(k, m); ic.setMatrixAt(k, m); k++;
    }
    it.count = ic.count = k;
    this.group.add(it, ic);
  }

  buildPad(site, isBase) {
    const g = new THREE.Group(); g.position.set(site.x, site.h, site.z); this.group.add(g);
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = '#5d5a52'; x.fillRect(0, 0, 256, 256);
    x.strokeStyle = '#e8e2c8'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 100, 0, Math.PI * 2); x.stroke();
    x.fillStyle = '#e8e2c8'; x.font = 'bold 150px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('H', 128, 136);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4 }));
    pad.rotation.x = -Math.PI / 2; pad.position.y = 0.06; pad.receiveShadow = true; g.add(pad);
    const box = (w, h, d, px, pz, col) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 }));
      m.position.set(px, h / 2, pz); m.castShadow = true; m.receiveShadow = true; g.add(m);
      this.colliders.push({ min: { x: site.x + px - w / 2, y: site.h, z: site.z + pz - d / 2 }, max: { x: site.x + px + w / 2, y: site.h + h, z: site.z + pz + d / 2 } });
      return m;
    };
    if (isBase) {
      // second pad, hangar, tents, HESCO walls, tower
      box(30, 9, 20, -55, 10, 0x6b6852);
      for (let i = 0; i < 4; i++) box(8, 3.2, 6, 30 + i * 10, -40, 0x7b7456);
      box(5, 12, 5, 45, 30, 0x55554a);
      for (let i = -6; i <= 6; i++) { box(1.5, 2.2, 6, 85, i * 6, 0x9c8e6a); box(6, 2.2, 1.5, i * 6 - 10, 85, 0x9c8e6a); }
      const p2 = pad.clone(); p2.position.x = 32; g.add(p2);
    } else {
      // FARP: fuel bladders + ammo crates
      box(8, 1.2, 4, 22, 0, 0x30352a); box(8, 1.2, 4, 22, 6, 0x30352a);
      for (let i = 0; i < 4; i++) box(1.6, 1, 1.2, -18, -6 + i * 2.5, 0x5a5a3a);
    }
  }

  update(dt, camPos, weather, time) {
    // shadow camera follows the viewer
    this.sun.position.set(camPos.x - 600, camPos.y + 900, camPos.z + 400);
    this.sun.target.position.copy(camPos);
    this.sky.position.copy(camPos);
    if (this.rain.visible) {
      this.rain.position.set(camPos.x, camPos.y, camPos.z);
      this.rain.position.y -= (time * 30) % 20;
    }
    this.clouds.position.x = (time * (weather?.windSpeed || 3) * 0.5) % 2000;
  }
}
