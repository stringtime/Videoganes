// HelicopterInputComponent
// Device sources (keyboard/mouse, gamepad; touch/gyro prepared for a later
// phase) -> configurable bindings -> axis shaping -> pilot commands.
// The shaping and binding logic is exported as pure functions for tests.
import { DEFAULT_BINDINGS, DEFAULT_AXIS_SETTINGS, DEFAULT_HELPERS, AXIS_ACTIONS, BUTTON_ACTIONS, PAD_LABELS, PAD_AXIS_LABELS } from '../data/bindings.js';
import { clamp, approach } from '../core/math.js';
import { load, save } from '../core/storage.js';
import { TouchControls } from '../ui/touchControls.js';

const CONTROLS_VERSION = 2; // v2: beginner keyboard layout (Space/X collective, arrow keys)

// ---------------------------------------------------------------- pure helpers
export function shapeAxis(v, s = {}) {
  const dz = s.dz ?? 0, curve = s.curve ?? 0, sens = s.sens ?? 1;
  const sign = Math.sign(v);
  let a = Math.abs(v);
  if (a <= dz) return 0;
  a = (a - dz) / (1 - dz);
  a = (1 - curve) * a + curve * a * a * a;
  a = clamp(a * sens, 0, 1);
  return (s.invert ? -sign : sign) * a;
}

export function detectPadType(id = '') {
  const s = id.toLowerCase();
  if (/playstation|dualsense|dualshock|sony|054c/.test(s)) return 'playstation';
  if (/xbox|xinput|microsoft|045e/.test(s)) return 'xbox';
  return 'generic';
}

export function describeBinding(b, padType = 'xbox') {
  if (!b) return '—';
  const key = (c) => c.replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace(/^Key/, '').replace(/^Digit/, '').replace('Left', ' L').replace('Right', ' R').replace('Bracket', '[').replace('Control', 'Strg').replace('Shift', 'Umschalt').replace('Escape', 'Esc').replace('Backspace', 'Rücktaste').replace('Space', 'Leertaste');
  switch (b.type) {
    case 'key': return key(b.code);
    case 'keys': return `${key(b.neg)} / ${key(b.pos)}`;
    case 'mouse': return ['Linksklick', 'Mittelklick', 'Rechtsklick', 'Maus 4', 'Maus 5'][b.button] || `Maus ${b.button}`;
    case 'wheel': return b.dir < 0 ? 'Mausrad ↑' : 'Mausrad ↓';
    case 'mouseAxis': return b.axis === 'x' ? 'Maus ↔' : 'Maus ↕';
    case 'pad': return (PAD_LABELS[padType] || PAD_LABELS.generic)[b.button] ?? `B${b.button}`;
    case 'padAxis': return (PAD_AXIS_LABELS[b.index] || `Achse ${b.index}`) + (b.invert ? ' (inv)' : '');
    case 'padAxisBtn': return `Achse ${b.index}${b.dir > 0 ? '+' : '−'}`;
    default: return '?';
  }
}

// Read a button binding from a raw device snapshot
export function readButton(b, raw) {
  if (!b) return false;
  switch (b.type) {
    case 'key': return raw.keys.has(b.code);
    case 'mouse': return raw.mouse.has(b.button);
    case 'wheel': return raw.wheel !== 0 && Math.sign(raw.wheel) === b.dir;
    case 'pad': return !!raw.pad && !!raw.pad.buttons[b.button] && raw.pad.buttons[b.button] > 0.5;
    case 'padAxisBtn': return !!raw.pad && (raw.pad.axes[b.index] || 0) * b.dir > 0.6;
    default: return false;
  }
}

