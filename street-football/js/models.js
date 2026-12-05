'use strict';
/* Stilisierte Spielerfiguren (Toon-Shading + Konturlinie) mit prozeduraler Animation. */
(function (SF) {
  const U = SF.U;
  const M = SF.Models = {};

  let gradTex = null;
  function gradientMap() {
    if (gradTex) return gradTex;
    const data = new Uint8Array([70, 150, 215, 255]);
    gradTex = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
    gradTex.minFilter = gradTex.magFilter = THREE.NearestFilter;
    gradTex.needsUpdate = true;
    return gradTex;
  }
  const matCache = new Map();
  M.toon = function (color, extra) {
    const key = color + (extra ? JSON.stringify(Object.keys(extra)) : '');
    if (!extra && matCache.has(key)) return matCache.get(key);
    const m = new THREE.MeshToonMaterial(Object.assign({ color: new THREE.Color(color), gradientMap: gradientMap() }, extra || {}));
    if (!extra) matCache.set(key, m);
    return m;
  };
  M.clearCache = function () { matCache.forEach((m) => m.dispose()); matCache.clear(); outlineCache.forEach((m) => m.dispose()); outlineCache.clear(); };

  // Konturlinie: Rückseite entlang der Normalen aufgebläht (Inverted Hull).
  const outlineCache = new Map();
  function outlineMat(th) {
    if (outlineCache.has(th)) return outlineCache.get(th);
    const m = new THREE.ShaderMaterial({
      uniforms: { thickness: { value: th }, color: { value: new THREE.Color('#141018') } },
      vertexShader: 'uniform float thickness; void main(){ vec3 p = position + normal * thickness; gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }',
      fragmentShader: 'uniform vec3 color; void main(){ gl_FragColor = vec4(color,1.0); }',
      side: THREE.BackSide,
    });
    outlineCache.set(th, m);
    return m;
  }
  M.outline = function (mesh, th = 0.018) {
    const o = new THREE.Mesh(mesh.geometry, outlineMat(th));
    o.raycast = () => {};
    o.castShadow = false; o.receiveShadow = false;
    mesh.add(o);
    return o;
  };

  const GEO = {};
  function geo(key, make) { return GEO[key] || (GEO[key] = make()); }
  const cap = (r, l) => geo(`cap${r}_${l}`, () => new THREE.CapsuleGeometry(r, l, 6, 12));
  const sph = (r, ws = 16, hs = 12) => geo(`sph${r}_${ws}`, () => new THREE.SphereGeometry(r, ws, hs));

  function part(g, color, parent, x, y, z, ol = 0.016) {
    const m = new THREE.Mesh(g, typeof color === 'string' ? M.toon(color) : color);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    if (ol) M.outline(m, ol);
    return m;
  }
  function grp(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

  /**
   * Baut einen Spieler. Vorwärts = +z (lokal), Links = +x.
   * opts: { look, kit:{shirt, shorts, socks, shoes, trim}, num, keeper }
   */
  M.buildPlayer = function (opts) {
    const L = opts.look, K = opts.kit;
    const root = new THREE.Group();
    const scale = L.height;
    const inner = grp(root, 0, 0, 0);
    inner.scale.set(scale * (0.96 + (L.build - 1) * 0.4), scale, scale * (0.96 + (L.build - 1) * 0.4));
    const HIP = 0.92;
    const body = grp(inner, 0, HIP, 0);
    const hips = grp(body, 0, 0, 0);
    // Hose
    const shorts = part(cap(0.165, 0.1), K.shorts, hips, 0, -0.04, 0, 0.016);
    shorts.scale.set(1.12, 1, 0.85);
    const legs = {};
    for (const side of [1, -1]) {
      const leg = grp(hips, side * 0.1, -0.06, 0);
      part(cap(0.07, 0.22), K.shorts, leg, 0, -0.12, 0, 0.014).scale.set(1.25, 0.75, 1.25);
      part(cap(0.068, 0.26), L.skin, leg, 0, -0.24, 0, 0.014);
      const knee = grp(leg, 0, -0.42, 0);
      part(cap(0.062, 0.28), K.socks, knee, 0, -0.2, 0, 0.014);
      const foot = grp(knee, 0, -0.41, 0);
      const shoe = part(sph(0.08), K.shoes, foot, 0, -0.02, 0.06, 0.014);
      shoe.scale.set(0.95, 0.65, 1.75);
      legs[side] = { leg, knee, foot };
    }
    // Oberkörper
    const torso = grp(hips, 0, 0.03, 0);
    const chest = part(cap(0.2, 0.26), K.shirt, torso, 0, 0.3, 0, 0.018);
    chest.scale.set(1.18 * L.build, 1, 0.78);
    // Bauchstreifen / Trikot-Akzent
    const trim = new THREE.Mesh(geo('trim', () => new THREE.TorusGeometry(0.2, 0.025, 6, 20)), M.toon(K.trim));
    trim.rotation.x = Math.PI / 2; trim.position.y = 0.12; trim.scale.set(1.18 * L.build, 0.78, 1); torso.add(trim);
    // Rückennummer
    const numMat = new THREE.MeshBasicMaterial({ map: SF.Tex.number(opts.num, K.numColor || '#fff', '#141018'), transparent: true, depthWrite: false });
    const numPlane = new THREE.Mesh(geo('numPlane', () => new THREE.PlaneGeometry(0.26, 0.26)), numMat);
    numPlane.position.set(0, 0.33, -0.165); numPlane.rotation.y = Math.PI; torso.add(numPlane);
    const numFront = new THREE.Mesh(numPlane.geometry, numMat);
    numFront.position.set(0.08, 0.42, 0.163); numFront.scale.setScalar(0.42); torso.add(numFront);
    // Hals + Kopf
    part(geo('neck', () => new THREE.CylinderGeometry(0.06, 0.07, 0.12, 10)), L.skin, torso, 0, 0.6, 0, 0.012);
    const head = grp(torso, 0, 0.64, 0.01);
    const skull = part(sph(0.17, 20, 16), L.skin, head, 0, 0.15, 0, 0.018);
    skull.scale.set(0.95, 1.05, 1);
    // Ohren, Nase
    for (const s of [1, -1]) part(sph(0.035, 8, 6), L.skin, head, s * 0.16, 0.13, 0, 0.01);
    part(sph(0.03, 8, 6), L.skin, head, 0, 0.12, 0.17, 0.008).scale.set(1, 1.2, 1);
    // Augen + Brauen
    const eyeMat = M.toon('#121212');
    for (const s of [1, -1]) {
      const white = part(sph(0.038, 10, 8), '#fafafa', head, s * 0.065, 0.17, 0.135, 0);
      white.scale.set(1, 1.15, 0.6);
      part(sph(0.021, 8, 6), eyeMat, head, s * 0.063, 0.168, 0.158, 0);
      const brow = part(geo('brow', () => new THREE.BoxGeometry(0.07, 0.018, 0.02)), L.hairColor, head, s * 0.066, 0.225, 0.152, 0);
      brow.rotation.z = s * -0.12;
    }
    if (L.beard) {
      const beard = part(sph(0.155, 14, 10), L.hairColor, head, 0, 0.09, 0.02, 0.012);
      beard.scale.set(0.98, 0.7, 1.0);
      // Mund freilassen: Hautkugel vorne
      part(sph(0.05, 10, 8), L.skin, head, 0, 0.08, 0.135, 0).scale.set(1.3, 0.7, 0.8);
    }
    buildHair(head, L, K);
    if (L.headband && L.hair !== 'cap') {
      const hb = new THREE.Mesh(geo('hb', () => new THREE.TorusGeometry(0.168, 0.024, 6, 20)), M.toon(K.trim));
      hb.rotation.x = Math.PI / 2 - 0.15; hb.position.y = 0.24; head.add(hb);
    }
    // Arme
    const arms = {};
    for (const side of [1, -1]) {
      const arm = grp(torso, side * 0.27 * L.build, 0.5, 0);
      if (L.sleeves === 'short' || opts.keeper) part(cap(0.068, 0.1), K.shirt, arm, 0, -0.07, 0, 0.014);
      part(cap(0.052, 0.18), opts.keeper ? K.shirt : L.skin, arm, 0, -0.15, 0, 0.013);
      const elbow = grp(arm, 0, -0.29, 0);
      part(cap(0.047, 0.16), opts.keeper ? K.shirt : L.skin, elbow, 0, -0.12, 0, 0.013);
      const hand = part(sph(opts.keeper ? 0.075 : 0.055, 10, 8), opts.keeper ? K.gloves : L.skin, elbow, 0, -0.27, 0, 0.012);
      if (opts.keeper) hand.scale.set(1, 1.2, 0.8);
      arms[side] = { arm, elbow };
    }
    root.traverse((o) => { if (o.isMesh && o.material && !(o.material instanceof THREE.ShaderMaterial)) o.castShadow = true; });
    return { root, inner, body, hips, torso, head, legs, arms, HIP, numMat };
  };

  function buildHair(head, L, K) {
    const c = L.hairColor;
    const capG = geo('hairCap', () => new THREE.SphereGeometry(0.178, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55));
    switch (L.hair) {
      case 'buzz': { const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25; break; }
      case 'afro': { const a = part(sph(0.25, 16, 12), c, head, 0, 0.27, -0.04, 0.018); a.scale.set(1, 0.9, 1); break; }
      case 'curly': {
        const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25;
        for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; part(sph(0.06, 8, 6), c, head, Math.cos(a) * 0.12, 0.3 + Math.sin(i) * 0.02, Math.sin(a) * 0.12 - 0.02, 0.01); }
        break;
      }
      case 'mohawk': {
        const h = part(capG, '#2a2a2a', head, 0, 0.16, -0.01, 0); h.rotation.x = -0.25; h.material = M.toon(L.skin); h.scale.setScalar(0.99);
        for (let i = 0; i < 5; i++) { const s = part(geo('mh', () => new THREE.ConeGeometry(0.04, 0.16, 6)), c, head, 0, 0.32 - Math.abs(i - 1.5) * 0.02, 0.1 - i * 0.065, 0.01); s.rotation.x = -0.4 + i * 0.25; }
        break;
      }
      case 'ponytail': {
        const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25;
        const p = part(cap(0.05, 0.18), c, head, 0, 0.1, -0.2, 0.012); p.rotation.x = 0.6;
        break;
      }
      case 'bun': {
        const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25;
        part(sph(0.08, 10, 8), c, head, 0, 0.34, -0.06, 0.012);
        break;
      }
      case 'dreads': {
        const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25;
        for (let i = 0; i < 9; i++) { const a = Math.PI * 0.15 + i / 8 * Math.PI * 0.7; const d = part(cap(0.025, 0.2), c, head, Math.cos(a) * 0.16, 0.05, -Math.sin(a) * 0.14, 0.008); d.rotation.x = 0.25; d.rotation.z = Math.cos(a) * 0.3; }
        break;
      }
      case 'cap': {
        const capc = K.trim;
        const h = part(capG, capc, head, 0, 0.17, 0, 0.014); h.rotation.x = -0.15; h.scale.set(1.04, 1.04, 1.04);
        const brim = part(geo('brim', () => new THREE.CylinderGeometry(0.15, 0.15, 0.02, 16, 1, false, -Math.PI / 2, Math.PI)), capc, head, 0, 0.21, 0.08, 0.01);
        brim.scale.set(1, 1, 1.2); brim.rotation.x = 0.12;
        if (Math.random() < 0.5) { head.children[head.children.length - 1].rotation.y = Math.PI; head.children[head.children.length - 1].position.z = -0.08; }
        break;
      }
      case 'band': {
        const h = part(capG, c, head, 0, 0.16, -0.01, 0.01); h.rotation.x = -0.25; h.scale.set(1.05, 1.15, 1.05);
        break;
      }
      default: break; // bald
    }
  }

  // -------- Ball --------
  M.buildBall = function () {
    const m = new THREE.Mesh(new THREE.SphereGeometry(SF.BALL_R, 24, 16), new THREE.MeshToonMaterial({ map: SF.Tex.ball(), gradientMap: gradientMap() }));
    m.castShadow = true;
    M.outline(m, 0.012);
    return m;
  };

  // -------- Posen / Animation --------
  // Pose = { kind, u (0..1), phase, speed (0..1), sgn }. Rein deterministisch -> Wiederholungen möglich.
  const KINDS = ['run', 'kick', 'pass', 'stepover', 'dragback', 'roulette', 'elastico', 'rainbow', 'panna', 'flickup', 'juggle', 'atw', 'volley', 'bicycle',
    'tackle', 'slide', 'stumble', 'fall', 'dive', 'gkready', 'hold', 'throw', 'celebrate', 'sad', 'spin', 'header', 'chest'];
  M.KINDS = KINDS;
  M.kindIndex = Object.fromEntries(KINDS.map((k, i) => [k, i]));

  function reset(m) {
    m.body.position.set(0, m.HIP, 0); m.body.rotation.set(0, 0, 0);
    m.hips.rotation.set(0, 0, 0); m.torso.rotation.set(0, 0, 0); m.head.rotation.set(0, 0, 0);
    for (const s of [1, -1]) {
      m.legs[s].leg.rotation.set(0, 0, 0); m.legs[s].knee.rotation.set(0, 0, 0); m.legs[s].foot.rotation.set(0, 0, 0);
      m.arms[s].arm.rotation.set(0, 0, 0); m.arms[s].elbow.rotation.set(0, 0, 0);
    }
  }

  M.applyPose = function (m, P) {
    reset(m);
    const s = P.speed, ph = P.phase, u = P.u, sg = P.sgn || 1;
    const L = m.legs, A = m.arms;
    // Grundbewegung: Laufen / Stehen
    const sw = Math.sin(ph);
    L[1].leg.rotation.x = -sw * 0.9 * s; L[-1].leg.rotation.x = sw * 0.9 * s;
    L[1].knee.rotation.x = s * (0.25 + 1.0 * Math.max(0, Math.sin(ph + 1.9)));
    L[-1].knee.rotation.x = s * (0.25 + 1.0 * Math.max(0, Math.sin(ph + 1.9 + Math.PI)));
    A[1].arm.rotation.x = sw * 0.75 * s; A[-1].arm.rotation.x = -sw * 0.75 * s;
    A[1].elbow.rotation.x = -0.4 - 0.6 * s; A[-1].elbow.rotation.x = -0.4 - 0.6 * s;
    A[1].arm.rotation.z = 0.12; A[-1].arm.rotation.z = -0.12;
    m.torso.rotation.x = 0.14 * s + (1 - s) * Math.sin(ph * 0.5) * 0.02;
    m.body.position.y = m.HIP + Math.abs(Math.cos(ph)) * 0.06 * s - 0.03 * s + (1 - s) * Math.sin(ph) * 0.01;
    m.torso.rotation.y = -sw * 0.12 * s;
    if (s < 0.15) { L[1].leg.rotation.z = 0.06; L[-1].leg.rotation.z = -0.06; }

    const k = P.kind;
    if (k === 'run') return;
    // Kick-Bein: rechtes Bein (lokal -x)
    const R = L[-1], Lf = L[1];
    switch (k) {
      case 'kick': case 'pass': case 'volley': {
        const amp = k === 'pass' ? 0.6 : 1;
        let th, kn;
        if (u < 0.35) { const t = u / 0.35; th = U.lerp(0, 0.9, t) * amp; kn = U.lerp(0.2, 1.4, t) * amp; }
        else if (u < 0.55) { const t = (u - 0.35) / 0.2; th = U.lerp(0.9, -1.4, t) * amp; kn = U.lerp(1.4, 0.05, t) * amp; }
        else { const t = (u - 0.55) / 0.45; th = U.lerp(-1.4, -0.2, U.smooth(t)) * amp; kn = 0.1 + t * 0.2; }
        R.leg.rotation.x = th - (k === 'volley' ? 0.5 : 0); R.knee.rotation.x = kn;
        Lf.leg.rotation.x = 0.15; Lf.knee.rotation.x = 0.25;
        A[1].arm.rotation.z = 0.9 * amp; A[-1].arm.rotation.z = -0.5 * amp; A[1].arm.rotation.x = -0.4;
        m.torso.rotation.y = U.lerp(0.25, -0.35, U.smooth(u * 1.6)) * amp;
        m.torso.rotation.x = 0.1 + (k === 'volley' ? -0.25 : 0);
        if (k === 'volley') { m.body.rotation.z = -0.45 * U.bump(u); m.body.position.y += 0.15 * U.bump(u); }
        break;
      }
      case 'stepover': {
        const t = u * 2, leg = t < 1 ? R : Lf, sd = t < 1 ? -1 : 1, lt = t % 1;
        leg.leg.rotation.x = -0.6 * U.bump(lt); leg.knee.rotation.x = 0.9 * U.bump(lt);
        leg.leg.rotation.z = sd * 0.55 * Math.sin(lt * Math.PI * 2) * -1;
        m.torso.rotation.z = Math.sin(u * Math.PI * 2) * 0.22; m.body.position.x = Math.sin(u * Math.PI * 2) * 0.12;
        A[1].arm.rotation.z = 0.6; A[-1].arm.rotation.z = -0.6;
        break;
      }
      case 'dragback': {
        R.leg.rotation.x = U.lerp(-0.6, 0.35, U.smooth(u)); R.knee.rotation.x = 0.5;
        m.torso.rotation.x = -0.15; A[1].arm.rotation.z = 0.7; A[-1].arm.rotation.z = -0.7;
        break;
      }
      case 'roulette': case 'spin': {
        R.leg.rotation.x = -0.3 * Math.sin(u * Math.PI * 4); Lf.leg.rotation.x = 0.3 * Math.sin(u * Math.PI * 4);
        R.knee.rotation.x = 0.5; Lf.knee.rotation.x = 0.5;
        A[1].arm.rotation.z = 0.9; A[-1].arm.rotation.z = -0.9; m.torso.rotation.x = 0.1;
        m.body.position.y -= 0.05;
        break;
      }
      case 'elastico': {
        R.leg.rotation.z = sg * 0.5 * Math.sin(u * Math.PI * 2); R.leg.rotation.x = -0.4; R.knee.rotation.x = 0.4;
        m.torso.rotation.z = -sg * 0.25 * Math.sin(u * Math.PI * 2); A[1].arm.rotation.z = 0.8; A[-1].arm.rotation.z = -0.8;
        break;
      }
      case 'rainbow': {
        if (u < 0.3) { R.leg.rotation.x = U.lerp(0, 0.3, u / 0.3); R.knee.rotation.x = U.lerp(0, 2.2, u / 0.3); }
        else { const t = (u - 0.3) / 0.7; R.leg.rotation.x = U.lerp(0.3, -0.1, t); R.knee.rotation.x = U.lerp(2.2, 0.3, t); }
        m.torso.rotation.x = 0.35 * U.bump(u * 1.4); A[1].arm.rotation.x = 0.6; A[-1].arm.rotation.x = 0.6; A[1].arm.rotation.z = 0.5; A[-1].arm.rotation.z = -0.5;
        break;
      }
      case 'panna': {
        m.body.position.y += 0.08 * U.bump(u * 2 % 1);
        Lf.leg.rotation.z = 0.35 * U.bump(u); R.leg.rotation.z = -0.35 * U.bump(u);
        R.leg.rotation.x = -0.5 * U.bump(u * 2.5); R.knee.rotation.x = 0.4;
        A[1].arm.rotation.z = 1.0; A[-1].arm.rotation.z = -1.0;
        break;
      }
      case 'flickup': {
        R.leg.rotation.x = -0.9 * U.bump(u); R.knee.rotation.x = 0.4 + 0.4 * U.bump(u);
        A[1].arm.rotation.z = 0.6; A[-1].arm.rotation.z = -0.6;
        break;
      }
      case 'juggle': {
        const leg = sg > 0 ? R : Lf;
        const f = Math.max(0, 1 - Math.abs(u - 0.5) * 3.2);
        leg.leg.rotation.x = -0.95 * f; leg.knee.rotation.x = 0.3 + 0.7 * f;
        A[1].arm.rotation.z = 0.7; A[-1].arm.rotation.z = -0.7; A[1].arm.rotation.x = -0.2; A[-1].arm.rotation.x = -0.2;
        m.head.rotation.x = 0.3; m.torso.rotation.x = 0.05;
        break;
      }
      case 'atw': {
        R.leg.rotation.x = -0.9 + 0.3 * Math.cos(u * Math.PI * 2); R.leg.rotation.z = -0.8 * Math.sin(u * Math.PI * 2); R.knee.rotation.x = 0.6;
        m.body.position.y += 0.1 * U.bump(u); A[1].arm.rotation.z = 1.2; A[-1].arm.rotation.z = -1.2; m.head.rotation.x = 0.3;
        break;
      }
      case 'bicycle': {
        const e = U.smooth(Math.min(1, u * 2.2));
        m.body.rotation.x = -2.3 * e * (u < 0.75 ? 1 : 1 - (u - 0.75) * 0.8);
        m.body.position.y = m.HIP + Math.sin(Math.min(1, u * 1.4) * Math.PI) * 1.0;
        R.leg.rotation.x = U.lerp(0.4, -1.6, U.smooth((u - 0.2) * 3)); Lf.leg.rotation.x = U.lerp(-1.3, 0.4, U.smooth((u - 0.2) * 3));
        A[1].arm.rotation.z = 1.4; A[-1].arm.rotation.z = -1.4;
        if (u > 0.7) { m.body.position.y = U.lerp(m.body.position.y, 0.28, (u - 0.7) / 0.3); }
        break;
      }
      case 'tackle': {
        R.leg.rotation.x = -1.0 * U.bump(u); R.knee.rotation.x = 0.2; m.torso.rotation.x = 0.35 * U.bump(u);
        m.body.position.y -= 0.12 * U.bump(u); A[1].arm.rotation.z = 0.7; A[-1].arm.rotation.z = -0.7;
        break;
      }
      case 'slide': {
        const e = U.bump(Math.min(1, u * 1.3));
        m.body.rotation.x = -1.15 * e; m.body.position.y = U.lerp(m.HIP, 0.32, e);
        R.leg.rotation.x = -1.45 * e; Lf.leg.rotation.x = -0.4 * e; Lf.knee.rotation.x = 1.6 * e;
        A[1].arm.rotation.x = 0.9 * e; A[1].arm.rotation.z = 0.8 * e; A[-1].arm.rotation.z = -1.2 * e;
        break;
      }
      case 'stumble': {
        const b = U.bump(u);
        m.torso.rotation.x = 0.55 * b; m.body.rotation.z = sg * 0.35 * b; m.body.position.y -= 0.15 * b;
        A[1].arm.rotation.x = -2.2 * Math.abs(Math.sin(u * 9)); A[-1].arm.rotation.x = -2.0 * Math.abs(Math.cos(u * 9));
        A[1].arm.rotation.z = 0.8; A[-1].arm.rotation.z = -0.8;
        Lf.leg.rotation.x = -0.4 * b; R.leg.rotation.x = 0.5 * b; R.knee.rotation.x = 0.8 * b;
        break;
      }
      case 'fall': {
        const down = u < 0.6 ? U.smooth(u / 0.25) : 1 - U.smooth((u - 0.6) / 0.4);
        m.body.rotation.x = -1.45 * down; m.body.position.y = U.lerp(m.HIP, 0.25, down);
        Lf.leg.rotation.x = -0.6 * down; R.leg.rotation.x = -0.9 * down; R.knee.rotation.x = 0.3;
        A[1].arm.rotation.z = 1.4 * down; A[-1].arm.rotation.z = -1.4 * down;
        break;
      }
      case 'dive': {
        const e = U.smooth(Math.min(1, u * 3.2));
        const land = u > 0.6 ? U.smooth((u - 0.6) / 0.4) : 0;
        m.body.rotation.z = -sg * 1.35 * e;
        m.body.position.y = m.HIP + (0.45 * U.bump(Math.min(1, u * 1.6))) - land * 0.55 + P.lift * e * (1 - land);
        m.body.position.x = sg * 0.4 * e;
        A[1].arm.rotation.x = -2.9 * e; A[-1].arm.rotation.x = -2.9 * e; A[1].elbow.rotation.x = -0.1; A[-1].elbow.rotation.x = -0.1;
        Lf.leg.rotation.z = 0.15; R.leg.rotation.z = -0.15; Lf.knee.rotation.x = 0.3;
        break;
      }
      case 'gkready': {
        m.body.position.y = m.HIP - 0.14;
        Lf.leg.rotation.z = 0.28; R.leg.rotation.z = -0.28; Lf.leg.rotation.x = -0.35 + sw * 0.15 * s; R.leg.rotation.x = -0.35 - sw * 0.15 * s;
        Lf.knee.rotation.x = 0.7; R.knee.rotation.x = 0.7; m.torso.rotation.x = 0.3;
        A[1].arm.rotation.x = -0.9; A[-1].arm.rotation.x = -0.9; A[1].arm.rotation.z = 0.45; A[-1].arm.rotation.z = -0.45;
        A[1].elbow.rotation.x = -0.5; A[-1].elbow.rotation.x = -0.5;
        break;
      }
      case 'hold': {
        A[1].arm.rotation.x = -1.1; A[-1].arm.rotation.x = -1.1; A[1].arm.rotation.z = -0.2; A[-1].arm.rotation.z = 0.2;
        A[1].elbow.rotation.x = -0.6; A[-1].elbow.rotation.x = -0.6;
        break;
      }
      case 'throw': {
        A[-1].arm.rotation.x = u < 0.4 ? U.lerp(-1.1, -3.2, u / 0.4) : U.lerp(-3.2, -0.6, (u - 0.4) / 0.6);
        A[1].arm.rotation.x = -0.8; m.torso.rotation.x = u < 0.4 ? -0.2 : 0.3;
        Lf.leg.rotation.x = -0.5; R.leg.rotation.x = 0.3;
        break;
      }
      case 'header': {
        m.body.position.y += 0.35 * U.bump(u); m.torso.rotation.x = U.lerp(-0.4, 0.5, u); m.head.rotation.x = U.lerp(-0.3, 0.4, u);
        A[1].arm.rotation.z = 0.8; A[-1].arm.rotation.z = -0.8; Lf.knee.rotation.x = 0.8; R.knee.rotation.x = 0.8;
        break;
      }
      case 'chest': {
        m.torso.rotation.x = -0.35 * U.bump(u); A[1].arm.rotation.z = 1.0; A[-1].arm.rotation.z = -1.0;
        break;
      }
      case 'celebrate': {
        const v = Math.abs(Math.round(sg)) % 4;
        if (v === 0) { // Jubelsprung
          A[1].arm.rotation.z = 2.6; A[-1].arm.rotation.z = -2.6; A[1].elbow.rotation.x = -0.2; A[-1].elbow.rotation.x = -0.2;
          m.body.position.y += Math.abs(Math.sin(u * Math.PI * 7)) * 0.35; Lf.knee.rotation.x = 0.6; R.knee.rotation.x = 0.6;
        } else if (v === 1) { // Flieger
          A[1].arm.rotation.z = 1.5; A[-1].arm.rotation.z = -1.5; m.body.rotation.z = Math.sin(u * Math.PI * 4) * 0.35; m.torso.rotation.x = 0.25;
        } else if (v === 2) { // Knierutscher
          const e = U.smooth(Math.min(1, u * 3));
          m.body.position.y = U.lerp(m.HIP, 0.48, e); Lf.leg.rotation.x = 1.3 * e; R.leg.rotation.x = 1.3 * e; Lf.knee.rotation.x = 1.6 * e; R.knee.rotation.x = 1.6 * e;
          Lf.leg.rotation.x = -0.1 + 0.0; Lf.leg.rotation.x = U.lerp(0, -0.2, e); Lf.knee.rotation.x = U.lerp(0, 2.6, e); R.leg.rotation.x = U.lerp(0, -0.2, e); R.knee.rotation.x = U.lerp(0, 2.6, e);
          m.body.position.y = U.lerp(m.HIP, 0.5, e);
          m.torso.rotation.x = -0.45 * e; A[1].arm.rotation.z = 2.4 * e; A[-1].arm.rotation.z = -2.4 * e; m.head.rotation.x = -0.4 * e;
        } else { // Tanz
          m.torso.rotation.z = Math.sin(u * 30) * 0.3; m.body.position.x = Math.sin(u * 30) * 0.08;
          A[1].arm.rotation.x = -1.5 + Math.sin(u * 30) * 1.0; A[-1].arm.rotation.x = -1.5 - Math.sin(u * 30) * 1.0;
          Lf.knee.rotation.x = 0.4 + 0.4 * Math.sin(u * 30); R.knee.rotation.x = 0.4 - 0.4 * Math.sin(u * 30);
        }
        break;
      }
      case 'sad': {
        m.head.rotation.x = 0.5; m.torso.rotation.x = 0.2;
        A[1].arm.rotation.x = -2.7; A[-1].arm.rotation.x = -2.7; A[1].elbow.rotation.x = -1.9; A[-1].elbow.rotation.x = -1.9;
        A[1].arm.rotation.z = 0.5; A[-1].arm.rotation.z = -0.5;
        break;
      }
      default: break;
    }
  };
})(window.SF);
