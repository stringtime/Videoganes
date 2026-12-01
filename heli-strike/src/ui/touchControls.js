// On-screen controller for phones and tablets (also usable with a mouse).
// Two floating thumb sticks, a fire button cluster and a small top bar.
// Dragging anywhere else on the screen moves the head / camera.
//
// Layouts
//   one:  left stick  ↕ fly forward / back, ↔ turn. The height above ground is
//         held automatically (also over hills); ▲ / ▼ next to FEUER change it.
//         The right thumb only aims (drag) and fires.
//   easy: left stick  ↕ climb / sink, ↔ slide sideways
//         right stick ↕ fly forward / back, ↔ turn (yaw + a little bank)
//   pro:  left stick  ↕ collective, ↔ pedals   (like a gamepad, mode 2)
//         right stick cyclic
const STICK_LABELS = {
  one: { L: ['VOR', 'ZURÜCK', '↺', '↻', 'Fliegen · Kurve'], R: ['', '', '', '', ''] },
  easy: { L: ['STEIGEN', 'SINKEN', '◀', '▶', 'Höhe · seitlich'], R: ['VOR', 'ZURÜCK', '↺', '↻', 'Fliegen · Kurve'] },
  pro: { L: ['COLL +', 'COLL −', 'PED', 'PED', 'Collective · Pedale'], R: ['VOR', 'ZURÜCK', '◀', '▶', 'Cyclic'] },
};

const BUTTONS = [
  // id, action, label, group, hold
  ['fire', 'fire', 'FEUER', 'act', true],
  ['weapon', 'weaponNext', 'WAFFE', 'act', false],
  ['lock', 'lockTarget', 'ZIEL', 'act', false],
  ['flare', 'flare', 'FLARE', 'act', false],
  ['view', 'view', 'ANSICHT', 'top', false],
  ['radio', 'radioMenu', 'FUNK', 'top', false],
  ['start', 'startEngines', 'START', 'top', false],
  ['zoom', 'zoomIn', 'ZOOM', 'top', false],
  ['up', 'up', '▲', 'alt', true],
  ['down', 'down', '▼', 'alt', true],
  ['pause', 'pause', '❚❚', 'top', false],
];

const shape = (v) => { const a = Math.abs(v); if (a < 0.08) return 0; const t = (a - 0.08) / 0.92; return Math.sign(v) * (0.35 * t + 0.65 * t * t); };

export class TouchControls {
  constructor(input) {
    this.input = input;
    this.available = true;
    this.enabled = false;
    this.layout = input.helpers.touchLayout || 'one';
    this.flight = null; // { agl, clearance, onGround, vsCmd } set by the game each frame
    this.tgtAgl = null; this.altWas = false;
    this.sticks = { L: { x: 0, y: 0, id: null }, R: { x: 0, y: 0, id: null } };
    this.down = new Set(); this.taps = new Set();
    this.look = { dx: 0, dy: 0 }; this.lookId = null;
    this.zoomLevel = 0;
    this.build();
    this.lastUse = 0;
  }

