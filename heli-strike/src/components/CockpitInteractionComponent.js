// CockpitInteractionComponent
// Mouse / gamepad cursor picking of cockpit elements, hover highlight and
// tooltip, click / mouse-wheel operation, and animation of every movable
// control (buttons, toggles, power levers, fire handles, cyclic, collective,
// pedals, warning lights) from the actual simulation state.
import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import { ASSIST_LABELS } from './FlightAssistComponent.js';

const LABELS = {
  masterWarning: ['MASTER WARNING', 'Klick: Warnungen quittieren'],
  masterCaution: ['MASTER CAUTION', 'Klick: Hinweise quittieren'],
  'fire.1': ['FEUERGRIFF TRIEBWERK 1', 'Ziehen: Kraftstoff ab, Löschflasche scharf'],
  'fire.2': ['FEUERGRIFF TRIEBWERK 2', 'Ziehen: Kraftstoff ab, Löschflasche scharf'],
  'disch.pri': ['LÖSCHFLASCHE PRIMÄR', 'In gezogenen Feuergriff entladen'],
  'disch.res': ['LÖSCHFLASCHE RESERVE', 'In gezogenen Feuergriff entladen'],
  'eng.1': ['LEISTUNGSHEBEL TW 1', 'Klick/Mausrad: OFF – IDLE – FLY'],
  'eng.2': ['LEISTUNGSHEBEL TW 2', 'Klick/Mausrad: OFF – IDLE – FLY'],
  start: ['STARTAUTOMATIK', 'APU, Triebwerk 1 und 2 anlassen'],
  parkBrake: ['PARKBREMSE', 'Klick: setzen / lösen'],
  masterArm: ['MASTER ARM (geschützt)', 'Waffen scharf / sicher'],
  cmAuto: ['TÄUSCHKÖRPER AUTO/MAN', 'Automatischer Ausstoß bei Raketenwarnung'],
  landingLight: ['LANDESCHEINWERFER', 'Ein / Aus'],
  searchLight: ['SUCHSCHEINWERFER', 'Ein / Aus'],
  antiCol: ['KOLLISIONSLICHT', 'Ein / Aus'],
  jettison: ['NOTABWURF AUSSENLASTEN', 'Zweimal drücken'],
  'radio.preset': ['FUNK-KANALWAHL', 'Klick/Mausrad: Kanal wechseln'],
  'radio.menu': ['FUNK SENDEN', 'Funkmenü öffnen'],
  collective: ['COLLECTIVE', 'Steigen / Sinken'],
  cyclic: ['CYCLIC', 'Neigung / Querlage'],
};

