'use strict';
/* Prozedurale Canvas-Texturen: Asphalt, Spielfeld, Backstein, Fassaden, Graffiti, Zaun, Netz, Werbebanden, Zuschauer … */
(function (SF) {
  const U = SF.U;
  const T = SF.Tex = {};
  const DISPLAY = '"Bungee", "Impact", "Arial Black", sans-serif';

  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  function tex(c, rep) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    return t;
  }
  T.cv = cv; T.tex = tex;

  function speckle(g, w, h, n, colors, maxS = 3, alpha = 0.5) {
    for (let i = 0; i < n; i++) {
      g.globalAlpha = Math.random() * alpha;
      g.fillStyle = colors[(Math.random() * colors.length) | 0];
      const s = 1 + Math.random() * maxS;
      g.fillRect(Math.random() * w, Math.random() * h, s, s);
    }
    g.globalAlpha = 1;
  }
  function blotches(g, w, h, n, color, rmax, alpha) {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * w, y = Math.random() * h, r = rmax * (0.3 + Math.random());
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = alpha * Math.random(); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
  }
  function cracks(g, w, h, n, color) {
    g.strokeStyle = color; g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      let x = Math.random() * w, y = Math.random() * h, a = Math.random() * 6.28;
      g.lineWidth = 0.8 + Math.random() * 1.5; g.globalAlpha = 0.5 + Math.random() * 0.4;
      g.beginPath(); g.moveTo(x, y);
      const segs = 4 + Math.random() * 10;
      for (let s = 0; s < segs; s++) { a += (Math.random() - 0.5) * 1.3; x += Math.cos(a) * 12; y += Math.sin(a) * 12; g.lineTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  T.asphalt = function (base = '#3a3c41', rep = [20, 20]) {
    const [c, g] = cv(512, 512);
    g.fillStyle = base; g.fillRect(0, 0, 512, 512);
    blotches(g, 512, 512, 30, 'rgba(0,0,0,0.6)', 90, 0.35);
    blotches(g, 512, 512, 15, 'rgba(255,255,255,0.4)', 60, 0.12);
    speckle(g, 512, 512, 9000, ['#000', '#777', '#999', '#222', '#555'], 2, 0.6);
    cracks(g, 512, 512, 6, 'rgba(10,10,12,0.8)');
    return tex(c, rep);
  };

  T.concrete = function (base = '#8b8b86', rep = [10, 10], slab = true) {
    const [c, g] = cv(512, 512);
    g.fillStyle = base; g.fillRect(0, 0, 512, 512);
    blotches(g, 512, 512, 25, 'rgba(0,0,0,0.5)', 80, 0.25);
    speckle(g, 512, 512, 6000, ['#000', '#fff', '#555'], 2, 0.25);
    if (slab) { g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(1, 1, 510, 510); g.beginPath(); g.moveTo(256, 0); g.lineTo(256, 512); g.stroke(); }
    cracks(g, 512, 512, 4, 'rgba(20,20,20,0.6)');
    return tex(c, rep);
  };

  /** Spielfeld als eine große Textur mit aufgemalten, abgenutzten Linien. */
  T.field = function (o) {
    const F = SF.F, M = 1.5; // Rand um das Feld (m)
    const W = 2048, H = Math.round(2048 * (F.HW + M) / (F.HL + M));
    const [c, g] = cv(W, H);
    const sx = W / ((F.HL + M) * 2), sy = H / ((F.HW + M) * 2);
    const X = (x) => (x + F.HL + M) * sx, Y = (z) => (z + F.HW + M) * sy;
    g.fillStyle = o.ground; g.fillRect(0, 0, W, H);
    blotches(g, W, H, 80, 'rgba(0,0,0,0.6)', 160, 0.3);
    speckle(g, W, H, 60000, o.speck || ['#000', '#777', '#aaa', '#333'], 2.5, 0.5);
    if (o.court) { // farbig lackierte Spielfläche
      g.fillStyle = o.court; g.globalAlpha = 0.92; g.fillRect(X(-F.HL), Y(-F.HW), (F.HL * 2) * sx, (F.HW * 2) * sy); g.globalAlpha = 1;
      speckle(g, W, H, 25000, ['#000', '#fff'], 2, 0.12);
      if (o.court2) { // Streifen
        g.fillStyle = o.court2; g.globalAlpha = 0.5;
        for (let i = 0; i < 10; i += 2) g.fillRect(X(-F.HL + i * F.HL / 5), Y(-F.HW), (F.HL / 5) * sx, F.HW * 2 * sy);
        g.globalAlpha = 1;
      }
    }
    g.strokeStyle = o.line; g.lineWidth = 0.12 * sx; g.lineCap = 'round';
    const line = (x1, z1, x2, z2) => { g.beginPath(); g.moveTo(X(x1), Y(z1)); g.lineTo(X(x2), Y(z2)); g.stroke(); };
    g.strokeRect(X(-F.HL + 0.3), Y(-F.HW + 0.3), (F.HL * 2 - 0.6) * sx, (F.HW * 2 - 0.6) * sy);
    line(0, -F.HW + 0.3, 0, F.HW - 0.3);
    g.beginPath(); g.ellipse(X(0), Y(0), 3.2 * sx, 3.2 * sy, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = o.line; g.beginPath(); g.ellipse(X(0), Y(0), 0.25 * sx, 0.25 * sy, 0, 0, 7); g.fill();
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(X(s * (F.HL - 0.3)), Y(0), 5.5 * sx, 6.2 * sy, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); g.stroke();
      g.beginPath(); g.ellipse(X(s * (F.HL - 7)), Y(0), 0.2 * sx, 0.2 * sy, 0, 0, 7); g.fill();
    }
    // Logo im Mittelkreis
    g.save(); g.translate(X(0), Y(0)); g.globalAlpha = 0.5; g.fillStyle = o.accent || o.line;
    g.font = `${Math.round(0.9 * sy)}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('STREET', 0, -0.45 * sy); g.fillText('FOOTBALL', 0, 0.55 * sy); g.restore();
    // Abnutzung
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2500; i++) { g.globalAlpha = Math.random() * 0.06; const r = 2 + Math.random() * 18; g.beginPath(); g.arc(Math.random() * W, Math.random() * H, r, 0, 7); g.fill(); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    // weggeworfene Flecken / Kaugummis
    blotches(g, W, H, 40, 'rgba(0,0,0,0.8)', 30, 0.25);
    const t = tex(c); t.userData = { w: (F.HL + M) * 2, h: (F.HW + M) * 2 };
    return t;
  };

  T.brick = function (base = '#8e3b2c', rep = [4, 4]) {
    const [c, g] = cv(512, 512);
    g.fillStyle = '#5d554d'; g.fillRect(0, 0, 512, 512);
    const bh = 32, bw = 64;
    for (let row = 0; row < 512 / bh; row++) {
      for (let col = -1; col < 512 / bw + 1; col++) {
        const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
        const v = (Math.random() - 0.5) * 30;
        const col0 = new THREE.Color(base); col0.offsetHSL((Math.random() - 0.5) * 0.02, 0, v / 255);
        g.fillStyle = '#' + col0.getHexString(); g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      }
    }
    speckle(g, 512, 512, 5000, ['#000', '#fff', '#3a1a10'], 2, 0.25);
    blotches(g, 512, 512, 10, 'rgba(0,0,0,0.7)', 120, 0.3);
    return tex(c, rep);
  };

  /** Fassade mit Fenstergitter. Gibt {map, emissive} zurück. */
  T.facade = function (o) {
    const [c, g] = cv(512, 512);
    const [ce, ge] = cv(512, 512);
    ge.fillStyle = '#000'; ge.fillRect(0, 0, 512, 512);
    if (o.brick) {
      const b = T.brick(o.wall, [1, 1]); g.drawImage(b.image, 0, 0); b.dispose();
    } else {
      g.fillStyle = o.wall; g.fillRect(0, 0, 512, 512);
      speckle(g, 512, 512, 5000, ['#000', '#fff'], 2, 0.15);
      blotches(g, 512, 512, 14, 'rgba(0,0,0,0.6)', 120, 0.25);
    }
    const cols = o.cols || 4, rows = o.rows || 4;
    const cw = 512 / cols, rh = 512 / rows;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const x = k * cw + cw * 0.22, y = r * rh + rh * 0.2, w = cw * 0.56, h = rh * 0.6;
        g.fillStyle = o.frame || '#d8d2c4'; g.fillRect(x - 5, y - 5, w + 10, h + 10);
        const lit = Math.random() < (o.lit || 0);
        const gl = g.createLinearGradient(x, y, x, y + h);
        if (lit) { const lc = U.pick(o.litColors || ['#ffd27a', '#ffe9b0', '#ffb86b', '#bfe3ff']); gl.addColorStop(0, lc); gl.addColorStop(1, '#a8743a'); }
        else { gl.addColorStop(0, o.glass || '#3d4f63'); gl.addColorStop(1, '#151b24'); }
        g.fillStyle = gl; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 4, y + 4, w * 0.3, h - 8);
        g.fillStyle = o.frame || '#d8d2c4'; g.fillRect(x + w / 2 - 3, y, 6, h);
        if (lit) { ge.fillStyle = '#fff'; ge.fillRect(x, y, w, h); ge.fillStyle = '#000'; ge.fillRect(x + w / 2 - 3, y, 6, h); }
        if (!lit && Math.random() < 0.3) { g.fillStyle = U.pick(['#6b4b3a', '#cfc6b2', '#7d2f2f', '#2f5d7d']); g.fillRect(x, y, w, h * (0.3 + Math.random() * 0.6)); }
      }
    }
    const map = tex(c, o.rep), emissive = tex(ce, o.rep);
    return { map, emissive };
  };

  T.fence = function () {
    const [c, g] = cv(128, 128);
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = '#c9ced4'; g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(64, 64); g.lineTo(128, 0);
    g.moveTo(0, 128); g.lineTo(64, 64); g.lineTo(128, 128);
    g.stroke();
    g.strokeStyle = 'rgba(80,85,90,0.8)'; g.lineWidth = 1.2; g.stroke();
    const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };

  T.net = function () {
    const [c, g] = cv(64, 64);
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.globalAlpha = 0.95;
    g.strokeRect(0, 0, 64, 64);
    const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };

  const GRAFFITI_WORDS = ['STREET', 'KICK IT', 'PANNA', 'SKILLZ', 'BOOM', 'ASPHALT', 'TRICKS', 'KÄFIG', 'TOR!', 'FLOW', 'NO RULES', 'ZACK', 'BALLER', 'KIEZ', 'CREW', '4 LIFE'];
  T.graffitiWords = GRAFFITI_WORDS;

  T.graffiti = function (word, pal) {
    word = word || U.pick(GRAFFITI_WORDS);
    pal = pal || U.pick([
      ['#ff4d6d', '#ffd166', '#1b1b1f', '#ffffff'], ['#06d6a0', '#118ab2', '#0b132b', '#f8f9fa'], ['#9b5de5', '#f15bb5', '#1b1032', '#fee440'],
      ['#ff9f1c', '#ffbf69', '#2b1a0e', '#cbf3f0'], ['#00f5d4', '#00bbf9', '#05071a', '#fee440'], ['#e63946', '#f1faee', '#1d3557', '#a8dadc']]);
    const [c, g] = cv(1024, 512);
    g.translate(512, 270); g.rotate((Math.random() - 0.5) * 0.18);
    const fs = Math.min(230, 1700 / Math.max(3, word.length));
    g.font = `${fs}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    // Spraynebel dahinter
    for (let i = 0; i < 25; i++) {
      const x = (Math.random() - 0.5) * 900, y = (Math.random() - 0.5) * 300, r = 40 + Math.random() * 120;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, pal[1] + '55'); gr.addColorStop(1, pal[1] + '00');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.lineJoin = 'round';
    g.lineWidth = fs * 0.32; g.strokeStyle = pal[2]; g.strokeText(word, 8, 10);
    g.lineWidth = fs * 0.2; g.strokeStyle = pal[3]; g.strokeText(word, 0, 0);
    const gr = g.createLinearGradient(0, -fs / 2, 0, fs / 2); gr.addColorStop(0, pal[1]); gr.addColorStop(0.55, pal[0]); gr.addColorStop(1, pal[2]);
    g.fillStyle = gr; g.fillText(word, 0, 0);
    // Glanzlichter
    g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(-500, -fs * 0.45, 1000, fs * 0.12); g.restore();
    // Tropfen
    g.fillStyle = pal[0];
    for (let i = 0; i < 12; i++) { const x = (Math.random() - 0.5) * fs * word.length * 0.55; const l = 20 + Math.random() * 70; g.fillRect(x, fs * 0.3, 5, l); g.beginPath(); g.arc(x + 2.5, fs * 0.3 + l, 5, 0, 7); g.fill(); }
    // Sterne
    g.fillStyle = pal[3];
    for (let i = 0; i < 5; i++) { const x = (Math.random() - 0.5) * 900, y = (Math.random() - 0.5) * 380; star(g, x, y, 10 + Math.random() * 18); }
    return tex(c);
  };
  function star(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? r * 0.3 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  }

  const ADS = [['KIOSK 24/7', '#ffd23f', '#1d1d1d'], ['SPRAY & CO', '#ee4266', '#fff'], ['DÖNER EXPRESS', '#2ec4b6', '#0b1f1d'], ['KICKZ SHOP', '#111', '#ff6b35'],
    ['STREET FOOTBALL', '#fff', '#111'], ['BOLZ-COLA', '#c1121f', '#fdf0d5'], ['RADIO 99.1', '#3a0ca3', '#f72585'], ['FRISEUR ALI', '#f8f9fa', '#0466c8']];
  T.adBoard = function () {
    const [c, g] = cv(1024, 128);
    const n = 3;
    for (let i = 0; i < n; i++) {
      const [txt, bg, fg] = U.pick(ADS);
      const x = i * 1024 / n;
      g.fillStyle = bg; g.fillRect(x, 0, 1024 / n, 128);
      g.fillStyle = fg; g.font = `52px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(txt, x + 512 / n, 68, 1024 / n - 30);
    }
    speckle(g, 1024, 128, 3000, ['#000', '#fff'], 2, 0.2);
    blotches(g, 1024, 128, 8, 'rgba(0,0,0,0.8)', 60, 0.3);
    return tex(c);
  };

  T.container = function (color) {
    const [c, g] = cv(256, 128);
    g.fillStyle = color; g.fillRect(0, 0, 256, 128);
    for (let x = 0; x < 256; x += 8) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 3, 128); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(x + 4, 0, 2, 128); }
    blotches(g, 256, 128, 12, 'rgba(120,60,20,0.9)', 25, 0.5);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 4; g.strokeRect(2, 2, 252, 124);
    if (Math.random() < 0.6) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = `20px ${DISPLAY}`; g.fillText(U.pick(['SFLU 204719', 'KIEZ-LOGISTIK', 'HAFEN 7', 'MERIDIAN', 'TRANSOCEAN']), 18, 30); }
    return tex(c);
  };

  /** Zuschauer-Silhouette als Sprite-Textur. */
  T.fan = function (seed) {
    const r = U.seeded(seed * 9973 + 7);
    const [c, g] = cv(128, 256);
    const skin = ['#f2d0b1', '#c98e62', '#7a4a2c', '#e8b48f', '#5a3520'][(r() * 5) | 0];
    const shirt = ['#e63946', '#2a9d8f', '#e9c46a', '#264653', '#f4a261', '#8338ec', '#ffffff', '#3a86ff', '#111111', '#ff006e'][(r() * 10) | 0];
    const pants = ['#1d3557', '#222', '#4a4e69', '#6b705c'][(r() * 4) | 0];
    g.lineWidth = 6; g.strokeStyle = '#141018'; g.lineJoin = 'round';
    const body = () => { g.beginPath(); g.moveTo(34, 230); g.lineTo(40, 150); g.lineTo(28, 150); g.quadraticCurveTo(28, 95, 64, 92); g.quadraticCurveTo(100, 95, 100, 150); g.lineTo(88, 150); g.lineTo(94, 230); g.closePath(); };
    g.fillStyle = pants; g.fillRect(40, 175, 48, 70); g.strokeRect(40, 175, 48, 70);
    body(); g.fillStyle = shirt; g.fill(); g.stroke();
    const up = r() < 0.5; // Arme hoch?
    g.fillStyle = skin;
    if (up) { g.beginPath(); g.ellipse(22, 70, 9, 34, -0.35, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.ellipse(106, 70, 9, 34, 0.35, 0, 7); g.fill(); g.stroke(); }
    g.beginPath(); g.arc(64, 64, 26, 0, 7); g.fill(); g.stroke();
    const hair = ['#1b1410', '#5b3a1e', '#d9b25f', '#b23a1e', '#111'][(r() * 5) | 0];
    g.fillStyle = hair; const hs = (r() * 3) | 0;
    if (hs === 0) { g.beginPath(); g.arc(64, 58, 27, Math.PI, 0); g.fill(); }
    else if (hs === 1) { g.beginPath(); g.arc(64, 50, 32, 0, 7); g.fill(); g.fillStyle = skin; g.beginPath(); g.arc(64, 70, 22, 0, 7); g.fill(); }
    else { g.fillStyle = shirt; g.beginPath(); g.arc(64, 54, 27, Math.PI, 0); g.fill(); g.fillRect(64, 48, 36, 8); }
    if (r() < 0.4) { g.fillStyle = U.pick(['#ffd166', '#06d6a0', '#ef476f']); g.fillRect(28, 120, 72, 12); } // Schal
    return tex(c);
  };

  T.sky = function (stops, stars) {
    const [c, g] = cv(64, 1024);
    const gr = g.createLinearGradient(0, 0, 0, 1024);
    stops.forEach(([p, col]) => gr.addColorStop(p, col));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 1024);
    const t = tex(c);
    if (stars) {
      const [c2, g2] = cv(2048, 1024);
      g2.drawImage(c, 0, 0, 2048, 1024);
      for (let i = 0; i < 900; i++) { g2.globalAlpha = Math.random(); g2.fillStyle = '#fff'; const s = Math.random() < 0.95 ? 1.5 : 3; g2.fillRect(Math.random() * 2048, Math.random() * 480, s, s); }
      t.dispose(); return tex(c2);
    }
    return t;
  };

  T.glow = function (inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
    const [c, g] = cv(128, 128);
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.6)')); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return tex(c);
  };
  T.square = function () { const [c, g] = cv(8, 8); g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); return tex(c); };

  T.ball = function (a = '#ffffff', b = '#1b1b1f', acc = '#ff4d3d') {
    const [c, g] = cv(512, 256);
    g.fillStyle = a; g.fillRect(0, 0, 512, 256);
    // Panels im Equirect-Raum
    const pts = [[64, 60], [192, 60], [320, 60], [448, 60], [0, 160], [128, 160], [256, 160], [384, 160], [512, 160], [64, 250], [320, 250]];
    pts.forEach(([x, y], i) => {
      g.fillStyle = i % 3 === 0 ? acc : b;
      g.beginPath();
      for (let k = 0; k < 5; k++) { const an = k * Math.PI * 2 / 5 - Math.PI / 2; g.lineTo(x + Math.cos(an) * 30, y + Math.sin(an) * 22); }
      g.closePath(); g.fill();
    });
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    for (let x = 0; x < 512; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 32, 256); g.stroke(); }
    return tex(c);
  };

  T.number = function (num, fg, stroke) {
    const [c, g] = cv(128, 128);
    g.font = `96px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(String(num), 64, 70);
    g.fillStyle = fg; g.fillText(String(num), 64, 70);
    return tex(c);
  };

  T.neon = function (text, color) {
    const [c, g] = cv(1024, 256);
    g.font = `150px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 40; g.fillStyle = color; g.fillText(text, 512, 135, 980);
    g.shadowBlur = 10; g.fillStyle = '#ffffff'; g.globalAlpha = 0.85; g.fillText(text, 512, 135, 980);
    return tex(c);
  };

  T.stripes = function (c1, c2, n = 6, vertical = true) {
    const [c, g] = cv(128, 128);
    g.fillStyle = c1; g.fillRect(0, 0, 128, 128); g.fillStyle = c2;
    for (let i = 0; i < n; i++) { if (vertical) g.fillRect(i * 128 / n, 0, 64 / n, 128); else g.fillRect(0, i * 128 / n, 128, 64 / n); }
    return tex(c);
  };

  T.water = function () {
    const [c, g] = cv(256, 256);
    g.fillStyle = '#1e3a5a'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 400; i++) { g.globalAlpha = Math.random() * 0.5; g.fillStyle = U.pick(['#ff9b54', '#ffd29d', '#6aa6d8', '#0d2238']); g.fillRect(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 30, 1.5); }
    g.globalAlpha = 1; return tex(c, [30, 30]);
  };
})(window.SF);
