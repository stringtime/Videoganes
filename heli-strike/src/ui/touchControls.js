// On-screen controller for phones and tablets (also usable with a mouse).
// Two floating thumb sticks, a fire button cluster and a small top bar.
// Dragging anywhere else on the screen moves the head / camera.
//
// Layouts
//   easy: left stick  ↕ climb / sink, ↔ slide sideways
//         right stick ↕ fly forward / back, ↔ turn (yaw + a little bank)
//   pro:  left stick  ↕ collective, ↔ pedals   (like a gamepad, mode 2)
//         right stick cyclic
const STICK_LABELS = {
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
  ['pause', 'pause', '❚❚', 'top', false],
];

const shape = (v) => { const a = Math.abs(v); if (a < 0.08) return 0; const t = (a - 0.08) / 0.92; return Math.sign(v) * (0.35 * t + 0.65 * t * t); };

export class TouchControls {
  constructor(input) {
    this.input = input;
    this.available = true;
    this.enabled = false;
    this.layout = input.helpers.touchLayout || 'easy';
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
      const up = () => { b.classList.remove('on'); if (def[4]) this.down.delete(def[1]); };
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
    this.layout = l === 'pro' ? 'pro' : 'easy';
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
  }

  // input pipeline hook
  poll() {
    if (!this.enabled) return null;
    const L = this.sticks.L, R = this.sticks.R;
    const lx = shape(L.x), ly = shape(L.y), rx = shape(R.x), ry = shape(R.y);
    let axes;
    if (this.layout === 'pro') axes = { collective: ly, pedals: lx, cyclicPitch: ry, cyclicRoll: rx };
    else axes = { collective: ly, cyclicRoll: lx * 0.7 + rx * 0.45, pedals: rx * 0.85, cyclicPitch: ry };
    const held = new Set([...this.down, ...this.taps]);
    this.taps.clear();
    const look = { dx: this.look.dx, dy: this.look.dy }; this.look.dx = this.look.dy = 0;
    return { axes, held, look, active: L.id !== null || R.id !== null };
  }
}