// Read an axis binding: returns { v, device } with v in -1..1
export function readAxis(b, raw) {
  if (!b) return { v: 0, device: null };
  switch (b.type) {
    case 'keys': return { v: (raw.keys.has(b.pos) ? 1 : 0) - (raw.keys.has(b.neg) ? 1 : 0), device: 'kbm', digital: true };
    case 'padAxis': {
      if (!raw.pad) return { v: 0, device: null };
      const v = raw.pad.axes[b.index] || 0;
      return { v: b.invert ? -v : v, device: 'pad' };
    }
    case 'padButtons': {
      if (!raw.pad) return { v: 0, device: null };
      return { v: (raw.pad.buttons[b.pos] || 0) - (raw.pad.buttons[b.neg] || 0), device: 'pad' };
    }
    case 'mouseAxis': return { v: b.axis === 'x' ? raw.mouseDX : raw.mouseDY, device: 'kbm', relative: true };
    default: return { v: 0, device: null };
  }
}

export class HelicopterInputComponent {
  constructor(target = window) {
    this.target = target;
    const stored = load('hs.controls', null);
    const current = stored?.version === CONTROLS_VERSION;
    this.bindings = stored?.bindings && current ? mergeBindings(DEFAULT_BINDINGS, stored.bindings) : structuredClone(DEFAULT_BINDINGS);
    this.axisSettings = stored?.axisSettings ? { pad: { ...DEFAULT_AXIS_SETTINGS.pad, ...stored.axisSettings.pad }, kbm: { ...DEFAULT_AXIS_SETTINGS.kbm, ...stored.axisSettings.kbm } } : structuredClone(DEFAULT_AXIS_SETTINGS);
    this.helpers = { ...DEFAULT_HELPERS, ...(stored?.helpers || {}) };
    if (stored?.helpers && stored.helpers.touchLayoutV !== DEFAULT_HELPERS.touchLayoutV) { this.helpers.touchLayout = DEFAULT_HELPERS.touchLayout; this.helpers.touchLayoutV = DEFAULT_HELPERS.touchLayoutV; }
    this.raw = { keys: new Set(), mouse: new Set(), wheel: 0, mouseDX: 0, mouseDY: 0, pad: null };
    // presses latched until the next frame, so short taps are never lost at low frame rates
    this.tapKeys = new Set(); this.tapMouse = new Set();
    this.prevButtons = {};
    this.kbAxes = { cyclicPitch: 0, cyclicRoll: 0, pedals: 0, collective: 0 };
    this.lastDevice = 'kbm';
    this.padType = 'xbox';
    this.padConnected = false;
    this.capture = null; // rebinding listener
    this.touch = typeof document !== 'undefined' ? new TouchControls(this) : null;
    this.enabled = true;
    this.freeLookLatched = false;
    this.state = this.emptyState();
    this.attach();
  }

  emptyState() {
    return { pilot: { pitch: 0, roll: 0, yaw: 0, collectiveRate: 0, collectiveAbs: null, trimSet: false, trimReset: false }, look: { dx: 0, dy: 0, padX: 0, padY: 0 }, pressed: new Set(), held: new Set(), raw: { pitch: 0, roll: 0, yaw: 0, collective: 0 } };
  }

  persist() { save('hs.controls', { version: CONTROLS_VERSION, bindings: this.bindings, axisSettings: this.axisSettings, helpers: this.helpers }); }

  resetDefaults() {
    this.bindings = structuredClone(DEFAULT_BINDINGS);
    this.axisSettings = structuredClone(DEFAULT_AXIS_SETTINGS);
    this.helpers = { ...DEFAULT_HELPERS };
    this.persist();
  }

