// Settings screens: flight assist (levels + six independent functions),
// controls (bindings with primary/alternative slots, sensitivity, dead zone,
// response curve, invert, control helpers), HUD and graphics / audio.
import { ASSIST_FUNCS, ASSIST_LABELS, ASSIST_LEVELS, modeOf } from '../components/FlightAssistComponent.js';
import { AXIS_ACTIONS, BUTTON_ACTIONS } from '../data/bindings.js';
import { describeBinding } from '../components/HelicopterInputComponent.js';
import { HUD_ELEMENTS } from '../game/hud.js';

const ASSIST_DESC = {
  attitude: 'Dämpft Drehraten. Mittel: Lage halten nach Loslassen. Stark: Stick-Ausschlag = Fluglage, Loslassen = Horizontalflug.',
  hover: 'Gering: dämpft Drift. Mittel: hält Geschwindigkeit 0, wenn der Stick losgelassen wird. Stark: Stick = Geschwindigkeit, Positionshaltung.',
  altitude: 'Gering: Drehmoment-/Rotorschutz. Mittel: hält die Höhe, wenn Collective losgelassen. Stark: Collective = Steigrate, Höhe halten.',
  heading: 'Gering: Gierdämpfung + Drehmomentausgleich. Mittel: Kurs halten, Kurvenkoordination. Stark: Pedale = Drehrate.',
  trim: 'Gleicht dauerhafte Kräfte (Schwerpunkt, Drehmoment, Außenlasten) automatisch aus. Manuelles Trimmen (T) geht immer.',
  landing: 'Gering: Hinweise/Warnungen. Mittel: begrenzt Sinkrate am Boden, setzt Collective nach Aufsetzen ab. Stark: zusätzlich Ausrichten und Driftausgleich.',
};

export class SettingsUI {
  constructor(game) {
    this.g = game;
    this.root = document.getElementById('settings');
    this.tabs = document.getElementById('settingsTabs');
    this.tabs.addEventListener('click', (e) => { const t = e.target.closest('button'); if (t) this.show(t.dataset.tab); });
    document.getElementById('btnCloseSettings').addEventListener('click', () => this.close());
    this.onClose = null;
    game.sim.assist.onChange(() => { if (!this.root.hidden && this.tab === 'assist') this.renderAssist(); });
  }

  open(tab = 'assist', onClose = null) { this.onClose = onClose; this.root.hidden = false; this.show(tab); }
  close() { this.g.input.cancelCapture(); this.root.hidden = true; this.g.saveSettings(); this.onClose?.(); }

  show(tab) {
    this.tab = tab;
    for (const b of this.tabs.children) b.classList.toggle('on', b.dataset.tab === tab);
    for (const id of ['assist', 'controls', 'hud', 'graphics']) document.getElementById('tab-' + id).hidden = id !== tab;
    ({ assist: () => this.renderAssist(), controls: () => this.renderControls(), hud: () => this.renderHud(), graphics: () => this.renderGraphics() })[tab]();
  }