  build() {
    const root = this.root = document.createElement('div');
    root.id = 'touch'; root.className = 'ui-layer'; root.hidden = true;
    root.innerHTML = `
      <div class="tzone" data-side="L"><div class="stick"><div class="ring"></div><div class="knob"></div>
        <span class="sl t"></span><span class="sl b"></span><span class="sl l"></span><span class="sl r"></span><span class="cap"></span></div></div>
      <div class="tzone" data-side="R"><div class="stick"><div class="ring"></div><div class="knob"></div>
        <span class="sl t"></span><span class="sl b"></span><span class="sl l"></span><span class="sl r"></span><span class="cap"></span></div></div>
      <div class="tact">${BUTTONS.filter((b) => b[3] === 'act').map(([id, , label]) => `<button class="tb tb-${id}" data-b="${id}">${label}</button>`).join('')}</div>
      <div class="talt"><button class="tb tb-up" data-b="up">▲</button><span class="taltv"></span><button class="tb tb-down" data-b="down">▼</button></div>
      <div class="ttop">${BUTTONS.filter((b) => b[3] === 'top').map(([id, , label]) => `<button class="tb tb-${id}" data-b="${id}">${label}</button>`).join('')}<button class="tb tb-full" data-full="1" title="Vollbild">⛶</button></div>
      <div class="trot" hidden>Handy quer halten für die beste Sicht</div>`;
    document.body.appendChild(root);
    this.setLayout(this.layout);
    // sticks (floating: the stick jumps to where the thumb lands)
    for (const zone of root.querySelectorAll('.tzone')) {
      const side = zone.dataset.side, st = this.sticks[side], el = zone.querySelector('.stick'), knob = zone.querySelector('.knob');
      st.el = el; st.knob = knob; st.zone = zone;
      zone.addEventListener('pointerdown', (e) => {
        if (st.id !== null) return;
        e.preventDefault(); zone.setPointerCapture?.(e.pointerId);
        st.id = e.pointerId; this.used();
        const zr = zone.getBoundingClientRect(), R = this.radius();
        st.cx = Math.min(Math.max(e.clientX, zr.left + R), zr.right - R);
        st.cy = Math.min(Math.max(e.clientY, zr.top + R), zr.bottom - R);
        el.style.left = `${st.cx - zr.left}px`; el.style.top = `${st.cy - zr.top}px`;
        el.classList.add('on');
        this.moveStick(st, e);
      });
      zone.addEventListener('pointermove', (e) => { if (e.pointerId === st.id) this.moveStick(st, e); });
      const end = (e) => { if (e.pointerId !== st.id) return; st.id = null; st.x = st.y = 0; knob.style.transform = ''; el.classList.remove('on'); el.style.left = el.style.top = ''; };
      zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end); zone.addEventListener('lostpointercapture', end);
    }
    // buttons
    for (const b of root.querySelectorAll('[data-b]')) {
      const def = BUTTONS.find((x) => x[0] === b.dataset.b);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation(); b.setPointerCapture?.(e.pointerId); this.used();
        b.classList.add('on');
        if (def[0] === 'zoom') { this.zoomLevel = (this.zoomLevel + 1) % 3; this.zoomChanged = true; b.textContent = ['ZOOM', 'ZOOM 2×', 'ZOOM 5×'][this.zoomLevel]; return; }
        if (def[4]) this.down.add(def[1]); else this.taps.add(def[1]);
      });
      if (def[0] === 'fire') b.addEventListener('pointermove', (e) => {
        if (!b.classList.contains('on')) return;
        if (this.fx !== undefined) { this.look.dx += (e.clientX - this.fx) * 1.4; this.look.dy += (e.clientY - this.fy) * 1.4; }
        this.fx = e.clientX; this.fy = e.clientY;
      });
      const up = () => { b.classList.remove('on'); if (def[4]) this.down.delete(def[1]); if (def[0] === 'fire') this.fx = undefined; };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    }
    root.querySelector('[data-full]').addEventListener('click', () => {
      try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); } catch { /* not allowed */ }
    });
    // drag on the free screen area = look around
    const cv = document.getElementById('game');
    cv.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.lookId !== null) return;
      this.lookId = e.pointerId; this.lx = e.clientX; this.ly = e.clientY; cv.setPointerCapture?.(e.pointerId); this.used(e.pointerType !== 'mouse');
    });
    cv.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      this.look.dx += e.clientX - this.lx; this.look.dy += e.clientY - this.ly; this.lx = e.clientX; this.ly = e.clientY;
    });
    const lend = (e) => { if (e.pointerId === this.lookId) this.lookId = null; };
    cv.addEventListener('pointerup', lend); cv.addEventListener('pointercancel', lend);
    // first real touch switches the controller on in "auto" mode
    addEventListener('touchstart', () => { this.sawTouch = true; }, { passive: true, once: true });
  }

  used(touch = true) { this.lastUse = performance.now(); if (touch) this.input.lastDevice = 'touch'; }

  radius() { return 58 * (this.input.helpers.touchSize || 1); }

  moveStick(st, e) {
    const R = this.radius();
    let dx = (e.clientX - st.cx) / R, dy = (e.clientY - st.cy) / R;
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    st.x = dx; st.y = -dy;
    st.knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
  }

  setLayout(l) {
    this.layout = l === 'pro' || l === 'easy' ? l : 'one';
    this.gunner = undefined; // re-label on the next sync
    this.root.classList.toggle('one', this.layout === 'one');
    for (const side of ['L', 'R']) {
      const [t, b, lft, r, cap] = STICK_LABELS[this.layout][side];
      const z = this.root.querySelector(`.tzone[data-side="${side}"]`);
      z.querySelector('.sl.t').textContent = t; z.querySelector('.sl.b').textContent = b;
      z.querySelector('.sl.l').textContent = lft; z.querySelector('.sl.r').textContent = r; z.querySelector('.cap').textContent = cap;
    }
  }

  wanted() {
    const m = this.input.helpers.touchMode || 'auto';
    if (m === 'on') return true;
    if (m === 'off') return false;
    return !!this.sawTouch || matchMedia('(pointer: coarse)').matches;
  }

  // show / hide and context buttons; called by the game every frame
  sync(show, ctx = {}) {
    const on = show && this.wanted();
    if (on !== this.enabled) {
      this.enabled = on; this.root.hidden = !on;
      if (!on) { for (const s of Object.values(this.sticks)) { s.id = null; s.x = s.y = 0; s.knob.style.transform = ''; } this.down.clear(); this.lookId = null; }
    }
    if (!on) return;
    const sz = this.input.helpers.touchSize || 1;
    if (sz !== this.sz) { this.sz = sz; this.root.style.setProperty('--ts', sz); }
    const startBtn = this.root.querySelector('.tb-start');
    startBtn.hidden = !ctx.needStart;
    this.root.querySelector('.tb-fire').classList.toggle('safe', !!ctx.safe);
    this.root.querySelector('.tb-weapon').textContent = ctx.weapon || 'WAFFE';
    this.root.querySelector('.trot').hidden = !(innerHeight > innerWidth);
    this.root.classList.toggle('gunner', !!ctx.gunner);
    if (this.gunner !== !!ctx.gunner) {
      this.gunner = !!ctx.gunner;
      if (this.layout === 'one') {
        const z = this.root.querySelector('.tzone[data-side="L"]'), [t, b, l, r, cap] = this.gunner ? ['▲', '▼', '◀', '▶', 'Zielen'] : STICK_LABELS.one.L;
        z.querySelector('.sl.t').textContent = t; z.querySelector('.sl.b').textContent = b; z.querySelector('.sl.l').textContent = l; z.querySelector('.sl.r').textContent = r; z.querySelector('.cap').textContent = cap;
      }
    }
    if (this.layout === 'one') {
      const f = this.flight, v = this.root.querySelector('.taltv');
      const txt = !f ? '' : f.onGround && this.tgtAgl === null ? 'AM BODEN' : this.down.has('up') || this.down.has('down') || this.tgtAgl === null ? `${Math.round(f.agl)} m` : `HÄLT ${Math.round(this.effAgl ?? this.tgtAgl)} m`;
      if (v.textContent !== txt) v.textContent = txt;
    }
  }

  // one-stick layout: ▲ / ▼ climb and sink; released, the height above the
  // ground (looking a few seconds ahead) is held, so hills are followed.
  altitude() {
    const f = this.flight, upH = this.down.has('up'), dnH = this.down.has('down');
    if (upH || dnH) { this.altWas = true; this.tgtAgl = null; return upH && !dnH ? 1 : dnH && !upH ? -1 : 0; }
    if (!f) return 0;
    if (this.altWas) { this.altWas = false; this.tgtAgl = f.onGround || f.agl < 1.5 ? null : f.agl; }
    if (f.onGround) { this.tgtAgl = null; return 0; }
    if (this.tgtAgl === null || !f.vsCmd) return 0;
    // in forward flight never lower than a safe height (grows with speed): trees, wires, slopes
    const minH = f.gs > 4 ? Math.min(35, 12 + f.gs * 0.6) : 0;
    this.effAgl = Math.max(this.tgtAgl, minH);
    const err = this.effAgl - f.clearance;
    if (Math.abs(err) < 1.5 && Math.abs(f.rise) < 0.5) return 0; // the flight assist's own altitude hold does the fine work
    const vs = Math.max(-4, Math.min(7, Math.max(0, f.rise) + err * 0.6));
    return vs > 0 ? vs / (f.vsUp || 7) : vs / (f.vsDn || 6);
  }

  // one-stick layout: height has priority over speed. Accelerating hard tilts
  // the rotor and eats the power the climb needs, so forward stick is reduced
  // while we are below the wanted height or torque is running out.
  speedYield() {
    const f = this.flight;
    if (!f || f.onGround || this.effAgl == null) return 0.85;
    const short = Math.max(0, this.effAgl - f.clearance);
    // far too low for what lies ahead (a slope or wall): the factor turns negative = brake
    let k = 0.85 * Math.max(-0.6, 1 - short / 10);
    if (k > 0 && f.torque > 0.88) k *= Math.max(0.2, 1 - (f.torque - 0.88) * 6);
    if (k > 0 && f.vs < -2 && short > 2) k *= 0.5;
    this.yieldK = this.yieldK === undefined ? k : this.yieldK + (k - this.yieldK) * 0.08;
    return Math.min(k, this.yieldK + 0.02); // brake at once, give speed back slowly
  }

  // input pipeline hook
  poll() {
    if (!this.enabled) return null;
    const L = this.sticks.L, R = this.sticks.R;
    const lx = shape(L.x), ly = shape(L.y), rx = shape(R.x), ry = shape(R.y);
    let axes;
    if (this.layout === 'one') {
      if (this.gunner) axes = { cyclicRoll: lx, cyclicPitch: ly };
      else {
        const collective = this.altitude();
        axes = { cyclicPitch: ly * this.speedYield(), pedals: lx * 0.9, cyclicRoll: lx * 0.35, collective };
      }
    } else if (this.layout === 'pro') axes = { collective: ly, pedals: lx, cyclicPitch: ry, cyclicRoll: rx };
    else axes = { collective: ly, cyclicRoll: lx * 0.7 + rx * 0.45, pedals: rx * 0.85, cyclicPitch: ry };
    const held = new Set([...this.down, ...this.taps]);
    held.delete('up'); held.delete('down');
    this.taps.clear();
    const look = { dx: this.look.dx, dy: this.look.dy }; this.look.dx = this.look.dy = 0;
    return { axes, held, look, active: L.id !== null || R.id !== null };
  }
}