  attach() {
    const t = this.target;
    t.addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); this.finishCapture({ type: 'key', code: e.code }); return; }
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      this.raw.keys.add(e.code); this.tapKeys.add(e.code); this.lastDevice = 'kbm';
      if (['Tab', 'Space', 'AltLeft', 'F1', 'F2', 'F3', 'F4', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(e.code) || e.ctrlKey) e.preventDefault();
    });
    t.addEventListener('keyup', (e) => this.raw.keys.delete(e.code));
    t.addEventListener('blur', () => { this.raw.keys.clear(); this.raw.mouse.clear(); });
    t.addEventListener('mousedown', (e) => {
      if (this.capture) { if (!this.capture.axis) { e.preventDefault(); this.finishCapture({ type: 'mouse', button: e.button }); } return; }
      if (e.target && e.target.closest && e.target.closest('.ui-layer')) return;
      if (this.touch?.enabled && e.target?.id === 'game') return; // on-screen controller: dragging the view must not fire
      this.raw.mouse.add(e.button); this.tapMouse.add(e.button); this.lastDevice = 'kbm';
    });
    t.addEventListener('mouseup', (e) => this.raw.mouse.delete(e.button));
    t.addEventListener('mousemove', (e) => {
      // relative mouse look only while the pointer is captured (or free-look is held as a fallback)
      if (!document.pointerLockElement && !this.state?.freeLook) return;
      this.raw.mouseDX += e.movementX || 0; this.raw.mouseDY += e.movementY || 0;
    });
    t.addEventListener('wheel', (e) => {
      if (this.capture && !this.capture.axis) { this.finishCapture({ type: 'wheel', dir: Math.sign(e.deltaY) }); return; }
      if (e.target && e.target.closest && e.target.closest('.ui-layer')) return;
      this.raw.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    t.addEventListener('contextmenu', (e) => e.preventDefault());
    t.addEventListener('gamepadconnected', (e) => { this.padConnected = true; this.padType = detectPadType(e.gamepad.id); });
    t.addEventListener('gamepaddisconnected', () => { this.padConnected = false; });
  }

  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected !== false) { pad = p; break; }
    if (!pad) { this.raw.pad = null; return; }
    this.padConnected = true;
    this.padType = detectPadType(pad.id);
    this.raw.pad = { axes: Array.from(pad.axes), buttons: pad.buttons.map((b) => (typeof b === 'object' ? b.value || (b.pressed ? 1 : 0) : b)), ref: pad };
    if (this.raw.pad.buttons.some((v) => v > 0.5) || this.raw.pad.axes.some((v) => Math.abs(v) > 0.35)) this.lastDevice = 'pad';
  }

  // ---------------------------------------------------------------- rebinding
  // Start capturing the next input for an action. For key-driven axes,
  // two keys are captured in sequence (negative, then positive).
  startCapture(kind, action, slot, onDone) {
    this.capture = { kind, action, slot, onDone, axis: kind === 'axis', keysPhase: null, t0: performance.now(), base: this.raw.pad ? [...this.raw.pad.axes] : null };
  }

  cancelCapture() { this.capture = null; }

  finishCapture(binding) {
    const c = this.capture;
    if (!c) return;
    if (c.axis) {
      if (binding.type === 'key') {
        if (!c.keysPhase) { c.keysPhase = binding.code; c.onDone?.({ partial: true }); return; }
        binding = { type: 'keys', neg: c.keysPhase, pos: binding.code };
      } else if (binding.type !== 'padAxis' && binding.type !== 'mouseAxis') return;
    }
    const table = c.axis ? this.bindings.axes : this.bindings.buttons;
    // remove duplicates of this exact binding elsewhere (buttons only)
    if (!c.axis) for (const [a, arr] of Object.entries(table)) arr.forEach((b, i) => { if (b && JSON.stringify(b) === JSON.stringify(binding) && !(a === c.action && i === c.slot) && !(a === 'click' || c.action === 'click')) arr[i] = null; });
    table[c.action][c.slot] = binding;
    this.capture = null;
    this.persist();
    c.onDone?.({ binding });
  }

  pollCapture() {
    const c = this.capture;
    if (!c || !this.raw.pad || performance.now() - c.t0 < 250) return;
    const p = this.raw.pad;
    if (c.axis) {
      p.axes.forEach((v, i) => { if (Math.abs(v - (c.base?.[i] || 0)) > 0.6) this.finishCapture({ type: 'padAxis', index: i, invert: v < 0 && i % 2 === 1 }); });
    } else {
      p.buttons.forEach((v, i) => { if (v > 0.6 && this.capture) this.finishCapture({ type: 'pad', button: i }); });
    }
  }

  clearBinding(kind, action, slot) {
    (kind === 'axis' ? this.bindings.axes : this.bindings.buttons)[action][slot] = null;
    this.persist();
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    this.pollPad();
    this.pollCapture();
    const raw = this.raw;
    const st = this.state;
    st.pressed = new Set();
    st.held = new Set();
    if (!this.enabled || this.capture) {
      raw.mouseDX = raw.mouseDY = 0; raw.wheel = 0;
      st.pilot = { ...st.pilot, pitch: 0, roll: 0, yaw: 0, collectiveRate: 0, trimSet: false, trimReset: false };
      return st;
    }
    // on-screen controller (phones / tablets)
    const tp = this.touch?.poll() || null;
    // buttons -> held / pressed edges (latched taps count as held for this frame)
    const view = { ...raw, keys: new Set([...raw.keys, ...this.tapKeys]), mouse: new Set([...raw.mouse, ...this.tapMouse]) };
    this.tapKeys.clear(); this.tapMouse.clear();
    for (const action of Object.keys(BUTTON_ACTIONS)) {
      const down = (this.bindings.buttons[action] || []).some((b) => readButton(b, view)) || !!tp?.held.has(action);
      if (down) st.held.add(action);
      if (down && !this.prevButtons[action]) st.pressed.add(action);
      this.prevButtons[action] = down;
    }
    if (st.pressed.has('freeLook') && this.helpers.freeLookToggle) this.freeLookLatched = !this.freeLookLatched;
    const freeLook = this.helpers.freeLookToggle ? this.freeLookLatched : st.held.has('freeLook');
    st.freeLook = freeLook;

    // axes
    const ax = {};
    for (const action of Object.keys(AXIS_ACTIONS)) {
      let best = 0, dev = null, digital = false, relative = false;
      for (const b of this.bindings.axes[action] || []) {
        const r = readAxis(b, raw);
        if (!r.device) continue;
        const v = r.relative ? r.v : shapeAxis(r.v, this.axisSettings[r.device][action]);
        if (Math.abs(v) > Math.abs(best)) { best = v; dev = r.device; digital = !!r.digital; relative = !!r.relative; }
      }
      ax[action] = { v: best, device: dev, digital, relative };
    }
    // keyboard ramping for digital axes
    const ramp = this.helpers.keyboardSmoothing ? dt / Math.max(0.05, this.helpers.keyRampTime) : 1;
    for (const a of ['cyclicPitch', 'cyclicRoll', 'pedals']) {
      if (ax[a].digital) { this.kbAxes[a] = approach(this.kbAxes[a], ax[a].v, ramp * (Math.sign(ax[a].v) !== Math.sign(this.kbAxes[a]) ? 2 : 1)); ax[a].v = this.kbAxes[a]; }
      else this.kbAxes[a] = approach(this.kbAxes[a], 0, ramp * 2);
    }
    if (tp) for (const a of ['cyclicPitch', 'cyclicRoll', 'pedals', 'collective']) {
      const v = tp.axes[a] || 0;
      if (Math.abs(v) > Math.abs(ax[a].v)) ax[a] = { v, device: 'touch', digital: false, relative: false };
    }
    // gamepad right stick doubles as look while free-look is held
    let padLookX = 0, padLookY = 0;
    if (freeLook && ax.cyclicRoll.device === 'pad') {
      padLookX = ax.cyclicRoll.v; padLookY = -ax.cyclicPitch.v;
      ax.cyclicRoll.v = 0; ax.cyclicPitch.v = 0;
    }
    // mouse flight: mouse deltas move a virtual cyclic that re-centres slowly
    if (this.helpers.mouseFlight && !freeLook) {
      const k = 0.004 * this.helpers.mouseFlightSens;
      this.mouseCyclic = this.mouseCyclic || { x: 0, y: 0 };
      this.mouseCyclic.x = clamp(this.mouseCyclic.x + raw.mouseDX * k, -1, 1) * Math.exp(-dt * 0.8);
      this.mouseCyclic.y = clamp(this.mouseCyclic.y - raw.mouseDY * k, -1, 1) * Math.exp(-dt * 0.8);
      if (Math.abs(this.mouseCyclic.x) > Math.abs(ax.cyclicRoll.v)) ax.cyclicRoll.v = this.mouseCyclic.x;
      if (Math.abs(this.mouseCyclic.y) > Math.abs(ax.cyclicPitch.v)) ax.cyclicPitch.v = this.mouseCyclic.y;
    }
    const lookSens = this.axisSettings.kbm.lookX.sens;
    st.look = {
      dx: this.helpers.mouseFlight && !freeLook ? 0 : raw.mouseDX * 0.0022 * lookSens,
      dy: this.helpers.mouseFlight && !freeLook ? 0 : raw.mouseDY * 0.0022 * this.axisSettings.kbm.lookY.sens * (this.helpers.invertLookY ? -1 : 1),
      padX: padLookX, padY: padLookY * (this.helpers.invertLookY ? -1 : 1),
    };
    if (tp) { st.look.dx += tp.look.dx * 0.0045 * lookSens; st.look.dy += tp.look.dy * 0.0045 * (this.helpers.invertLookY ? -1 : 1); }
    const abs = ax.collectiveAbs.device ? (ax.collectiveAbs.v + 1) / 2 : null;
    st.pilot = {
      pitch: clamp(ax.cyclicPitch.v, -1, 1),
      roll: clamp(ax.cyclicRoll.v, -1, 1),
      yaw: clamp(ax.pedals.v, -1, 1),
      collectiveRate: clamp(ax.collective.v, -1, 1),
      collectiveAbs: abs,
      trimSet: st.pressed.has('trimSet'),
      trimReset: st.pressed.has('trimReset'),
    };
    st.raw = { pitch: st.pilot.pitch, roll: st.pilot.roll, yaw: st.pilot.yaw, collective: st.pilot.collectiveRate };
    st.cursor = { dx: raw.mouseDX, dy: raw.mouseDY, padX: this.raw.pad ? shapeAxis(this.raw.pad.axes[2] || 0, { dz: 0.15 }) : 0, padY: this.raw.pad ? shapeAxis(this.raw.pad.axes[3] || 0, { dz: 0.15 }) : 0 };
    st.device = this.lastDevice;
    st.padType = this.padType;
    raw.mouseDX = raw.mouseDY = 0;
    raw.wheel = 0;
    return st;
  }

  rumble(strength = 0.5, ms = 120) {
    if (!this.helpers.vibration) return;
    const pad = this.raw.pad?.ref;
    try { pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }); } catch { /* not supported */ }
  }

  label(action) {
    const b = this.bindings.buttons[action];
    if (!b) return '';
    if (this.lastDevice === 'touch') return { fire: 'FEUER', weaponNext: 'WAFFE', lockTarget: 'ZIEL', flare: 'FLARE', view: 'ANSICHT', radioMenu: 'FUNK', startEngines: 'START', pause: '❚❚' }[action] || '';
    const pref = this.lastDevice === 'pad' ? b.find((x) => x && (x.type === 'pad' || x.type === 'padAxisBtn')) : b.find((x) => x && x.type !== 'pad');
    return describeBinding(pref || b[0] || b[1], this.padType);
  }
}

function mergeBindings(def, stored) {
  const out = structuredClone(def);
  for (const kind of ['axes', 'buttons']) {
    for (const a of Object.keys(out[kind])) if (stored[kind] && Array.isArray(stored[kind][a])) out[kind][a] = [stored[kind][a][0] ?? null, stored[kind][a][1] ?? null, ...out[kind][a].slice(2)];
  }
  return out;
}