export class CockpitInteractionComponent {
  constructor({ cockpit, display, camera, dom, actions, input }) {
    this.cockpit = cockpit; this.display = display; this.camera = camera; this.dom = dom; this.actions = actions; this.input = input;
    this.ray = new THREE.Raycaster();
    this.ray.far = 2.5;
    this.meshes = cockpit.elements.map((e) => e.mesh);
    this.byId = Object.fromEntries(cockpit.elements.map((e) => [e.id, e]));
    this.active = false;
    this.cursor = { x: 0.5, y: 0.6 };
    this.hover = null;
    this.tooltip = document.getElementById('tooltip');
    this.cursorEl = document.getElementById('cursor');
    this.anim = { lever: [0, 0], fire: [0, 0], toggles: {} };
    dom.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      this.cursor.x = e.clientX / innerWidth; this.cursor.y = e.clientY / innerHeight;
    });
  }

  setActive(on) {
    this.active = on;
    this.cursorEl.hidden = !on;
    if (!on) { this.setHover(null); this.tooltip.hidden = true; }
  }

  setHover(el) {
    if (this.hover === el) return;
    if (this.hover && this.hover.mesh.material.emissive) this.hover.mesh.material.emissive.setHex(this.hover.baseEmissive ?? 0);
    this.hover = el;
    if (el && el.mesh.material.emissive) {
      el.baseEmissive = el.baseEmissive ?? el.mesh.material.emissive.getHex();
      el.mesh.material.emissive.setHex(0x2f5f2f);
    }
  }

  describe(el, model) {
    const id = el.id;
    if (LABELS[id]) {
      const [name, help] = LABELS[id];
      return { name, help, state: this.stateText(id, model) };
    }
    const m = id.match(/^mpd([LR])\.(T|L|R)(\d)$/);
    if (m) {
      const [, side, col, n] = m;
      if (col === 'T') return { name: `MPD ${side === 'L' ? 'LINKS' : 'RECHTS'} SEITE`, help: ['FLT', 'TSD', 'WPN', 'ENG', 'FUEL', 'SYS'][n - 1], state: '' };
      const a = this.display.sideAction(side, col, Number(n) - 1);
      return { name: `MPD ${side === 'L' ? 'LINKS' : 'RECHTS'} ${col}${n}`, help: a ? actionLabel(a) : 'ohne Funktion', state: '' };
    }
    if (id.endsWith('.BRT')) return { name: 'MPD HELLIGKEIT', help: 'Mausrad', state: `${Math.round(this.display.ui.brightness[id[3]] * 100)}%` };
    const a = id.match(/^assist\.(.+)$/);
    if (a) {
      if (a[1] === 'level') return { name: 'ASSISTENZSTUFE', help: 'Klick: Stufe 1–4 durchschalten', state: model.assist.custom ? 'Benutzerdefiniert' : `Stufe ${model.assist.level}` };
      const f = model.assist.funcs[a[1]];
      return { name: ASSIST_LABELS[a[1]].toUpperCase(), help: 'Klick: ein/aus, Mausrad: Stärke', state: `${f.state} ${f.mode} ${Math.round(f.strength * 100)}%` };
    }
    return { name: id, help: '', state: '' };
  }

  stateText(id, m) {
    const s = m.systems;
    switch (id) {
      case 'eng.1': return m.engine.engines[0].lever;
      case 'eng.2': return m.engine.engines[1].lever;
      case 'parkBrake': return s.parkBrake ? 'GESETZT' : 'GELÖST';
      case 'masterArm': return s.masterArm ? 'ARM' : 'SAFE';
      case 'cmAuto': return s.cmAuto ? 'AUTO' : 'MAN';
      case 'landingLight': return s.landingLight ? 'EIN' : 'AUS';
      case 'searchLight': return s.searchLight ? 'EIN' : 'AUS';
      case 'antiCol': return s.antiCollision ? 'EIN' : 'AUS';
      case 'fire.1': return m.engine.engines[0].handle ? 'GEZOGEN' : 'EINGESCHOBEN';
      case 'fire.2': return m.engine.engines[1].handle ? 'GEZOGEN' : 'EINGESCHOBEN';
      case 'disch.pri': return m.fuel.bottles.pri ? 'VOLL' : 'LEER';
      case 'disch.res': return m.fuel.bottles.res ? 'VOLL' : 'LEER';
      case 'radio.preset': return m.radio ? `${m.radio.preset + 1}: ${m.radio.name}` : '';
      case 'collective': return `${Math.round((m.controls.final?.collective ?? 0) * 100)}%`;
      case 'cyclic': return m.controls.final ? `${(m.controls.final.pitch * 100).toFixed(0)} / ${(m.controls.final.roll * 100).toFixed(0)}` : '';
      case 'masterWarning': return m.damage.masterWarning ? 'BLINKT' : '';
      case 'masterCaution': return m.damage.masterCaution ? 'BLINKT' : '';
      default: return '';
    }
  }

  operate(el, dir = 0) {
    const id = el.id;
    el.press = 1;
    const m = id.match(/^mpd([LR])\.(T|L|R)(\d)$/);
    if (m) {
      const [, side, col, n] = m;
      if (col === 'T') { this.display.setPage(side, ['FLT', 'TSD', 'WPN', 'ENG', 'FUEL', 'SYS'][n - 1]); this.actions('click'); return; }
      const a = this.display.sideAction(side, col, Number(n) - 1);
      if (a) this.actions(a);
      this.actions('click');
      return;
    }
    if (id.endsWith('.BRT')) { const s = id[3]; this.display.ui.brightness[s] = clamp(this.display.ui.brightness[s] + (dir || 1) * 0.1, 0.2, 1); return; }
    if (id.startsWith('assist.')) {
      const f = id.slice(7);
      if (f === 'level') this.actions('assistCycle');
      else if (dir) this.actions(dir > 0 ? `assistStr:${f}:+` : `assistStr:${f}:-`);
      else this.actions('assist.' + f);
      return;
    }
    const map = {
      masterWarning: 'ackWarning', masterCaution: 'ackCaution', 'fire.1': 'fire1', 'fire.2': 'fire2', 'disch.pri': 'dischPri', 'disch.res': 'dischRes',
      start: 'startEngines', parkBrake: 'parkBrake', masterArm: 'masterArm', cmAuto: 'cmAuto', landingLight: 'landingLight', searchLight: 'searchLight', antiCol: 'antiCol',
      jettison: 'jettison', 'radio.menu': 'radioMenu',
    };
    if (id === 'eng.1' || id === 'eng.2') { const n = id.replace('.', ''); this.actions(dir < 0 ? `${n}Down` : dir > 0 ? `${n}Up` : `${n}Click`); return; }
    if (id === 'radio.preset') { this.actions(dir < 0 ? 'radioPrev' : 'radioNext'); return; }
    if (map[id]) this.actions(map[id]);
  }

  update(dt, st, model, sim) {
    // ---------------- picking
    if (this.active) {
      if (st.cursor) { this.cursor.x = clamp(this.cursor.x + st.cursor.padX * dt * 0.6, 0, 1); this.cursor.y = clamp(this.cursor.y + st.cursor.padY * dt * 0.6, 0, 1); }
      this.cursorEl.style.left = `${this.cursor.x * 100}%`; this.cursorEl.style.top = `${this.cursor.y * 100}%`;
      this.ray.setFromCamera(new THREE.Vector2(this.cursor.x * 2 - 1, -(this.cursor.y * 2 - 1)), this.camera);
      const hit = this.ray.intersectObjects(this.meshes, false)[0];
      const el = hit ? this.byId[hit.object.userData.elementId] : null;
      this.setHover(el);
      if (el) {
        const d = this.describe(el, model);
        this.tooltip.hidden = false;
        this.tooltip.innerHTML = `<b>${d.name}</b>${d.state ? ` <span class="st">${d.state}</span>` : ''}<br><small>${d.help}</small>`;
        this.tooltip.style.left = `${this.cursor.x * 100}%`; this.tooltip.style.top = `${this.cursor.y * 100}%`;
        if (st.pressed.has('click')) this.operate(el, 0);
        if (st.pressed.has('zoomIn')) this.operate(el, 1);
        if (st.pressed.has('zoomOut')) this.operate(el, -1);
      } else this.tooltip.hidden = true;
    }

    // ---------------- animation from real state
    const c = this.cockpit;
    const fin = sim.lastControls || { pitch: 0, roll: 0, yaw: 0, collective: 0 };
    const pil = sim.lastPilot || { pitch: 0, roll: 0, yaw: 0 };
    const tr = sim.assist.trim;
    // cyclic shows pilot input plus trim (stability augmentation does not move the stick)
    c.cyclic.rotation.x = damp(c.cyclic.rotation.x, -clamp(pil.pitch + tr.pitch, -1, 1) * 0.22, 18, dt);
    c.cyclic.rotation.z = damp(c.cyclic.rotation.z, -clamp(pil.roll + tr.roll, -1, 1) * 0.22, 18, dt);
    c.collective.rotation.x = damp(c.collective.rotation.x, fin.collective * 0.45, 12, dt);
    c.pedals[0].position.z = -0.98 + clamp(fin.yaw, -1, 1) * 0.05;
    c.pedals[1].position.z = -0.98 - clamp(fin.yaw, -1, 1) * 0.05;
    sim.phys.engines.forEach((e, i) => {
      const t = { OFF: 0.5, IDLE: 0, FLY: -0.45 }[e.lever];
      c.levers[i].rotation.x = damp(c.levers[i].rotation.x, t, 10, dt);
    });
    for (const e of c.elements) {
      if (e.kind === 'button' && e.press !== undefined) {
        e.press = Math.max(0, e.press - dt * 6);
        e.mesh.position.z = (e.base ?? (e.base = e.mesh.position.z)) - e.press * 0.004;
      }
      if (e.kind === 'pull') {
        const pulled = sim.damage.fireHandle[e.id === 'fire.1' ? 0 : 1];
        e.group.position.z = damp(e.group.position.z, pulled ? 0.035 : 0, 10, dt);
        const fire = sim.damage.fire[e.id === 'fire.1' ? 0 : 1];
        e.mesh.material.emissive.setHex(fire ? (Math.floor(performance.now() / 250) % 2 ? 0xff2000 : 0x400000) : 0x000000);
      }
      if (e.kind === 'toggle' && e.pivot) {
        const on = { masterArm: sim.sys.masterArm, cmAuto: sim.sys.cmAuto, landingLight: sim.sys.landingLight, searchLight: sim.sys.searchLight, antiCol: sim.sys.antiCollision }[e.id];
        e.pivot.rotation.x = damp(e.pivot.rotation.x, on ? -0.6 : 0.6, 14, dt);
      }
      if (e.id === 'parkBrake') e.mesh.position.z = damp(e.mesh.position.z, sim.sys.parkBrake ? 0.08 : 0.05, 10, dt);
    }
    const blink = Math.floor(performance.now() / 300) % 2 === 0;
    const mw = this.byId.masterWarning.mesh.material, mc = this.byId.masterCaution.mesh.material;
    mw.emissiveIntensity = model.damage.masterWarning ? (blink ? 3 : 0.3) : 0.05;
    mc.emissiveIntensity = model.damage.masterCaution ? (blink ? 2.5 : 0.3) : 0.05;
  }
}

