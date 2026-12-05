'use strict';
/* App: Renderer, Szene, Menü-Showcase, Spielstart/Pause, Einstellungen, Hauptschleife. */
(function (SF) {
  const U = SF.U;
  const DEFAULTS = { music: true, sfx: true, camera: 'weit', replays: true, quality: 'auto', difficulty: 'normal', duration: 3, touch: 'auto', haptics: true, tempo: 'normal', oppKeeper: 'normal', aim: 'normal', aiTackle: 'normal' };
  const App = SF.App = {
    settings: Object.assign({}, DEFAULTS),
    state: 'menu', match: null, venueId: null, venue: null, lastCfg: null,
  };

  function loadSettings() {
    try { Object.assign(App.settings, JSON.parse(localStorage.getItem('streetfootball.settings') || '{}')); } catch (e) { /* ignore */ }
  }
  function saveSettings() { try { localStorage.setItem('streetfootball.settings', JSON.stringify(App.settings)); } catch (e) { /* ignore */ } }

  App.init = function () {
    loadSettings();
    const canvasHost = document.getElementById('game');
    let r;
    try { r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
    catch (e) { document.getElementById('nogl').hidden = false; return; }
    App.renderer = r;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    canvasHost.appendChild(r.domElement);
    App.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 900);
    App.applyQuality();
    // Handy: Tab im Hintergrund -> Pause; kein Kontextmenü bei langem Druck
    document.addEventListener('visibilitychange', () => { if (document.hidden && App.state === 'match' && App.match && App.match.phase !== 'replay') App.pause(); });
    document.addEventListener('contextmenu', (e) => { if (App.state === 'match' || e.target.closest('#touch')) e.preventDefault(); });
    window.addEventListener('orientationchange', () => setTimeout(App.resize, 250));
    window.addEventListener('resize', App.resize);
    App.resize();
    SF.UI.init(App);
    SF.Audio.setMusic(App.settings.music); SF.Audio.setSfx(App.settings.sfx);
    App.loadVenue('hof');
    SF.UI.show('scr-title');
    // Audio erst nach Nutzerinteraktion
    const unlock = () => { SF.Audio.init(); SF.Audio.setMusic(App.settings.music); SF.Audio.setSfx(App.settings.sfx); SF.Audio.startMusic(); };
    window.addEventListener('pointerdown', unlock, { once: true });
    // iOS gibt den AudioContext teils erst bei touchend frei
    window.addEventListener('touchend', () => { try { SF.Audio.init(); } catch (e) { /* ignore */ } }, { passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    App.last = performance.now();
    requestAnimationFrame(App.loop);
  };

  const isMobile = () => SF.Input.isTouch() || 'ontouchstart' in window || Math.min(screen.width, screen.height) < 600;
  App.applyQuality = function () {
    const q = App.settings.quality, dpr = window.devicePixelRatio || 1;
    const mob = isMobile();
    let maxPR, soft, shadow;
    if (q === 'hoch') { maxPR = Math.min(dpr, 2); soft = true; shadow = 2048; }
    else if (q === 'mittel') { maxPR = 1; soft = false; shadow = 1024; }
    else if (mob) { maxPR = Math.min(dpr, 1.5); soft = false; shadow = 1024; } // Auto auf Handy/Tablet
    else { maxPR = Math.min(dpr, 2); soft = true; shadow = 2048; }
    App.maxPR = maxPR; App.pr = maxPR; App.adaptive = q === 'auto';
    App.perf = { acc: 0, n: 0, t: 0 };
    App.renderer.setPixelRatio(maxPR);
    App.renderer.shadowMap.enabled = true;
    App.renderer.shadowMap.type = soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    App.shadowSize = shadow;
    const sun = App.venue && App.venue.sun;
    if (sun && sun.shadow.mapSize.x !== shadow) { sun.shadow.mapSize.set(shadow, shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    App.resize();
  };
  // Automatische Auflösung: läuft es zu langsam, wird die Pixeldichte stufenweise gesenkt (und wieder erhöht)
  function adaptQuality(dt) {
    if (!App.adaptive || document.hidden) return;
    const P = App.perf; P.acc += dt; P.n++; P.t += dt;
    if (P.t < 2.5) return;
    const avg = P.acc / P.n; P.acc = 0; P.n = 0; P.t = 0;
    let pr = App.pr;
    if (avg > 1 / 42 && pr > 0.75) pr = Math.max(0.75, pr - 0.25);
    else if (avg < 1 / 57 && pr < App.maxPR) pr = Math.min(App.maxPR, pr + 0.25);
    if (pr !== App.pr) { App.pr = pr; App.renderer.setPixelRatio(pr); App.resize(); }
  }

  App.resize = function () {
    const w = window.innerWidth, h = window.innerHeight;
    App.renderer.setSize(w, h);
    App.camera.aspect = w / h;
    App.camera.fov = w / h < 1 ? 55 : 42;
    App.camera.updateProjectionMatrix();
    if (App.match) App.match.fx.setScale(App.renderer.domElement.height);
  };

  function disposeTree(obj) {
    obj.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      mats.forEach((m) => { for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose(); m.dispose(); });
    });
  }

  App.loadVenue = function (id) {
    if (App.venueId === id && App.scene) return;
    if (App.scene) {
      if (App.venue) { App.scene.remove(App.venue.group); disposeTree(App.venue.group); }
      if (App.showcase) { App.showcase.dispose(); App.showcase = null; }
    }
    App.scene = App.scene || new THREE.Scene();
    App.venueId = id;
    App.venue = SF.Venues[id](App.scene);
    // Shadow-Map nach Venue-Wechsel neu
    App.renderer.shadowMap.needsUpdate = true;
    if (App.state === 'menu') App.buildShowcase();
  };

  App.previewVenue = function (id) { if (App.state === 'menu') App.loadVenue(id); };

  // Menü-Hintergrund: Spieler jonglieren im Käfig
  App.buildShowcase = function () {
    if (App.showcase) App.showcase.dispose();
    const sc = App.scene;
    const crews = SF.CREWS;
    const guys = [];
    const spots = [[0, 0, 0.3], [-2.2, 1.2, 0.9], [2.4, 0.8, -0.8], [-1, -2.2, 0]];
    spots.forEach((s, i) => {
      const crew = crews[(i * 2 + 1) % crews.length], def = crew.players[1 + (i % 3)];
      const kit = { shirt: crew.c1, shorts: crew.c2, socks: crew.c1, shoes: crew.c3, trim: crew.c3, numColor: '#fff' };
      const m = SF.Models.buildPlayer({ look: def.look, kit, num: def.num });
      m.root.position.set(s[0], 0, s[1]); m.root.rotation.y = s[2];
      sc.add(m.root); guys.push({ m, kind: ['juggle', 'celebrate', 'run', 'gkready'][i], v: i });
    });
    const ball = SF.Models.buildBall(); sc.add(ball);
    let t = 0;
    App.showcase = {
      update(dt) {
        t += dt;
        guys.forEach((g, i) => {
          const P = { kind: g.kind, u: 0, phase: t * 3 + i, speed: 0, sgn: 1, lift: 0 };
          if (g.kind === 'juggle') { const u = (t % 0.55) / 0.55; P.u = (u + 0.5) % 1; P.sgn = Math.floor(t / 0.55) % 2 ? 1 : -1; }
          if (g.kind === 'celebrate') { P.u = (t % 2.5) / 2.5; P.sgn = 3; }
          if (g.kind === 'run') { P.speed = 0.15; }
          SF.Models.applyPose(g.m, P);
        });
        const u = (t % 0.55) / 0.55;
        const r = guys[0].m.root;
        ball.position.set(r.position.x + Math.sin(r.rotation.y) * 0.42, SF.BALL_R + 0.18 + 0.95 * U.bump(u), r.position.z + Math.cos(r.rotation.y) * 0.42);
        ball.rotation.x += dt * 5;
        const a = t * 0.12;
        App.camera.position.set(Math.sin(a) * 11, 3.4 + Math.sin(t * 0.3) * 0.6, Math.cos(a) * 11);
        App.camera.lookAt(0, 1.3, 0);
        App.venue.update(dt, t, 0.15);
      },
      dispose() { guys.forEach((g) => sc.remove(g.m.root)); sc.remove(ball); },
    };
  };

  App.startMatch = function (cfg) {
    App.lastCfg = cfg;
    if (App.match) { App.match.dispose(); App.match = null; }
    if (App.showcase) { App.showcase.dispose(); App.showcase = null; }
    App.state = 'match';
    App.loadVenue(cfg.venue);
    App.match = new SF.Match(App, cfg);
    App.match.fx.setScale(App.renderer.domElement.height);
    SF.UI.matchStart(App.match);
    SF.UI.show(null);
    SF.Input.captureKeys = true;
    document.getElementById('hud').hidden = false;
    document.getElementById('touch').hidden = false;
    SF.Audio.init();
  };

  App.pause = function () {
    if (App.state !== 'match') return;
    App.state = 'pause'; SF.UI.show('scr-pause');
  };
  App.resume = function () { if (App.state !== 'pause') return; App.state = 'match'; SF.UI.show(null); };
  App.restart = function () { if (App.lastCfg) App.startMatch(App.lastCfg); };
  App.quit = function () {
    if (App.match) { App.match.dispose(); App.match = null; }
    App.state = 'menu'; SF.Input.captureKeys = false;
    document.getElementById('hud').hidden = true;
    document.getElementById('touch').hidden = true;
    SF.UI.replay(false);
    App.buildShowcase();
    SF.UI.show('scr-title');
  };
  App.onMatchEnd = function (res) {
    if (App.state !== 'match') return;
    App.state = 'results';
    document.getElementById('touch').hidden = true;
    SF.UI.results(res);
  };
  App.toggleCamera = function () { App.setSetting('camera', App.settings.camera === 'weit' ? 'nah' : 'weit'); SF.UI.toast(`Kamera: ${App.settings.camera === 'weit' ? 'Weit' : 'Nah'}`); };
  App.setSetting = function (k, v) {
    App.settings[k] = v; saveSettings();
    if (k === 'music') { SF.Audio.setMusic(v); if (v) SF.Audio.startMusic(); }
    if (k === 'sfx') SF.Audio.setSfx(v);
    if (k === 'quality') App.applyQuality();
    if (k === 'touch' || k === 'haptics') SF.UI.applyTouch();
  };

  App.loop = function (now) {
    requestAnimationFrame(App.loop);
    const raw = (now - App.last) / 1000; App.last = now;
    const dt = Math.min(0.05, raw);
    if (App.state === 'match' && raw < 0.5) adaptQuality(raw);
    SF.Input.update();
    const I = SF.Input.state;
    if (App.state === 'match') {
      if (I.pauseP && App.match.phase !== 'replay') App.pause();
      else App.match.update(dt * (App.match.tempo || 1));
    } else if (App.state === 'pause') {
      if (I.pauseP) App.resume();
    } else if (App.state === 'results') {
      App.match && App.match.render(dt);
    } else if (App.showcase) App.showcase.update(dt);
    App.renderer.render(App.scene, App.camera);
  };

  window.addEventListener('DOMContentLoaded', () => {
    const go = () => App.init();
    if (document.fonts && document.fonts.load) Promise.race([document.fonts.load('40px Bungee'), new Promise((r) => setTimeout(r, 1500))]).then(go, go);
    else go();
  });
})(window.SF);
