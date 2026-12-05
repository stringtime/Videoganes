'use strict';
/* Arenen: Käfig mit Banden/Zaun/Toren + venue-spezifische Umgebung, Licht und Zuschauer. */
(function (SF) {
  const U = SF.U, F = SF.F, T = SF.Tex, M = SF.Models;
  const V = SF.Venues = {};

  function std(opts) { return new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, opts)); }
  function box(w, h, d, mat, x, y, z, parent, shadow = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  }
  function plane(w, h, mat, parent) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); parent.add(m); return m; }
  function cyl(rt, rb, h, mat, x, y, z, parent, seg = 10) { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }

  /** Käfig: Spielfeld, Banden, Zaun, Tore. */
  function buildCage(g, o) {
    // Boden außen
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), std({ map: o.outerTex }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.01; outer.receiveShadow = true; g.add(outer);
    // Spielfeld
    const ft = T.field(o.field);
    const fm = new THREE.Mesh(new THREE.PlaneGeometry(ft.userData.w, ft.userData.h), std({ map: ft, roughness: 0.85 }));
    fm.rotation.x = -Math.PI / 2; fm.position.y = 0.002; fm.receiveShadow = true; g.add(fm);

    // Banden
    const boardMat = std({ map: T.adBoard(), roughness: 0.6 });
    const boardMat2 = std({ map: T.adBoard(), roughness: 0.6 });
    const capMat = std({ color: o.boardTrim || '#2a2d33', roughness: 0.5, metalness: 0.4 });
    const th = 0.16, BH = F.BOARD;
    const sideLen = F.HL * 2 + th * 2;
    for (const s of [-1, 1]) {
      const b = box(sideLen, BH, th, s < 0 ? boardMat : boardMat2, 0, BH / 2, s * (F.HW + th / 2), g);
      box(sideLen, 0.08, th + 0.08, capMat, 0, BH + 0.04, s * (F.HW + th / 2), g, false);
      b.userData.board = true;
    }
    const endLen = F.HW - F.GW / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const zc = sz * (F.GW / 2 + endLen / 2);
      const b = box(th, BH, endLen, boardMat, sx * (F.HL + th / 2), BH / 2, zc, g);
      b.material = std({ map: T.adBoard(), roughness: 0.6 });
      box(th + 0.08, 0.08, endLen, capMat, sx * (F.HL + th / 2), BH + 0.04, zc, g, false);
    }

    // Zaun
    const fenceTex = T.fence();
    const fenceH = F.FENCE - BH;
    const mkFence = (len, h) => {
      const t = fenceTex.clone(); t.needsUpdate = true; t.repeat.set(len / 0.55, h / 0.55);
      return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.6, color: o.fenceColor || '#ffffff' });
    };
    // Zaun nur auf der Längsseite gegenüber der Kamera (sonst verdeckt er das Spiel)
    { const p = plane(sideLen, fenceH, mkFence(sideLen, fenceH), g); p.position.set(0, BH + fenceH / 2, -(F.HW + 0.1)); }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const p = plane(endLen, fenceH, mkFence(endLen, fenceH), g); p.rotation.y = Math.PI / 2;
        p.position.set(sx * (F.HL + 0.1), BH + fenceH / 2, sz * (F.GW / 2 + endLen / 2));
      }
      const hTop = F.FENCE - F.GH - 0.15;
      const p = plane(F.GW, hTop, mkFence(F.GW, hTop), g); p.rotation.y = Math.PI / 2; p.position.set(sx * (F.HL + 0.1 + F.GD), F.GH + 0.15 + hTop / 2, 0);
      // Seitliche Zaunteile über der Torbox
      for (const sz of [-1, 1]) { const q = plane(F.GD, hTop, mkFence(F.GD, hTop), g); q.position.set(sx * (F.HL + F.GD / 2), F.GH + 0.15 + hTop / 2, sz * F.GW / 2); }
      const top = plane(F.GD, F.GW, mkFence(F.GD, F.GW), g); top.rotation.x = Math.PI / 2; top.position.set(sx * (F.HL + F.GD / 2), F.GH + 0.15, 0);
    }
    // Pfosten + Handlauf
    const postMat = std({ color: o.postColor || '#3b4048', roughness: 0.4, metalness: 0.7 });
    for (let x = -F.HL; x <= F.HL + 0.01; x += F.HL / 4) cyl(0.06, 0.06, F.FENCE, postMat, x, F.FENCE / 2, -(F.HW + 0.18), g, 8);
    for (const sx of [-1, 1]) for (const z of [-F.HW, -F.HW / 2 - F.GW / 4, F.HW / 2 + F.GW / 4]) cyl(0.06, 0.06, F.FENCE, postMat, sx * (F.HL + 0.18), F.FENCE / 2, z, g, 8);
    for (const sx of [-1, 1]) cyl(0.06, 0.06, F.BOARD + 0.4, postMat, sx * (F.HL + 0.18), (F.BOARD + 0.4) / 2, F.HW + 0.1, g, 8);
    { const r = cyl(0.05, 0.05, sideLen, postMat, 0, F.FENCE, -(F.HW + 0.18), g, 8); r.rotation.z = Math.PI / 2; }
    for (const sx of [-1, 1]) { const r = cyl(0.05, 0.05, F.HW * 2, postMat, sx * (F.HL + 0.18), F.FENCE, 0, g, 8); r.rotation.x = Math.PI / 2; r.scale.y = 0.75; r.position.z = -F.HW * 0.25; }

    // Tore
    const goalMat = std({ color: '#f5f5f5', roughness: 0.35, metalness: 0.3 });
    const netTex = T.net();
    for (const sx of [-1, 1]) {
      const gx = sx * F.HL;
      for (const sz of [-1, 1]) cyl(0.065, 0.065, F.GH, goalMat, gx, F.GH / 2, sz * F.GW / 2, g, 12);
      const bar = cyl(0.065, 0.065, F.GW + 0.13, goalMat, gx, F.GH, 0, g, 12); bar.rotation.x = Math.PI / 2;
      // hinterer Rahmen
      for (const sz of [-1, 1]) cyl(0.04, 0.04, F.GH, goalMat, gx + sx * F.GD, F.GH / 2, sz * F.GW / 2, g, 8);
      const nb = (w, h, rx, ry, x, y, z) => {
        const t = netTex.clone(); t.needsUpdate = true; t.repeat.set(w / 0.14, h / 0.14);
        const p = plane(w, h, new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false, opacity: 0.85 }), g);
        p.rotation.set(rx, ry, 0); p.position.set(x, y, z); return p;
      };
      nb(F.GW, F.GH, 0, Math.PI / 2, gx + sx * F.GD, F.GH / 2, 0);
      for (const sz of [-1, 1]) nb(F.GD, F.GH, 0, 0, gx + sx * F.GD / 2, F.GH / 2, sz * F.GW / 2);
      nb(F.GD, F.GW, Math.PI / 2, 0, gx + sx * F.GD / 2, F.GH, 0);
      // Boden in der Torbox
      const gb = new THREE.Mesh(new THREE.PlaneGeometry(F.GD, F.GW), std({ color: o.goalFloor || '#2b2d31' }));
      gb.rotation.x = -Math.PI / 2; gb.position.set(gx + sx * F.GD / 2, 0.003, 0); gb.receiveShadow = true; g.add(gb);
    }
  }

  function addCrowd(g, spots, excite) {
    const fans = [];
    const texs = []; for (let i = 0; i < 10; i++) texs.push(T.fan(i + 1));
    spots.forEach((s, i) => {
      const mat = new THREE.SpriteMaterial({ map: texs[i % texs.length], transparent: true, alphaTest: 0.3, fog: true });
      const sp = new THREE.Sprite(mat);
      const sc = (s.s || 1) * U.rand(0.85, 1.05);
      sp.scale.set(0.95 * sc, 1.9 * sc, 1);
      sp.position.set(s.x, s.y + 0.95 * sc, s.z);
      sp.userData = { base: s.y + 0.95 * sc, ph: Math.random() * 6.28, sp: U.rand(5, 9) };
      g.add(sp); fans.push(sp);
    });
    return function update(dt, t, ex) {
      for (const f of fans) {
        const d = f.userData;
        const amp = 0.04 + ex * 0.45;
        f.position.y = d.base + Math.abs(Math.sin(t * d.sp * (0.4 + ex) + d.ph)) * amp;
      }
    };
  }
  function crowdLine(arr, x0, x1, z, y, step = 0.9, jitter = 0.3, s = 1) {
    for (let x = x0; x <= x1; x += step * U.rand(0.8, 1.4)) if (Math.random() < 0.85) arr.push({ x: x + U.rand(-jitter, jitter), y, z: z + U.rand(-jitter, jitter), s });
  }
  function crowdLineZ(arr, z0, z1, x, y, step = 0.9, jitter = 0.3, s = 1) {
    for (let z = z0; z <= z1; z += step * U.rand(0.8, 1.4)) if (Math.random() < 0.85) arr.push({ x: x + U.rand(-jitter, jitter), y, z, s });
  }

  function graffitiOn(g, w, h, x, y, z, ry, word) {
    const p = plane(w, h, new THREE.MeshStandardMaterial({ map: T.graffiti(word), transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }), g);
    p.position.set(x, y, z); p.rotation.y = ry; p.receiveShadow = true; return p;
  }

  function building(g, w, h, d, x, z, fac, roof) {
    const mats = [fac, fac, std({ color: roof || '#3a3a3a' }), fac, fac, fac];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    m.position.set(x, h / 2, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
  }
  function facadeMat(o, w, h) {
    const f = T.facade(Object.assign({}, o, { rep: [Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(h / 6))] }));
    const m = std({ map: f.map, emissiveMap: f.emissive, emissive: new THREE.Color(o.emissive || '#000000'), emissiveIntensity: o.emissiveIntensity || 1 });
    return m;
  }
  function sky(g, stops, stars, fogColor) {
    const t = T.sky(stops, stars);
    const s = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false }));
    s.renderOrder = -10; g.add(s);
  }
  function lamp(g, x, z, h, color, intensity, withLight = true) {
    const poleMat = std({ color: '#2b2f36', metalness: 0.7, roughness: 0.4 });
    cyl(0.08, 0.12, h, poleMat, x, h / 2, z, g, 8);
    const head = box(0.9, 0.25, 0.5, std({ color: '#1d2026', emissive: new THREE.Color(color), emissiveIntensity: 2.5 }), x, h, z, g, false);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow('rgba(255,240,200,1)'), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8 }));
    glow.scale.set(5, 5, 1); glow.position.set(x, h - 0.1, z); g.add(glow);
    if (withLight) { const l = new THREE.PointLight(color, intensity, 40, 1.6); l.position.set(x, h - 0.6, z); g.add(l); }
    return head;
  }
  function tree(g, x, z, s = 1) {
    cyl(0.15 * s, 0.22 * s, 2.4 * s, M.toon('#5b3a24'), x, 1.2 * s, z, g, 8);
    const c = U.pick(['#3f7d3a', '#4f8f3a', '#2f6b3a']);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(U.rand(1.0, 1.5) * s, 0), M.toon(c));
      m.position.set(x + U.rand(-0.8, 0.8) * s, (2.6 + U.rand(0, 1.4)) * s, z + U.rand(-0.8, 0.8) * s); m.castShadow = true; g.add(m);
    }
  }

  function lights(scene, g, o) {
    const hemi = new THREE.HemisphereLight(o.hemiSky, o.hemiGround, o.hemiI);
    g.add(hemi);
    const amb = new THREE.AmbientLight(o.amb || '#ffffff', o.ambI || 0.15); g.add(amb);
    const sun = new THREE.DirectionalLight(o.sunColor, o.sunI);
    sun.position.set(o.sunPos[0], o.sunPos[1], o.sunPos[2]);
    sun.castShadow = true;
    const ss = (SF.App && SF.App.shadowSize) || 2048; sun.shadow.mapSize.set(ss, ss);
    const sc = sun.shadow.camera; sc.left = -28; sc.right = 28; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    sun.target.position.set(0, 0, 0); g.add(sun); g.add(sun.target);
    scene.fog = new THREE.Fog(o.fog, o.fogNear, o.fogFar);
    scene.background = new THREE.Color(o.fog);
    return sun;
  }

  // ---------------- Hinterhof ----------------
  V.hof = function (scene) {
    const g = new THREE.Group();
    sky(g, [[0, '#2b4c7e'], [0.35, '#6f8fc1'], [0.48, '#f7b267'], [0.52, '#f4845f'], [1, '#3a2a2a']], false);
    const sun = lights(scene, g, { hemiSky: '#a9c6ff', hemiGround: '#6b4f3a', hemiI: 1.25, sunColor: '#ffd29a', sunI: 2.8, sunPos: [-30, 26, -22], fog: '#c79a7a', fogNear: 60, fogFar: 190, amb: '#ffe2c8', ambI: 0.25 });
    buildCage(g, {
      outerTex: T.asphalt('#45474c', [40, 40]),
      field: { ground: '#4a4c52', line: '#f2efe6', accent: '#ffd166', speck: ['#000', '#888', '#bbb', '#333'] },
      fenceColor: '#e6e9ee',
    });
    const spots = [];
    // Häuserblöcke
    const brick = (w, h, c) => facadeMat({ brick: true, wall: c, cols: 4, rows: 4, frame: '#e9e1d0', lit: 0.15 }, w, h);
    building(g, 16, 18, 10, -18, -26, brick(16, 18, '#8e3b2c'), '#2b2b2b');
    building(g, 12, 24, 10, -3, -27, facadeMat({ wall: '#d9c7a8', cols: 3, rows: 5, frame: '#5a4636', lit: 0.1 }, 12, 24), '#333');
    building(g, 18, 15, 10, 13, -26, brick(18, 15, '#7a3e2a'), '#2a2a2a');
    building(g, 14, 20, 10, 30, -24, facadeMat({ wall: '#b6c4c9', cols: 4, rows: 5, frame: '#2a3940', lit: 0.1 }, 14, 20), '#333');
    building(g, 10, 16, 18, -34, -6, brick(10, 16, '#934a35'), '#2b2b2b');
    building(g, 10, 13, 18, 34, 6, facadeMat({ wall: '#e3b77a', cols: 3, rows: 3, frame: '#4c3a2a', lit: 0.1 }, 10, 13), '#333');
    building(g, 24, 9, 8, 0, 36, brick(24, 9, '#8a4030'), '#222');
    // Mauer hinter der Längsseite mit Graffiti
    const wallMat = std({ map: T.concrete('#9a958c', [8, 1], false) });
    box(44, 3.2, 0.5, wallMat, 0, 1.6, -F.HW - 4.2, g);
    graffitiOn(g, 9, 4.2, -12, 1.8, -F.HW - 3.94, 0);
    graffitiOn(g, 10, 4.6, 0, 1.8, -F.HW - 3.94, 0, 'STREET');
    graffitiOn(g, 9, 4.2, 12, 1.8, -F.HW - 3.94, 0);
    graffitiOn(g, 12, 6, -18, 8, -20.94, 0, 'PANNA');
    graffitiOn(g, 9, 5, 13, 6, -20.94, 0);
    graffitiOn(g, 10, 5, -28.94, 6, -6, Math.PI / 2, 'KIEZ');
    // Feuertreppe
    const metal = std({ color: '#2b2f36', metalness: 0.6, roughness: 0.5 });
    for (let i = 0; i < 4; i++) { box(5, 0.12, 1.4, metal, -18, 4 + i * 3.6, -20.3, g); box(5, 0.9, 0.05, metal, -18, 4.5 + i * 3.6, -19.6, g, false); }
    // Basketballkorb
    cyl(0.1, 0.1, 4, metal, 23.5, 2, -9, g);
    box(1.8, 1.1, 0.08, std({ color: '#f5f5f5' }), 23.2, 3.9, -9, g).rotation.y = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.02, 6, 16), std({ color: '#ff5722' })); rim.rotation.x = Math.PI / 2; rim.position.set(22.9, 3.5, -9); g.add(rim);
    // Container / Mülltonnen / Reifen / Bank
    box(1.8, 1.3, 1.1, std({ color: '#2f6b3a', roughness: 0.6 }), -24, 0.65, 9, g);
    box(1.8, 1.3, 1.1, std({ color: '#2a4c7a', roughness: 0.6 }), -24, 0.65, 11, g);
    for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.14, 8, 16), M.toon('#1a1a1a')); t.rotation.x = Math.PI / 2; t.position.set(24, 0.14 + i * 0.27, 10); t.castShadow = true; g.add(t); }
    for (const x of [-10, 4]) { box(4, 0.1, 0.6, std({ color: '#8a5a33' }), x, 0.5, F.HW + 2.2, g); box(0.1, 0.5, 0.5, metal, x - 1.8, 0.25, F.HW + 2.2, g); box(0.1, 0.5, 0.5, metal, x + 1.8, 0.25, F.HW + 2.2, g); }
    tree(g, -28, 16); tree(g, 27, -16, 1.1); tree(g, -26, -18, 0.9);
    lamp(g, -21, -14, 6.5, '#ffc98a', 30); lamp(g, 21, 14, 6.5, '#ffc98a', 30);
    // Wäscheleine mit bunten Fahnen
    const flagCols = ['#e63946', '#ffd166', '#06d6a0', '#118ab2', '#f15bb5'];
    for (let i = 0; i < 14; i++) { const f = plane(0.6, 0.8, new THREE.MeshBasicMaterial({ color: flagCols[i % 5], side: THREE.DoubleSide }), g); f.position.set(-12 + i * 1.8, 9.2 - Math.sin(i / 13 * Math.PI) * 1.2, -21.5); }
    // Zuschauer
    crowdLine(spots, -F.HL, F.HL, -F.HW - 1.4, 0, 0.85, 0.4);
    crowdLine(spots, -F.HL + 1, F.HL - 1, -F.HW - 2.6, 0.4, 1.0, 0.3);
    crowdLineZ(spots, -F.HW, F.HW, -F.HL - 2.8, 0, 1.0);
    crowdLineZ(spots, -F.HW, F.HW, F.HL + 2.8, 0, 1.0);
    crowdLine(spots, -14, 14, F.HW + 2.6, 0.5, 1.2);
    for (let i = 0; i < 4; i++) crowdLine(spots, -20, -16, -20.5, 4.1 + i * 3.6, 1.2, 0.1, 0.9);
    const crowd = addCrowd(g, spots);
    scene.add(g);
    return { group: g, sun, update: (dt, t, ex) => crowd(dt, t, ex), tint: '#ffb36b' };
  };

  // ---------------- Dach bei Nacht ----------------
  V.dach = function (scene) {
    const g = new THREE.Group();
    sky(g, [[0, '#04060f'], [0.4, '#0d1636'], [0.5, '#2b1e4f'], [0.53, '#6b3b6b'], [1, '#05050a']], true);
    const sun = lights(scene, g, { hemiSky: '#5a6fb3', hemiGround: '#1a1426', hemiI: 0.9, sunColor: '#dfe9ff', sunI: 2.6, sunPos: [10, 30, 18], fog: '#141a33', fogNear: 70, fogFar: 260, amb: '#8090ff', ambI: 0.2 });
    buildCage(g, {
      outerTex: T.concrete('#5b5f66', [26, 26]),
      field: { ground: '#2a2e35', court: '#1f6f8b', court2: '#1b6280', line: '#ffffff', accent: '#00f5d4' },
      fenceColor: '#d4dbe6', boardTrim: '#111', goalFloor: '#1a1d22',
    });
    // Dachkante
    const par = std({ map: T.concrete('#6d7078', [12, 1], false) });
    box(70, 1.2, 0.6, par, 0, 0.6, -F.HW - 8, g); box(70, 1.2, 0.6, par, 0, 0.6, F.HW + 9, g);
    box(0.6, 1.2, 40, par, -F.HL - 10, 0.6, 0, g); box(0.6, 1.2, 40, par, F.HL + 10, 0.6, 0, g);
    // Skyline unten
    const night = [];
    for (let i = 0; i < 4; i++) night.push(facadeMat({ wall: U.pick(['#20242e', '#2a2f3a', '#1a1d26', '#302a36']), cols: 5, rows: 8, frame: '#111', glass: '#0d1118', lit: 0.45, emissive: '#ffffff', emissiveIntensity: 1.6 }, 12, 30));
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, r = U.rand(50, 140);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z > 0 && Math.abs(x) < 50 && r < 70) continue;
      const h = U.rand(10, 60), w = U.rand(8, 18), d = U.rand(8, 18);
      const b = building(g, w, h, d, x, z, night[i % 4], '#111');
      b.position.y = h / 2 - 26;
      b.castShadow = false;
    }
    // Neonschilder
    const neon = (txt, col, x, y, z, ry, w = 10) => {
      const p = plane(w, w / 4, new THREE.MeshBasicMaterial({ map: T.neon(txt, col), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), g);
      p.position.set(x, y, z); p.rotation.y = ry;
      const l = new THREE.PointLight(col, 40, 30, 1.6); l.position.set(x, y - 1, z + (ry === 0 ? 2 : 0)); g.add(l);
      return p;
    };
    // Aufbauten mit Neon
    const bldMat = std({ color: '#262a33' });
    box(14, 10, 6, bldMat, -8, 5, -F.HW - 13, g);
    box(10, 14, 6, bldMat, 12, 7, -F.HW - 13, g);
    neon('STREET', '#ff2a6d', -8, 7.5, -F.HW - 9.95, 0, 11);
    neon('24/7 KIOSK', '#05d9e8', 12, 10, -F.HW - 9.95, 0, 9);
    neon('TOR!', '#f9f871', -F.HL - 9, 5, 0, Math.PI / 2, 6);
    graffitiOn(g, 8, 3.5, -8, 2.4, -F.HW - 9.95, 0);
    graffitiOn(g, 6, 3, 12, 2.8, -F.HW - 9.95, 0);
    // Wassertank
    const wood = M.toon('#6b4a2b');
    cyl(2.2, 2.2, 3.4, wood, 24, 6.4, -18, g, 16);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.4, 16), M.toon('#3a2a1d')); roof.position.set(24, 8.8, -18); g.add(roof);
    for (const [dx, dz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) cyl(0.12, 0.12, 4.7, std({ color: '#222' }), 24 + dx, 2.35, -18 + dz, g, 6);
    // Klimaanlagen
    for (let i = 0; i < 5; i++) box(1.6, 1.1, 1.2, std({ color: '#9aa1aa', metalness: 0.5, roughness: 0.4 }), -26 + i * 2.2, 0.55, 15, g);
    // Flutlichtmasten
    for (const [x, z] of [[-F.HL - 3, -F.HW - 3], [F.HL + 3, -F.HW - 3], [-F.HL - 3, F.HW + 3], [F.HL + 3, F.HW + 3]]) lamp(g, x, z, 11, '#e8f0ff', 60);
    // Antenne mit Blinklicht
    cyl(0.06, 0.1, 9, std({ color: '#444' }), 12, 18.5, -F.HW - 13, g, 6);
    const blink = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow('rgba(255,40,40,1)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    blink.position.set(12, 23, -F.HW - 13); blink.scale.set(2.5, 2.5, 1); g.add(blink);
    const spots = [];
    crowdLine(spots, -F.HL, F.HL, -F.HW - 1.4, 0, 0.9, 0.4);
    crowdLine(spots, -F.HL, F.HL, -F.HW - 2.8, 0.3, 1.1, 0.3);
    crowdLineZ(spots, -F.HW, F.HW, -F.HL - 2.5, 0, 1.0);
    crowdLineZ(spots, -F.HW, F.HW, F.HL + 2.5, 0, 1.0);
    crowdLine(spots, -12, 12, -F.HW - 9.6, 10.2, 1.0, 0.2, 0.9);
    const crowd = addCrowd(g, spots);
    scene.add(g);
    return { group: g, sun, update: (dt, t, ex) => { crowd(dt, t, ex); blink.material.opacity = Math.sin(t * 3) > 0 ? 1 : 0.1; }, tint: '#7a5cff' };
  };

  // ---------------- Hafen ----------------
  V.hafen = function (scene) {
    const g = new THREE.Group();
    sky(g, [[0, '#2a1b4a'], [0.3, '#7b3f6e'], [0.44, '#f26b4f'], [0.5, '#ffc46b'], [0.52, '#f9845b'], [1, '#2a1a2a']], false);
    const sun = lights(scene, g, { hemiSky: '#ffb38a', hemiGround: '#3b2a4a', hemiI: 1.15, sunColor: '#ffb070', sunI: 3.0, sunPos: [6, 16, -40], fog: '#d98a6a', fogNear: 60, fogFar: 230, amb: '#ffc9a8', ambI: 0.2 });
    buildCage(g, {
      outerTex: T.concrete('#7d7a75', [24, 24]),
      field: { ground: '#8b8780', line: '#ff8a3d', accent: '#2563eb', speck: ['#000', '#555', '#bbb'] },
      fenceColor: '#ffe2c8', goalFloor: '#55524d',
    });
    // Sonne + Wasser
    const sunS = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow('rgba(255,220,150,1)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    sunS.position.set(10, 26, -230); sunS.scale.set(120, 120, 1); g.add(sunS);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(600, 300), std({ map: T.water(), roughness: 0.25, metalness: 0.3, color: '#ffffff' }));
    water.rotation.x = -Math.PI / 2; water.position.set(0, -1.5, -190); g.add(water);
    box(120, 2, 1, std({ color: '#555' }), 0, -0.5, -40.5, g);
    // Container
    const cols = ['#c0392b', '#2471a3', '#1e8449', '#d68910', '#7d3c98', '#ba4a00', '#117a65', '#cb4335'];
    const ctex = cols.map((c) => T.container(c));
    const cont = (x, y, z, ry, i) => {
      const m = box(6.1, 2.6, 2.44, std({ map: ctex[i % ctex.length], roughness: 0.7, metalness: 0.3 }), x, y + 1.3, z, g); m.rotation.y = ry; return m;
    };
    let k = 0;
    for (let i = 0; i < 6; i++) { const x = -16 + i * 6.4; const n = U.randi(1, 3); for (let j = 0; j < n; j++) cont(x, j * 2.6, -F.HW - 6, 0, k++); }
    for (let i = 0; i < 4; i++) { const n = U.randi(1, 3); for (let j = 0; j < n; j++) cont(-F.HL - 7, j * 2.6, -9 + i * 6.4, Math.PI / 2, k++); }
    for (let i = 0; i < 4; i++) { const n = U.randi(1, 2); for (let j = 0; j < n; j++) cont(F.HL + 7, j * 2.6, -9 + i * 6.4, Math.PI / 2, k++); }
    graffitiOn(g, 6, 2.4, -9.6, 1.3, -F.HW - 4.75, 0);
    graffitiOn(g, 6, 2.4, 9.6, 1.3, -F.HW - 4.75, 0, 'HAFEN');
    // Kräne
    const craneMat = std({ color: '#e0a526', metalness: 0.5, roughness: 0.5 });
    const crane = (x, z, s) => {
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(0.5, 26 * s, 0.5, craneMat, x + dx, 13 * s, z + dz, g);
      box(7, 0.6, 7, craneMat, x, 26 * s, z, g);
      box(46, 1.2, 1.2, craneMat, x, 27 * s, z - 8, g).rotation.y = Math.PI / 2;
      for (let i = 0; i < 8; i++) { const b = box(0.2, 8.5, 0.2, craneMat, x, 13 * s, z - 3 + i * 0.01, g, false); b.position.y = 3 + i * 3; b.rotation.x = 0.6; }
      box(2.5, 2, 2.5, std({ color: '#333' }), x, 28.5 * s, z, g);
    };
    crane(-26, -34, 1); crane(22, -38, 1.1);
    // Poller, Fässer
    for (let i = 0; i < 6; i++) cyl(0.3, 0.35, 0.7, M.toon('#222'), -25 + i * 10, 0.35, -38, g, 10);
    for (let i = 0; i < 7; i++) cyl(0.32, 0.32, 0.95, std({ color: U.pick(['#1f6aa5', '#b23a1e', '#2f6b3a']), metalness: 0.5, roughness: 0.5 }), 24 + (i % 3) * 0.7, 0.48, 12 + Math.floor(i / 3) * 0.7, g, 12);
    lamp(g, -22, 14, 7, '#ffd29a', 25); lamp(g, 22, -15, 7, '#ffd29a', 25);
    const spots = [];
    crowdLine(spots, -F.HL, F.HL, -F.HW - 1.4, 0, 0.9, 0.4);
    crowdLineZ(spots, -F.HW, F.HW, -F.HL - 2.6, 0, 1.0);
    crowdLineZ(spots, -F.HW, F.HW, F.HL + 2.6, 0, 1.0);
    crowdLine(spots, -16, 16, -F.HW - 6, 2.6 * 1 + 0.02, 1.4, 0.3);
    crowdLine(spots, -12, 12, F.HW + 2.4, 0, 1.1);
    const crowd = addCrowd(g, spots);
    scene.add(g);
    return { group: g, sun, update: (dt, t, ex) => { crowd(dt, t, ex); water.material.map.offset.x = t * 0.004; }, tint: '#ff8a5b' };
  };
})(window.SF);