function actionLabel(a) {
  const L = {
    assistCycle: 'Assistenzstufe wechseln', fltHover: 'Schwebeflug-Anzeige', trimReset: 'Trimmung zurücksetzen', fltAltSrc: 'Höhenquelle BARO/RAD', ack: 'Warnungen quittieren',
    tsdRangeUp: 'Kartenmaßstab +', tsdRangeDown: 'Kartenmaßstab −', tsdThreats: 'Bedrohungsringe', wpNext: 'Nächster Wegpunkt', wpPrev: 'Vorheriger Wegpunkt', tsdOrient: 'Nord / Kurs oben',
    wpnGun: 'Kanone wählen', wpnRocket: 'Raketen wählen', wpnMissile: 'Hellfire wählen', masterArm: 'Master Arm', lock: 'Ziel erfassen', gunBurst: 'Feuerstoßlänge', rocketSalvo: 'Raketensalve',
    sightMode: 'Visier HMD / TADS', cmAuto: 'Täuschkörper Auto/Man', jettison: 'Notabwurf', startEngines: 'Startautomatik', eng1: 'Hebel TW 1 weiter', eng2: 'Hebel TW 2 weiter',
    assistStrUp: 'Stärke der gewählten Funktion +', assistStrDown: 'Stärke der gewählten Funktion −', bit: 'Selbsttest / Checkliste',
  };
  if (a.startsWith('assist.')) return `${ASSIST_LABELS[a.slice(7)]} ein/aus`;
  return L[a] || a;
}
