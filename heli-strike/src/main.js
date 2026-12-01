// HELI STRIKE – game bootstrap and main loop.
import * as THREE from 'three';
import { APACHE } from './data/apache.js';
import { LOADOUTS } from './data/loadouts.js';
import { WEATHER } from './data/weather.js';
import { HelicopterSim } from './sim/HelicopterSim.js';
import { Atmosphere } from './sim/atmosphere.js';
import { buildDisplayModel } from './sim/displayModel.js';
import { HelicopterInputComponent } from './components/HelicopterInputComponent.js';
import { CockpitDisplayComponent } from './components/CockpitDisplayComponent.js';
import { CockpitInteractionComponent } from './components/CockpitInteractionComponent.js';
import { FlightCameraComponent } from './components/FlightCameraComponent.js';
import { FlightAudioComponent } from './components/FlightAudioComponent.js';
import { ASSIST_FUNCS, ASSIST_LEVELS, ASSIST_LABELS } from './components/FlightAssistComponent.js';
import { TerrainData, SITES, MAP } from './game/terrainData.js';
import { World } from './game/world.js';
import { makeApacheModel } from './game/apacheModel.js';
import { buildCockpit } from './game/cockpitModel.js';
import { Effects } from './game/effects.js';
import { Weapons } from './game/weapons.js';
import { RADIO_PRESETS } from './game/mission.js';
import { MISSIONS, createMission } from './game/missions.js';
import { HUD, DEFAULT_HUD } from './game/hud.js';
import { SettingsUI } from './ui/settings.js';
import { load, save } from './core/storage.js';
import { clamp } from './core/math.js';
import { installFog } from './game/gfx.js';
import { Coach } from './ui/coach.js';
import { Coop, SEATS, SEAT_LABEL } from './net/coop.js';
import { EffectComposer } from '../lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '../lib/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/addons/postprocessing/OutputPass.js';

installFog();