  // ------------------------------------------------------------ assist
  renderAssist() {
    const a = this.g.sim.assist;
    const el = document.getElementById('tab-assist');
    const avail = this.g.sim.damage.assistAvailability();
    el.innerHTML = `<div class="levels">${[1, 2, 3, 4].map((n) => `<button class="btn ${!a.custom && a.level === n ? 'on' : ''}" data-level="${n}">${n} · ${ASSIST_LEVELS[n].label}</button>`).join('')}</div>
      <p class="hint">${a.custom ? 'Benutzerdefinierte Einstellung (aus Stufe ' + a.level + ' abgeleitet).' : ''} Änderungen wirken sofort, auch während des Fluges. Im Cockpit: Assistenz-Tasten unter dem EUFD oder MPD-Seite SYS. Taste L: Stufe wechseln.</p>
      ${ASSIST_FUNCS.map((f) => {
        const c = a.cfg[f]; const av = avail[f];
        const state = !c.enabled ? 'AUS' : av < 0.3 ? 'AUSGEFALLEN' : av < 0.85 ? 'BEEINTRÄCHTIGT' : modeOf(f, c.strength);
        return `<div class="fn"><div class="name">${ASSIST_LABELS[f]}</div>
          <div class="ctl"><span class="mode">${state}</span><input type="range" min="0" max="100" value="${Math.round(c.strength * 100)}" data-str="${f}" aria-label="Stärke ${ASSIST_LABELS[f]}"><div class="sw ${c.enabled ? 'on' : ''}" data-toggle="${f}" role="switch" aria-checked="${c.enabled}" tabindex="0"></div></div>
          <div class="desc">${ASSIST_DESC[f]}</div></div>`;
      }).join('')}`;
    el.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => { a.applyLevel(Number(b.dataset.level)); this.renderAssist(); }));
    el.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => { a.toggleFunction(b.dataset.toggle); this.renderAssist(); }));
    el.querySelectorAll('[data-str]').forEach((r) => r.addEventListener('input', () => {
      a.setFunction(r.dataset.str, { strength: Number(r.value) / 100 });
      r.parentElement.querySelector('.mode').textContent = a.cfg[r.dataset.str].enabled ? modeOf(r.dataset.str, a.cfg[r.dataset.str].strength) : 'AUS';
    }));
  }

  // ------------------------------------------------------------ controls
  renderControls() {
    const inp = this.g.input;
    const el = document.getElementById('tab-controls');
    const H = inp.helpers;
    const pad = inp.padConnected ? `Controller erkannt: <b>${inp.padType === 'playstation' ? 'PlayStation' : inp.padType === 'xbox' ? 'Xbox' : 'Standard'}</b>` : 'Kein Controller erkannt (Taste am Controller drücken).';
    const helpers = [
      ['keyboardSmoothing', 'Tastatur-Glättung (Achsen fahren weich auf)'], ['mouseFlight', 'Maus steuert Cyclic (statt Blick)'],
      ['freeLookToggle', 'Freier Blick umschalten statt halten'], ['aimAssist', 'Zielhilfe für Kanone und Zielerfassung'],
      ['invertLookY', 'Blick vertikal invertieren'], ['vibration', 'Controller-Vibration'],
      ['coach', 'Flugschule: Schritt-für-Schritt-Hinweise'], ['autoArm', 'Waffen beim ersten Feuern automatisch scharf schalten'],
    ];
    const axisRows = ['cyclicPitch', 'cyclicRoll', 'pedals', 'collective', 'lookX', 'lookY'];
    const axisTable = (dev) => axisRows.map((a) => {
      const s = inp.axisSettings[dev][a];
      return `<tr><td>${AXIS_ACTIONS[a]}</td>
        <td><input type="range" min="10" max="200" value="${Math.round(s.sens * 100)}" data-ax="${dev}.${a}.sens" aria-label="Empfindlichkeit"></td>
        <td><input type="range" min="0" max="50" value="${Math.round(s.dz * 100)}" data-ax="${dev}.${a}.dz" aria-label="Totzone"></td>
        <td><input type="range" min="0" max="100" value="${Math.round(s.curve * 100)}" data-ax="${dev}.${a}.curve" aria-label="Kurve"></td>
        <td><div class="sw ${s.invert ? 'on' : ''}" data-inv="${dev}.${a}" role="switch" tabindex="0"></div></td></tr>`;
    }).join('');
    const bindRow = (kind, a, label) => {
      const arr = kind === 'axis' ? inp.bindings.axes[a] : inp.bindings.buttons[a];
      return `<tr><td>${label}</td>${[0, 1].map((slot) => `<td class="bind"><button data-bind="${kind}.${a}.${slot}">${describeBinding(arr[slot], inp.padType)}</button><button class="x" data-clear="${kind}.${a}.${slot}" title="Löschen">✕</button></td>`).join('')}</tr>`;
    };
    el.innerHTML = `<p class="hint">${pad} Tastatur, Maus, Xbox- und PlayStation-Controller (Standard-Belegung des Browsers). Auf Handy und Tablet erscheint eine Bildschirm-Steuerung.</p>
      <h3>Bildschirm-Steuerung (Handy / Tablet)</h3>
      <label>Anzeigen <select id="tMode"><option value="auto">Automatisch bei Touchscreen</option><option value="on">Immer (auch mit Maus bedienbar)</option><option value="off">Aus</option></select></label>
      <label>Belegung <select id="tLayout"><option value="one">Ein Stick: links fliegen, Höhe hält sich selbst, rechts nur Waffen</option><option value="easy">Zwei Sticks: rechts fliegen &amp; Kurve, links Höhe &amp; seitwärts</option><option value="pro">Profi: wie Gamepad (links Collective &amp; Pedale, rechts Cyclic)</option></select></label>
      <label>Größe <input type="range" id="tSize" min="75" max="140" value="${Math.round((H.touchSize || 1) * 100)}"></label>
      <h3>Steuerungshilfen</h3><div class="grid3">${helpers.map(([k, t]) => `<div class="fn" style="grid-template-columns:1fr auto"><div>${t}</div><div class="sw ${H[k] ? 'on' : ''}" data-helper="${k}" role="switch" tabindex="0"></div></div>`).join('')}</div>
      <h3>Achsen – Controller</h3><table><tr><th>Achse</th><th>Empfindlichkeit</th><th>Totzone</th><th>Reaktionskurve</th><th>Invert.</th></tr>${axisTable('pad')}</table>
      <h3>Achsen – Tastatur / Maus</h3><table><tr><th>Achse</th><th>Empfindlichkeit</th><th>Totzone</th><th>Reaktionskurve</th><th>Invert.</th></tr>${axisTable('kbm')}</table>
      <h3>Belegung</h3><p class="hint">Feld anklicken, dann Taste, Maustaste, Controller-Taste drücken oder Achse bewegen. Tastenachsen: erst negative, dann positive Taste. Esc bricht nicht ab – zum Abbrechen erneut klicken.</p>
      <table><tr><th>Aktion</th><th>Primär</th><th>Alternativ</th></tr>
      ${Object.entries(AXIS_ACTIONS).map(([a, l]) => bindRow('axis', a, l)).join('')}
      ${Object.entries(BUTTON_ACTIONS).map(([a, l]) => bindRow('button', a, l)).join('')}</table>
      <div class="row"><button class="btn" id="btnResetControls">Standardbelegung wiederherstellen</button></div>`;
    el.querySelector('#tMode').value = H.touchMode || 'auto';
    el.querySelector('#tLayout').value = H.touchLayout || 'one';
    el.querySelector('#tMode').addEventListener('change', (e) => { H.touchMode = e.target.value; inp.persist(); });
    el.querySelector('#tLayout').addEventListener('change', (e) => { H.touchLayout = e.target.value; inp.touch?.setLayout(e.target.value); inp.persist(); });
    el.querySelector('#tSize').addEventListener('input', (e) => { H.touchSize = Number(e.target.value) / 100; inp.persist(); });
    el.querySelectorAll('[data-helper]').forEach((b) => b.addEventListener('click', () => { H[b.dataset.helper] = !H[b.dataset.helper]; inp.persist(); this.renderControls(); }));
    el.querySelectorAll('[data-ax]').forEach((r) => r.addEventListener('input', () => {
      const [dev, a, k] = r.dataset.ax.split('.');
      inp.axisSettings[dev][a][k] = Number(r.value) / 100; inp.persist();
    }));
    el.querySelectorAll('[data-inv]').forEach((b) => b.addEventListener('click', () => { const [dev, a] = b.dataset.inv.split('.'); inp.axisSettings[dev][a].invert = !inp.axisSettings[dev][a].invert; inp.persist(); this.renderControls(); }));
    el.querySelectorAll('[data-bind]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (inp.capture) { inp.cancelCapture(); this.renderControls(); return; }
      const [kind, a, slot] = b.dataset.bind.split('.');
      b.classList.add('capturing'); b.textContent = kind === 'axis' ? 'Achse bewegen / Taste (−) …' : 'Eingabe drücken …';
      setTimeout(() => inp.startCapture(kind, a, Number(slot), (r) => {
        if (r.partial) { b.textContent = 'Taste (+) …'; return; }
        this.renderControls();
      }), 0);
    }));
    el.querySelectorAll('[data-clear]').forEach((b) => b.addEventListener('click', () => { const [kind, a, slot] = b.dataset.clear.split('.'); inp.clearBinding(kind, a, Number(slot)); this.renderControls(); }));
    el.querySelector('#btnResetControls').addEventListener('click', () => { inp.resetDefaults(); this.renderControls(); });
  }

  // ------------------------------------------------------------ HUD
  renderHud() {
    const h = this.g.hudSettings;
    const el = document.getElementById('tab-hud');
    el.innerHTML = `<div class="fn" style="grid-template-columns:1fr auto"><div class="name">HUD (Helmdisplay) anzeigen</div><div class="sw ${h.enabled ? 'on' : ''}" data-hud="enabled" role="switch" tabindex="0"></div></div>
      <label>Farbe <select id="hudColor">${[['#62ff8a', 'Grün'], ['#ffc24a', 'Bernstein'], ['#e8f0ff', 'Weiß'], ['#66e0ff', 'Cyan']].map(([v, t]) => `<option value="${v}" ${h.color === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Helligkeit <input type="range" id="hudBright" min="20" max="100" value="${Math.round(h.brightness * 100)}"></label>
      <label>Größe <input type="range" id="hudScale" min="70" max="140" value="${Math.round(h.scale * 100)}"></label>
      <h3>Elemente</h3><div class="grid3">${Object.entries(HUD_ELEMENTS).map(([k, t]) => `<div class="fn" style="grid-template-columns:1fr auto"><div>${t}</div><div class="sw ${h.elements[k] ? 'on' : ''}" data-el="${k}" role="switch" tabindex="0"></div></div>`).join('')}</div>`;
    el.querySelector('[data-hud]').addEventListener('click', () => { h.enabled = !h.enabled; this.renderHud(); });
    el.querySelector('#hudColor').addEventListener('change', (e) => { h.color = e.target.value; });
    el.querySelector('#hudBright').addEventListener('input', (e) => { h.brightness = Number(e.target.value) / 100; });
    el.querySelector('#hudScale').addEventListener('input', (e) => { h.scale = Number(e.target.value) / 100; });
    el.querySelectorAll('[data-el]').forEach((b) => b.addEventListener('click', () => { h.elements[b.dataset.el] = !h.elements[b.dataset.el]; this.renderHud(); }));
  }

  // ------------------------------------------------------------ graphics & audio
  renderGraphics() {
    const g = this.g, gs = g.gfx, au = g.audio.vol;
    const el = document.getElementById('tab-graphics');
    el.innerHTML = `<label>Grafikqualität <select id="gfxQ">${[['high', 'Hoch'], ['medium', 'Mittel'], ['low', 'Niedrig']].map(([v, t]) => `<option value="${v}" ${gs.quality === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <p class="hint">Qualität ändert Schatten und Auflösung sofort; Baumdichte nach Neustart des Einsatzes.</p>
      <label>Sichtfeld <input type="range" id="gfxFov" min="55" max="95" value="${g.camera3.baseFov}"></label>
      ${['master', 'engine', 'effects', 'warnings', 'radio'].map((k) => `<label>${{ master: 'Gesamt', engine: 'Rotor & Triebwerk', effects: 'Effekte', warnings: 'Warntöne', radio: 'Funk' }[k]} <input type="range" data-vol="${k}" min="0" max="100" value="${Math.round(au[k] * 100)}"></label>`).join('')}`;
    el.querySelector('#gfxQ').addEventListener('change', (e) => { gs.quality = e.target.value; g.applyGraphics(); });
    el.querySelector('#gfxFov').addEventListener('input', (e) => { g.camera3.baseFov = Number(e.target.value); });
    el.querySelectorAll('[data-vol]').forEach((r) => r.addEventListener('input', () => g.audio.setVolumes({ [r.dataset.vol]: Number(r.value) / 100 })));
  }
}