// Final colour grade in linear HDR (before tone mapping): vignette, slight saturation.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.55 }, saturation: { value: 1.06 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vignette; uniform float saturation; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; c.rgb *= 1.0 - dot(d, d) * vignette;
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); c.rgb = max(mix(vec3(l), c.rgb, saturation), 0.0); gl_FragColor = c; }`,
};

const $ = (id) => document.getElementById(id);

class Game {
  constructor() {
    const stored = load('hs.settings', {});
    this.gfx = { quality: stored.gfx?.quality || (matchMedia('(pointer: coarse)').matches ? 'low' : 'high') };
    const q = new URLSearchParams(location.search);
    if (q.get('q')) this.gfx.quality = q.get('q');
    this.hudSettings = { ...structuredClone(DEFAULT_HUD), ...(stored.hud || {}), elements: { ...DEFAULT_HUD.elements, ...(stored.hud?.elements || {}) } };
    this.opts = { loadout: 'standard', weather: 'clear', start: 'hot', assist: 1, fuel: 0.85, mission: 'mountain', model: 'arcade', ...(stored.opts || {}) };
    if (!stored.opts?.model) this.opts.model = 'arcade';
    this.missionObjects = [];

    // renderer & scene
    this.canvas = $('game');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.5;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 30000);
    this.scene.add(this.camera);

    // world
    this.terrain = new TerrainData(7);
    this.world = new World(this.scene, this.terrain, this.gfx.quality, this.renderer);
    this.atm = new Atmosphere(WEATHER[this.opts.weather] || WEATHER.clear, this.terrain);
    this.buildTerrainSamples();

    // helicopter
    this.sim = new HelicopterSim(APACHE);
    if (stored.assist) this.restoreAssist(stored.assist);
    this.model = makeApacheModel();
    this.heli = this.model.group;
    this.scene.add(this.heli);
    this.cockpit = buildCockpit();
    this.scene.add(this.cockpit.root);
    this.cockpitLight = new THREE.PointLight(0xfff0dd, 0.25, 3, 2); this.cockpitLight.position.set(0, 0.4, 0.1); this.cockpit.root.add(this.cockpitLight);

    // components
    this.input = new HelicopterInputComponent(window);
    this.display = new CockpitDisplayComponent(this.cockpit);
    this.camera3 = new FlightCameraComponent(this.camera, this.cockpit.root);
    if (stored.fov) this.camera3.baseFov = stored.fov;
    this.audio = new FlightAudioComponent();
    if (stored.audio) this.audio.setVolumes(stored.audio);
    this.interact = new CockpitInteractionComponent({ cockpit: this.cockpit, display: this.display, camera: this.camera, dom: window, actions: (a) => this.action(a), input: this.input });
    this.effects = new Effects(this.scene);
    this.weapons = new Weapons(this);
    this.coop = new Coop(this);
    this.hud = new HUD($('hud'), this.hudSettings);
    this.settingsUI = new SettingsUI(this);
    this.coach = new Coach(this);

    this.units = [];
    this.playerPos = new THREE.Vector3();
    this.heliVel = new THREE.Vector3();
    this.player = { dead: false };
    this.stats = { shots: 0, missiles: 0, kills: 0 };
    this.state = 'menu';
    this.paused = false;
    this.cmTimer = 0;
    this.jettArm = 0;
    this.radioOpen = false; this.radioSel = 0;

    this.buildComposer();
    this.applyGraphics();
    addEventListener('resize', () => this.resize());
    this.resize();
    this.setupMenus();
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
    this.showMenu();
    $('loading').textContent = 'HELI STRIKE · Gelände, Wälder und Himmel werden geladen …';
    const done = () => { $('loading').hidden = true; };
    this.world.ready.then(done, done);
    setTimeout(done, 20000);
    window.__hs = this; // test / debug hook
  }

  fillMissionList() {
    const done = load('hs.missionsDone', []);
    const el = $('optMission');
    el.innerHTML = MISSIONS.map((m, i) => `<option value="${m.id}">${i + 1}. ${m.name} – ${m.sub}${done.includes(m.id) ? ' ✔' : ''}</option>`).join('');
    el.value = MISSIONS.some((m) => m.id === this.opts.mission) ? this.opts.mission : 'mountain';
    this.showBriefing();
  }

  showBriefing() {
    const m = MISSIONS.find((x) => x.id === $('optMission').value) || MISSIONS[0];
    $('briefTitle').textContent = m.title;
    const ol = $('briefList'); ol.innerHTML = '';
    for (const line of m.brief) { const li = document.createElement('li'); li.textContent = line; ol.appendChild(li); }
  }

  // ------------------------------------------------------------ settings
  restoreAssist(a) {
    const as = this.sim.assist;
    if (a.custom && a.cfg) { for (const f of ASSIST_FUNCS) if (a.cfg[f]) as.cfg[f] = { ...a.cfg[f] }; as.level = a.level || 2; as.custom = true; }
    else if (a.level) as.applyLevel(a.level);
  }

  saveSettings() {
    const as = this.sim.assist;
    save('hs.settings', {
      gfx: this.gfx, hud: this.hudSettings, opts: this.opts, audio: this.audio.vol, fov: this.camera3.baseFov,
      assist: { level: as.level, custom: as.custom, cfg: as.cfg },
    });
  }

  buildComposer() {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.55, 3.2);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  applyGraphics() {
    const q = this.gfx.quality;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(1.5, devicePixelRatio) : q === 'medium' ? 1 : 0.75);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.renderTarget1.samples = this.composer.renderTarget2.samples = q === 'low' || new URLSearchParams(location.search).get('msaa') === '0' ? 0 : 4;
    this.bloom.enabled = q === 'high';
    this.renderer.shadowMap.enabled = q !== 'low';
    this.world.sun.castShadow = q !== 'low';
    this.resize();
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer?.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.hud.resize();
  }

  buildTerrainSamples() {
    const s = [];
    for (let z = -MAP.half; z <= MAP.half; z += 250) for (let x = -MAP.half; x <= MAP.half; x += 250) s.push({ x, z, h: this.terrain.height(x, z) });
    this.tSamples = s;
  }

  terrainSamples(pos, range) { return this.tSamples.filter((t) => Math.abs(t.x - pos.x) < range && Math.abs(t.z - pos.z) < range); }

  // ------------------------------------------------------------ menus
  setupMenus() {
    const sel = (id, items, val) => { const el = $(id); el.innerHTML = items.map(([v, t]) => `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${t}</option>`).join(''); return el; };
    sel('optLoadout', LOADOUTS.map((l) => [l.id, l.label]), this.opts.loadout);
    sel('optWeather', Object.values(WEATHER).map((w) => [w.id, w.label]), this.opts.weather);
    sel('optAssist', [1, 2, 3, 4].map((n) => [n, `${n} – ${ASSIST_LEVELS[n].label}`]), this.opts.assist);
    $('optStart').value = this.opts.start; $('optFuel').value = String(this.opts.fuel);
    this.fillMissionList();
    $('optModel').value = this.opts.model;
    const modelHint = () => { $('modelDesc').textContent = $('optModel').value === 'arcade' ? 'Einfach wie in Stahlfalke: Stick = Neigung, loslassen bremst und richtet auf, Höhenregler = Steigen/Sinken. Keine Leistungsgrenzen.' : 'Volle Hubschrauber-Simulation mit Drehmoment, Rotordrehzahl und Flughilfen-Stufen.'; $('optAssist').closest('label').style.opacity = $('optModel').value === 'arcade' ? 0.45 : 1; };
    $('optModel').addEventListener('change', modelHint); modelHint();
    $('optMission').addEventListener('change', () => this.showBriefing());
    const desc = () => { $('loadoutDesc').textContent = LOADOUTS.find((l) => l.id === $('optLoadout').value).desc; };
    $('optLoadout').addEventListener('change', desc); desc();
    $('btnStart').addEventListener('click', () => this.startMission());
    $('btnQuick').addEventListener('click', () => {
      $('optLoadout').value = 'standard'; $('optWeather').value = 'clear'; $('optStart').value = 'hot'; $('optAssist').value = '1'; $('optFuel').value = '0.85'; $('optModel').value = 'arcade';
      this.input.helpers.coach = true; this.input.persist();
      this.startMission();
    });
    this.setupCoopUI();
    // radio menu can be operated by tapping / clicking
    $('radioMenu').addEventListener('click', (e) => {
      const tx = e.target.closest('[data-tx]'), ch = e.target.closest('[data-ch]');
      if (tx) { const o = this.mission.radioOptions()[Number(tx.dataset.tx)]; if (o) { this.mission.transmit(o[1]); this.toggleRadio(false); } }
      else if (ch) { this.mission.radio.preset = Number(ch.dataset.ch); this.radioSel = 0; this.renderRadio(); this.audio.burst('click'); }
      else if (e.target.closest('[data-close]')) this.toggleRadio(false);
    });
    $('btnSettings').addEventListener('click', () => this.settingsUI.open('assist'));
    $('btnControls').addEventListener('click', () => this.settingsUI.open('controls'));
    $('btnResume').addEventListener('click', () => this.setPaused(false));
    $('btnPauseSettings').addEventListener('click', () => { $('pause').hidden = true; this.settingsUI.open('assist', () => { $('pause').hidden = false; }); });
    $('btnRestart').addEventListener('click', () => this.startMission());
    $('btnQuit').addEventListener('click', () => this.showMenu());
    $('btnAgain').addEventListener('click', () => this.startMission());
    $('btnNext').addEventListener('click', () => {
      const i = MISSIONS.findIndex((m) => m.id === $('optMission').value);
      if (i >= 0 && i < MISSIONS.length - 1) { $('optMission').value = MISSIONS[i + 1].id; this.showBriefing(); }
      this.startMission();
    });
    $('btnMenu2').addEventListener('click', () => this.showMenu());
    this.canvas.addEventListener('click', () => { if (this.state === 'play' && !this.paused && !this.interact.active) this.lockPointer(); });
    document.addEventListener('pointerlockchange', () => {
      // the browser releases the lock on Esc: treat that as "pause"
      if (!document.pointerLockElement && this.hadLock && this.state === 'play' && !this.paused && !this.interact.active && !this.ignoreUnlock) this.setPaused(true);
      this.hadLock = !!document.pointerLockElement;
      this.ignoreUnlock = false;
    });
  }

  // ------------------------------------------------------------ co-op lobby
  setupCoopUI() {
    const C = this.coop, code = $('coopCode'), join = $('coopJoin'), seatsEl = $('coopSeats'), status = $('coopStatus');
    let stored = null; try { stored = localStorage.getItem('hs.coopCode'); } catch { /* none */ }
    code.value = stored || `falke-${Math.floor(100 + Math.random() * 900)}`;
    join.addEventListener('click', async () => {
      if (C.active) { await C.leave(); return; }
      join.disabled = true; status.classList.remove('warn'); status.textContent = 'Verbinde …';
      try { await C.join(code.value); try { localStorage.setItem('hs.coopCode', C.code); } catch { /* private mode */ } code.value = C.code; }
      catch (e) { status.classList.add('warn'); status.textContent = e.message; }
      join.disabled = false;
    });
    seatsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-seat]'); if (b) C.takeSeat(b.dataset.seat); });
    let names = {}, nameKey = '';
    const render = async () => {
      join.textContent = C.active ? 'Verlassen' : 'Beitreten';
      code.disabled = C.active;
      seatsEl.hidden = !C.active;
      if (!C.active) { if (!status.classList.contains('warn')) status.textContent = 'Nicht verbunden.'; return; }
      const occ = C.seating();
      const ids = Object.values(occ).map((p) => p.by).filter(Boolean).sort().join(',');
      if (ids !== nameKey) { nameKey = ids; names = await C.names(Object.values(occ)); }
      const who = (p) => { if (!p) return 'frei'; if (p.sameTab) return 'du'; const n = p.by && names[p.by]?.name; return n || 'Mitspieler'; };
      const seatBtn = (s) => { const p = occ[s]; const mine = p?.sameTab; return `<button class="seat${mine ? ' mine' : ''}" data-seat="${s}" ${p && !mine ? 'disabled' : ''}><span>${s.endsWith('p') ? 'Pilot' : 'Schütze'}</span><span class="who"></span></button>`; };
      seatsEl.innerHTML = ['a1', 'a2'].map((h) => `<div class="heliCard"><h3>Apache ${h[1]}</h3>${seatBtn(h + 'p')}${seatBtn(h + 'g')}</div>`).join('');
      for (const s of SEATS) seatsEl.querySelector(`[data-seat="${s}"] .who`).textContent = who(occ[s]);
      status.classList.remove('warn');
      const n = C.peers().length;
      status.textContent = !C.seat ? `Verbunden mit Einsatz »${C.code}« (${n} ${n === 1 ? 'Person' : 'Personen'} da). Wähle einen Platz.`
        : C.isHost ? 'Du bist Einsatzleiter. Starte mit »Schnellstart« oder »Einsatz mit diesen Optionen starten«, sobald alle sitzen.'
          : occ.a1p ? `Du bist ${SEAT_LABEL[C.seat]}. Warte auf den Start durch Apache 1 · Pilot.` : `Du bist ${SEAT_LABEL[C.seat]}. Apache 1 · Pilot ist noch frei – ohne ihn startet kein Einsatz.`;
    };
    C.onChange(() => render());
    setInterval(() => { if (!$('menu').hidden) render(); }, 700);
  }

  lockPointer() { if (this.input.touch?.wanted()) return; try { const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* not allowed */ } }
  unlockPointer() { if (document.pointerLockElement) { this.ignoreUnlock = true; document.exitPointerLock(); } }

  makeApache() { return makeApacheModel(); }

  showMenu() {
    this.state = 'menu'; this.paused = false;
    if (this.coop.inGame) { this.coop.inGame = false; for (const id of ['a1', 'a2']) this.coop.dropRemote(id); }
    for (const id of ['pause', 'debrief', 'settings']) $(id).hidden = true;
    $('menu').hidden = false; $('radioMenu').hidden = true;
    this.unlockPointer();
    this.interact.setActive(false);
    // idle scene: helicopter on the pad, orbit camera
    if (!this.started) { this.resetHeli(); this.started = true; }
    this.camera3.mode = 'orbit';
  }

  setPaused(p) {
    if (this.state !== 'play') return;
    this.paused = p;
    $('pause').hidden = !p;
    if (p) {
      this.unlockPointer();
      $('pauseLog').innerHTML = [...this.sim.damage.log.map((l) => l.text), ...this.mission.log.slice(-6).reverse().map((l) => l.text)].slice(0, 12).map((t) => `<div>${t}</div>`).join('');
      if (this.coop.inGame) $('pauseLog').insertAdjacentHTML('afterbegin', '<div style="color:var(--amber)">KOOP: Das Spiel läuft für alle weiter – dein Apache fliegt mit Flughilfe weiter.</div>');
    } else if (!this.interact.active) this.lockPointer();
  }

  resetHeli() {
    const fob = SITES.fob;
    for (const u of this.units) this.scene.remove(u.root);
    this.units = [];
    for (const o of this.missionObjects) this.scene.remove(o);
    this.missionObjects = [];
    if (this.effects?.burning) this.effects.burning.length = 0;
    this.sim.flightModel = this.opts.model === 'sim' ? 'sim' : 'arcade';
    this.weapons.reset();
    this.atm.setWeather(WEATHER[this.opts.weather] || WEATHER.clear);
    this.world.setWeather(this.atm.weather);
    const keepAssist = { level: this.sim.assist.level, custom: this.sim.assist.custom, cfg: structuredClone(this.sim.assist.cfg) };
    const px = fob.x - 8 + (this.coop.inGame && this.coop.heliId === 'a2' ? 32 : 0), pz = fob.z + 4;
    this.sim.reset({ x: px, z: pz, heading: 20, ground: this.terrain.height(px, pz), enginesRunning: this.opts.start !== 'cold', loadout: this.opts.loadout, fuelFrac: Number(this.opts.fuel) });
    this.restoreAssist(keepAssist);
    this.sim.phys.computeOutputs(this.atm, null);
    this.model.setStores(this.sim.phys.stations);
    this.mission = createMission(this, this.opts.mission);
    this.mission.spawn();
    this.player.dead = false;
    this.stats = { shots: 0, missiles: 0, kills: 0 };
    this.syncModel();
  }

  // co-op: a non-host follows the host's start with the host's options
  startCoopMission(o) {
    if (!o || typeof o !== 'object') return;
    const pick = (id, v, ok) => { if (ok.includes(String(v))) $(id).value = String(v); };
    pick('optLoadout', o.loadout, LOADOUTS.map((l) => l.id)); pick('optWeather', o.weather, Object.keys(WEATHER));
    pick('optStart', o.start, ['hot', 'cold']); pick('optFuel', o.fuel, ['1', '0.85', '0.6', '0.35']);
    pick('optMission', o.mission, MISSIONS.map((m) => m.id)); pick('optModel', o.model, ['arcade', 'sim']);
    this.startMission({ helis: o.helis === 2 ? 2 : 1, fromHost: true });
  }

  async startMission(extra = {}) {
    const C = this.coop;
    if (C.active && C.seat && !C.isHost && !extra.fromHost) { this.coopNote('Den Einsatz startet der Pilot von Apache 1 – du steigst automatisch ein.'); return; }
    this.opts = { loadout: $('optLoadout').value, weather: $('optWeather').value, start: $('optStart').value, assist: Number($('optAssist').value), fuel: Number($('optFuel').value), mission: $('optMission').value, model: $('optModel').value };
    if (C.active && C.seat) {
      C.beginMission();
      if (C.isHost) this.opts = { ...this.opts, ...C.hostStart(this.opts) };
      else this.opts.helis = extra.helis || 1;
      if (!C.isHost) this.opts.assist = Number($('optAssist').value);
    } else if (C.active) C.inGame = false;
    if (this.state === 'menu') this.sim.assist.applyLevel(this.opts.assist);
    this.saveSettings();
    for (const id of ['menu', 'pause', 'debrief', 'settings']) $(id).hidden = true;
    this.resetHeli();
    this.camera3.mode = 'cockpit'; this.camera3.center();
    this.state = 'play'; this.paused = false;
    await this.audio.start();
    this.lockPointer();
    this.hud.messages.length = 0; this.hud.radio.length = 0;
    const meta = MISSIONS.find((m) => m.id === this.opts.mission) || MISSIONS[0];
    this.hud.message(this.opts.start === 'cold' ? 'KALTSTART: Taste I oder Startknopf links' : meta.title, 4);
    if (C.isGunner) this.hud.message(`${SEAT_LABEL[C.seat].toUpperCase()}: ZIELEN UND FEUERN`, 5);
    else if (meta.id === 'mountain') this.radioMessage('TURM', 'Turm Falke: Rotor 1, Funkcheck. Abflug auf Anforderung (Funk, Kanal 1).', 6);
    this.coach.start();
  }

  onMissionEnd(r) {
    setTimeout(() => {
      if (this.state !== 'play') return;
      this.state = 'debrief';
      this.unlockPointer(); this.interact.setActive(false);
      $('debrief').hidden = false;
      $('debriefTitle').textContent = r.success ? 'EINSATZ ERFOLGREICH' : 'EINSATZ GESCHEITERT';
      if (r.success) { const done = load('hs.missionsDone', []); if (!done.includes(this.opts.mission)) { done.push(this.opts.mission); save('hs.missionsDone', done); this.fillMissionList(); } }
      const idx = MISSIONS.findIndex((m) => m.id === this.opts.mission);
      $('btnNext').hidden = !(r.success && idx >= 0 && idx < MISSIONS.length - 1);
      const obj = this.mission.objectives.map((o) => `<div>${o.done ? (o.partial ? '◐' : '✔') : '✘'} ${o.text}</div>`).join('');
      $('debriefBody').innerHTML = `${r.cause ? `<p class="hint">Ursache: ${r.cause}</p>` : ''}<div class="log" style="color:var(--text)">${obj}</div>
        <p class="hint">Einsatzzeit ${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')} · Ziele zerstört ${this.stats.kills}${this.mission.st ? ` · Gerettet ${this.mission.st.rescued}` : ''} · Hellfire ${this.stats.missiles} · Schuss 30 mm ${this.stats.shots} · Zustand ${Math.round(this.sim.damage.overall() * 100)} %</p>`;
    }, r.success ? 1500 : 3500);
  }

  // ------------------------------------------------------------ messages
  hudMessage(t, d = 2) { this.hud.message(t, d); }
  radioMessage(from, text, dur = 5, fromNet = false) {
    this.hud.radioLine(from, text, dur); this.audio.radio(false);
    if (!fromNet && this.coop.isHost && this.coop.inGame) this.coop.pushRadio(from, text, dur);
  }

  coopNote(t) { const el = $('coopStatus'); if (el) { el.textContent = t; el.classList.add('warn'); } this.hudMessage(t, 3); }

  distToPlayer(p) { return p.distanceTo(this.playerPos); }

  onUnitKilled(u) {
    this.stats.kills++;
    if (this.weapons.lock === u) this.weapons.lock = null;
    this.hudMessage(`${u.name} ZERSTÖRT`, 2);
  }

  playerHit(local, dmg, kind) {
    if (this.player.dead) return;
    this.sim.damage.applyHit(local, dmg, kind);
    this.camera3.shake = Math.max(this.camera3.shake, Math.min(3, dmg / 20));
    this.audio.burst('impact', 0.8);
    this.input.rumble(Math.min(1, dmg / 60), 160);
  }

  // ------------------------------------------------------------ actions (keys + cockpit)
  action(a) {
    const sim = this.sim, as = sim.assist, ph = sim.phys, d = sim.damage;
    const lv = { OFF: 'IDLE', IDLE: 'FLY', FLY: 'FLY' }, lvDown = { FLY: 'IDLE', IDLE: 'OFF', OFF: 'OFF' };
    const click = () => this.audio.burst('click');
    const m = a.match(/^assistStr:(\w+):([+-])$/);
    if (m) { as.setFunction(m[1], { strength: as.cfg[m[1]].strength + (m[2] === '+' ? 0.1 : -0.1) }); click(); return; }
    if (a.startsWith('assist.')) {
      const f = a.slice(7);
      as.toggleFunction(f); this.display.ui.selAssist = f; click();
      this.hudMessage(`${ASSIST_LABELS[f]}: ${as.cfg[f].enabled ? 'EIN' : 'AUS'}`, 1.5);
      return;
    }
    switch (a) {
      case 'click': click(); break;
      case 'assistCycle': { const n = as.cycleLevel(); this.hudMessage(`ASSISTENZ ${n}: ${ASSIST_LEVELS[n].label.toUpperCase()}`, 2); click(); break; }
      case 'assistStrUp': case 'assistStrDown': { const f = this.display.ui.selAssist; as.setFunction(f, { strength: as.cfg[f].strength + (a === 'assistStrUp' ? 0.1 : -0.1) }); click(); break; }
      case 'trimReset': as.trim = { pitch: 0, roll: 0, yaw: 0 }; this.hudMessage('TRIMMUNG ZURÜCKGESETZT', 1.2); break;
      case 'fltHover': this.display.ui.hoverMode = !this.display.ui.hoverMode; break;
      case 'fltAltSrc': this.display.ui.altSrc = this.display.ui.altSrc === 'BARO' ? 'RAD' : 'BARO'; break;
      case 'ack': case 'ackWarning': case 'ackCaution': d.acknowledge(a === 'ackWarning' ? 'warning' : a === 'ackCaution' ? 'caution' : null); click(); break;
      case 'tsdRangeUp': this.display.ui.tsdRange = Math.min(20000, this.display.ui.tsdRange * 2); break;
      case 'tsdRangeDown': this.display.ui.tsdRange = Math.max(1250, this.display.ui.tsdRange / 2); break;
      case 'tsdThreats': this.display.ui.tsdThreats = !this.display.ui.tsdThreats; break;
      case 'tsdOrient': this.display.ui.tsdNorthUp = !this.display.ui.tsdNorthUp; break;
      case 'wpNext': this.mission.current = Math.min(this.mission.waypoints.length - 1, this.mission.current + 1); break;
      case 'wpPrev': this.mission.current = Math.max(0, this.mission.current - 1); break;
      case 'wpnGun': this.weapons.select('gun'); break;
      case 'wpnRocket': this.weapons.select('rkt'); break;
      case 'wpnMissile': this.weapons.select('msl'); break;
      case 'masterArm': sim.sys.masterArm = !sim.sys.masterArm; click(); this.hudMessage(sim.sys.masterArm ? 'MASTER ARM' : 'MASTER SAFE', 1.2); break;
      case 'lock': this.weapons.toggleLock(); break;
      case 'gunBurst': this.weapons.cycleBurst(); break;
      case 'rocketSalvo': this.weapons.cycleSalvo(); break;
      case 'sightMode': this.weapons.toggleSight(); break;
      case 'cmAuto': sim.sys.cmAuto = !sim.sys.cmAuto; click(); break;
      case 'jettison':
        if (this.jettArm > 0) { const n = ph.jettison(); this.model.setStores(ph.stations); this.hudMessage(n ? `NOTABWURF: ${n} STATIONEN` : 'NICHTS ABZUWERFEN', 2); this.jettArm = 0; this.display.ui.jettArmed = false; this.audio.burst('thud'); }
        else { this.jettArm = 3; this.display.ui.jettArmed = true; this.hudMessage('NOTABWURF? ERNEUT DRÜCKEN', 2.5); this.audio.beep(900, 0.1); }
        break;
      case 'startEngines': if (sim.beginStartSequence()) { this.hudMessage('STARTAUTOMATIK LÄUFT', 2); click(); } break;
      case 'eng1': case 'eng1Up': ph.setEngineLever(0, lv[ph.engines[0].lever]); click(); break;
      case 'eng2': case 'eng2Up': ph.setEngineLever(1, lv[ph.engines[1].lever]); click(); break;
      case 'eng1Click': case 'eng2Click': { const i = a === 'eng1Click' ? 0 : 1; ph.setEngineLever(i, { OFF: 'IDLE', IDLE: 'FLY', FLY: 'IDLE' }[ph.engines[i].lever]); click(); this.hudMessage(`TW ${i + 1}: ${ph.engines[i].lever}`, 1.2); break; }
      case 'eng1Down': ph.setEngineLever(0, lvDown[ph.engines[0].lever]); click(); break;
      case 'eng2Down': ph.setEngineLever(1, lvDown[ph.engines[1].lever]); click(); break;
      case 'fire1': case 'fire2': { const i = a === 'fire1' ? 0 : 1; const p = d.pullFireHandle(i); this.hudMessage(`FEUERGRIFF ${i + 1} ${p ? 'GEZOGEN' : 'EINGESCHOBEN'}`, 1.5); this.audio.burst('thud', 0.6); break; }
      case 'dischPri': case 'dischRes': { const r = d.discharge(a === 'dischPri' ? 'pri' : 'res'); this.hudMessage(r.ok ? (r.out ? 'FEUER GELÖSCHT' : 'FLASCHE ENTLADEN – FEUER BRENNT') : `LÖSCHEN: ${r.reason}`, 2.5); click(); break; }
      case 'parkBrake': sim.sys.parkBrake = !sim.sys.parkBrake; click(); this.hudMessage(sim.sys.parkBrake ? 'PARKBREMSE GESETZT' : 'PARKBREMSE GELÖST', 1.2); break;
      case 'landingLight': sim.sys.landingLight = !sim.sys.landingLight; click(); break;
      case 'searchLight': sim.sys.searchLight = !sim.sys.searchLight; click(); break;
      case 'antiCol': sim.sys.antiCollision = !sim.sys.antiCollision; click(); break;
      case 'radioMenu': this.toggleRadio(); break;
      case 'radioNext': this.mission.radio.preset = (this.mission.radio.preset + 1) % RADIO_PRESETS.length; click(); this.renderRadio(); break;
      case 'radioPrev': this.mission.radio.preset = (this.mission.radio.preset + RADIO_PRESETS.length - 1) % RADIO_PRESETS.length; click(); this.renderRadio(); break;
      case 'bit': this.display.bitResult = sim.checklist(); click(); break;
      default: break;
    }
  }

  // ------------------------------------------------------------ radio menu
  toggleRadio(force) {
    this.radioOpen = force ?? !this.radioOpen;
    this.radioSel = 0;
    $('radioMenu').hidden = !this.radioOpen;
    if (this.radioOpen) this.renderRadio();
  }

  renderRadio() {
    if (!this.radioOpen) return;
    const p = RADIO_PRESETS[this.mission.radio.preset];
    const opts = this.mission.radioOptions();
    $('radioMenu').innerHTML = `<h3>FUNK · ${p.name} ${p.freq}</h3>${opts.map(([t], i) => `<div class="rtx${i === this.radioSel ? ' sel' : ''}" data-tx="${i}"><span class="k">${i + 1}</span>${t}</div>`).join('')}
      <div class="rch">${RADIO_PRESETS.map((r, i) => `<button class="${i === this.mission.radio.preset ? 'on' : ''}" data-ch="${i}">${i + 1} ${r.name.split(' ')[0]}</button>`).join('')}</div>
      <div class="ch"><span class="k">F1–F4</span>Kanal wechseln · <span class="k">R</span><button class="rclose" data-close="1">schließen</button></div>`;
  }

  handleRadioInput(st) {
    const opts = this.mission.radioOptions();
    for (let i = 0; i < 4; i++) {
      if (st.pressed.has('radio' + (i + 1))) { this.mission.radio.preset = i; this.radioSel = 0; this.renderRadio(); this.audio.burst('click'); }
    }
    const digits = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];
    digits.forEach((code, i) => { if (this.input.raw.keys.has(code) && !this.radioDigit?.[i] && opts[i]) { this.mission.transmit(opts[i][1]); this.toggleRadio(false); } });
    this.radioDigit = digits.map((c) => this.input.raw.keys.has(c));
    if (st.pressed.has('zoomIn')) { this.radioSel = (this.radioSel + opts.length - 1) % opts.length; this.renderRadio(); }
    if (st.pressed.has('zoomOut')) { this.radioSel = (this.radioSel + 1) % opts.length; this.renderRadio(); }
    if (st.device === 'pad' && st.pressed.has('click') && opts[this.radioSel]) { this.mission.transmit(opts[this.radioSel][1]); this.toggleRadio(false); }
  }

  // ------------------------------------------------------------ main loop
  frame() {
    const now = performance.now();
    const raw = (now - this.last) / 1000;
    let dt = Math.min(0.1, raw);
    this.last = now;
    this.fpsAvg = this.fpsAvg ? this.fpsAvg * 0.95 + (1 / Math.max(raw, 1e-3)) * 0.05 : 60;
    if (this.fixedDt) dt = this.fixedDt;
    const st = this.input.update(dt);
    this.lastDt = dt;
    if (this.coop.isGunner) {
      // gunner: the flight controls move the sight instead
      st.look.padX = st.look.padX || st.pilot.roll; st.look.padY = st.look.padY || -st.pilot.pitch;
      st.pilot = { ...st.pilot, pitch: 0, roll: 0, yaw: 0, collectiveRate: 0 };
    }
    this.coop.update(dt);
    if (this.state === 'play' && st.pressed.has('pause')) {
      if (this.radioOpen) this.toggleRadio(false);
      else if (this.interact.active) this.setInteract(false);
      else this.setPaused(!this.paused);
    }
    const running = this.state === 'play' && (!this.paused || this.coop.inGame); // no pause in co-op
    const tc = this.input.touch;
    if (tc) {
      const ph = this.sim.phys;
      tc.sync(running && !this.player.dead, {
        needStart: !this.coop.isGunner && !ph.engines.every((e) => e.running && e.lever === 'FLY') && !this.sim.startSeq, gunner: this.coop.isGunner,
        safe: !this.sim.sys.masterArm, weapon: { gun: 'KANONE', rkt: 'RAKETEN', msl: 'HELLFIRE' }[this.weapons.selected],
      });
      if (tc.zoomChanged) { tc.zoomChanged = false; this.camera3.zoom = [1, 2, 5][tc.zoomLevel]; }
      this.touchFlight();
    }
    if (running) this.update(dt, st);
    else if (this.state !== 'play') { this.sim.phys.computeOutputs(this.atm, null); this.camera3.orbit.yaw += dt * 0.08; }
    this.coach.update(dt, running && !this.player.dead && this.state === 'play' && !this.coop.isGunner);
    this.render(dt, st, running);
  }

  // one-stick touch layout: height above the ground, looking 2 and 4 s ahead along the flight path
  touchFlight() {
    const tc = this.input.touch, ph = this.sim.phys;
    if (!tc) return;
    const o = ph.out, P = ph.pos, V = ph.vel;
    const here = this.terrain.height(P.x, P.z), gearOff = o.agl - (P.y - here);
    let ground = here;
    for (const k of [1, 2, 3, 5]) ground = Math.max(ground, this.terrain.height(P.x + V.x * k, P.z + V.z * k));
    const rise = (this.terrain.height(P.x + V.x * 1.5, P.z + V.z * 1.5) - here) / 1.5; // m/s the ground comes up under us
    const A = this.sim.assist.cfg.altitude, arcade = this.sim.flightModel === 'arcade';
    tc.flight = { agl: o.agl, clearance: Math.min(o.agl, P.y - ground + gearOff), rise, gs: Math.hypot(V.x, V.z), torque: arcade ? 0 : o.torque, vs: o.vs, onGround: !!o.weightOnWheels, vsCmd: arcade || (A.enabled && A.strength >= 0.8), vsUp: arcade ? 12 : 7, vsDn: arcade ? 10 : 6 };
    this.weapons.autoAim = tc.enabled;
  }

  // Test hook: advance the game deterministically without rendering every step
  advance(seconds, dt = 1 / 60) {
    const n = Math.round(seconds / dt);
    let st;
    for (let i = 0; i < n; i++) {
      this.touchFlight();
      st = this.input.update(dt);
      if (this.state === 'play' && !this.paused) this.update(dt, st);
    }
    return st;
  }

  setInteract(on) {
    this.interact.setActive(on);
    $('interactHint').hidden = !on;
    $('interactKey').textContent = this.input.label('interact') || 'Tab';
    if (on) this.unlockPointer(); else this.lockPointer();
  }

  update(dt, st) {
    const sim = this.sim;
    // ---- discrete actions
    const P = st.pressed;
    if (P.has('interact')) this.setInteract(!this.interact.active);
    if (P.has('radioMenu')) this.toggleRadio();
    const radio = this.radioOpen;
    if (radio) this.handleRadioInput(st);
    const map = {
      weaponNext: () => this.weapons.next(), lockTarget: () => this.weapons.toggleLock(), masterArm: () => this.action('masterArm'),
      trimReset: () => this.action('trimReset'), assistCycle: () => this.action('assistCycle'), view: () => { const m = this.camera3.toggle(); this.hudMessage({ cockpit: 'COCKPIT', chase: 'AUSSENKAMERA (FOLGEN)', orbit: 'AUSSENKAMERA (FREI)' }[m], 1.2); },
      ackCaution: () => this.action('ack'), startEngines: () => this.action('startEngines'), parkBrake: () => this.action('parkBrake'), landingLight: () => this.action('landingLight'),
      mfdLeft: () => this.cyclePage('L'), mfdRight: () => this.cyclePage('R'), jettison: () => this.action('jettison'), hudToggle: () => { this.hudSettings.enabled = !this.hudSettings.enabled; },
      flare: () => { if (this.weapons.dropFlares()) this.hudMessage('TÄUSCHKÖRPER', 0.8); },
    };
    if (!radio) {
      map.weaponGun = () => this.weapons.select('gun'); map.weaponRocket = () => this.weapons.select('rkt'); map.weaponMissile = () => this.weapons.select('msl');
    }
    for (const [k, fn] of Object.entries(map)) if (P.has(k)) fn();
    if (this.jettArm > 0) { this.jettArm -= dt; if (this.jettArm <= 0) this.display.ui.jettArmed = false; }

    // ---- simulation
    this.atm.update(dt);
    if (this.coop.isGunner) {
      // the pilot flies: our Apache is mirrored from the network (Coop.update)
      if (this.player.dead && !this.wasDead) { this.hudMessage('APACHE ABGESCHOSSEN', 5); this.camera3.mode = 'orbit'; }
      this.wasDead = this.player.dead;
      this.syncModel();
    } else {
    const pilot = { ...st.pilot };
    if (this.interact.active && st.device === 'pad') { pilot.pitch = 0; pilot.roll = 0; } // right stick drives the cursor
    if (this.player.dead) { pilot.pitch = pilot.roll = pilot.yaw = 0; pilot.collectiveRate = -1; }
    sim.ext.missile = this.weapons.missileWarning;
    sim.ext.radarLock = this.units.some((u) => u.alive && u.engaged && u.type !== 'manpads');
    sim.step(dt, pilot, this.atm);
    if (sim.phys.events.some((e) => e.type === 'jettison')) this.model.setStores(sim.phys.stations);
    for (const e of sim.damage.newEvents) if (e.level === 'warning') this.input.rumble(0.6, 250);
    if (sim.damage.destroyed && !this.player.dead) {
      this.player.dead = true;
      this.effects.explosion(new THREE.Vector3(sim.phys.pos.x, sim.phys.pos.y, sim.phys.pos.z), 1.5);
      this.audio.burst('explosion', 1);
      this.hudMessage(`ABSTURZ: ${sim.damage.destroyCause}`, 5);
      this.camera3.mode = 'orbit';
    }
    this.syncModel();
    }

    // ---- weapons, countermeasures
    if (P.has('fire') && !sim.sys.masterArm && this.input.helpers.autoArm && !this.interact.active && !radio && !this.player.dead) this.action('masterArm');
    const firing = st.held.has('fire') && !this.interact.active && !radio;
    this.weapons.update(dt, st, firing);
    this.cmTimer -= dt;
    if (this.weapons.missileWarning && sim.sys.cmAuto && this.cmTimer <= 0) { this.cmTimer = 1.1; this.weapons.dropFlares(); }

    // ---- world
    const C = this.coop, authority = !C.inGame || C.isHost;
    if (authority) { for (const u of this.units) u.update(dt, this); this.mission.update(dt); }
    else { for (const u of this.units) { if (u.air) { u.netDriven = true; u.updateAir(dt, this); } else u.aimVisual(this); } this.mission.visual?.(dt); this.mission.time += dt; if (this.mission.radio.txT > 0 && (this.mission.radio.txT -= dt) <= 0) this.mission.radio.tx = false; }
    if (this.mission.radio) this.mission.radio.tx = this.mission.radio.tx || false;
    // downwash & damage smoke
    const o = sim.phys.out;
    if (o.agl < 30 && o.nr > 0.5) this.effects.downwash(new THREE.Vector3(o.pos.x, o.ground, o.pos.z), (1 - o.agl / 30) * o.nr, new THREE.Vector3(o.wind.x, 0, o.wind.z));
    const dmg = sim.damage;
    if (dmg.fire[0] || dmg.fire[1] || dmg.overall() < 0.6) {
      const side = dmg.fire[0] ? -1 : 1;
      const p = sim.toWorld({ x: side * 0.95, y: 0.9, z: 1.6 });
      this.effects.smoke(new THREE.Vector3(p.x, p.y, p.z), this.heliVel.clone().multiplyScalar(0.3), dmg.fire[0] || dmg.fire[1] ? 1 : 0.4, dmg.fire[0] || dmg.fire[1] ? 0x1a1816 : 0x55524e);
    }
  }

  cyclePage(side) {
    const pages = ['FLT', 'TSD', 'WPN', 'ENG', 'FUEL', 'SYS'];
    this.display.setPage(side, pages[(pages.indexOf(this.display.page[side]) + 1) % pages.length]);
    this.audio.burst('click');
  }

  syncModel() {
    const p = this.sim.phys;
    this.heli.position.set(p.pos.x, p.pos.y, p.pos.z);
    this.heli.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w);
    this.playerPos.set(p.pos.x, p.pos.y, p.pos.z);
    this.heliVel.set(p.vel.x, p.vel.y, p.vel.z);
  }

  render(dt, st, running) {
    const sim = this.sim, o = sim.phys.out, m = this.model;
    // rotor animation
    this.rotorAngle = (this.rotorAngle || 0) + dt * sim.phys.omegaR;
    const fast = o.nr > 0.6;
    const inCockpit = this.camera3.mode === 'cockpit' && this.state === 'play';
    m.update({ nr: o.nr, angle: this.rotorAngle, cockpit: inCockpit, thrust: Math.min(1, o.torque || 0.5) });
    for (const b of m.rotor.children) b.visible = !fast || !inCockpit ? true : (Math.floor(this.rotorAngle * 3) % 2 === 0);
    m.antiCol.visible = sim.sys.antiCollision && Math.floor(performance.now() / 600) % 2 === 0;
    m.landLight.intensity = sim.sys.landingLight ? 1800 : 0;
    // camera
    const cockpitView = this.camera3.mode === 'cockpit' && this.state === 'play';
    m.setCockpitView(cockpitView, this.coop.isGunner);
    const accelB = sim.phys.accel ? sim.phys.q.invRotate(sim.phys.accel) : { x: 0, y: 0, z: 0 };
    this.camera3.update(dt, {
      st: running ? st : { look: { dx: 0, dy: 0, padX: 0, padY: 0 }, pressed: new Set() },
      heliQuat: this.heli.quaternion, heliPos: this.heli.position, eyeLocal: (() => { const e = this.coop.eyeLocal || APACHE.cockpit.eye; return new THREE.Vector3(e.x, e.y, e.z); })(),
      vibration: (o.nr > 0.3 ? 0.4 * o.nr : 0) + o.vrs * 3 + (1 - sim.damage.h.mainRotor) * 2 + (o.ias > APACHE.aero.vne * 0.9 ? 1.5 : 0),
      gload: o.gload, accel: accelB, interacting: this.interact.active, ground: (x, z) => this.terrain.height(x, z),
    });
    if (this.state !== 'play') this.cockpit.root.visible = false;
    // displays & interaction (cockpit view)
    const model = buildDisplayModel(this);
    model.radio = { ...RADIO_PRESETS[this.mission.radio.preset], preset: this.mission.radio.preset, tx: this.mission.radio.tx };
    model.missionTime = this.mission.time;
    this.lastModel = model;
    if (cockpitView) {
      this.display.update(dt, model);
      this.interact.update(dt, st, model, sim);
    }
    // audio
    this.audio.update(dt, {
      nr: o.nr, torque: o.torque, engines: sim.phys.engines, airspeed: o.tas, vs: o.vs, interior: cockpitView, rain: this.atm.weather.rain,
      masterWarning: running && sim.damage.masterWarning, masterCaution: running && sim.damage.masterCaution, missile: running && this.weapons.missileWarning,
      lowNr: running && sim.damage.active.has('LOW_NR'),
    });
    // world & effects
    const cockpitCam = this.camera3.mode === 'cockpit' && this.state === 'play';
    this.world.update(dt, this.camera.position, this.atm.weather, this.mission.time, this.heli.position, cockpitCam ? 28 : 60);
    this.effects.light = 0.35 + 0.65 * Math.min(1, this.world.sun.intensity / 7.5);
    this.effects.update(running ? dt : 0, new THREE.Vector3(o.wind.x, o.wind.y, o.wind.z));
    this.renderer.toneMappingExposure += (this.world.exposure - this.renderer.toneMappingExposure) * Math.min(1, dt * 2);
    if (!this.headless) this.composer.render(dt); // headless: logic tests only
    if (this.state === 'play') this.hud.draw(dt, model, this); else this.hud.ctx.clearRect(0, 0, this.hud.cv.width, this.hud.cv.height);
  }
}

function boot() {
  try { new Game(); } catch (e) { $('loading').textContent = 'Fehler beim Start: ' + e.message; console.error(e); }
}
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot); else boot();
export { clamp };
