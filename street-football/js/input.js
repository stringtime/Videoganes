'use strict';
/* Eingabe: Tastatur, Gamepad und Touch werden zu einem einheitlichen Zustand zusammengeführt. */
(function (SF) {
  const I = SF.Input = {};
  const keys = new Set();
  const edgeDown = new Set();
  const edgeUp = new Set();
  const BIND = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    sprint: ['ShiftLeft', 'ShiftRight'], pass: ['KeyJ', 'KeyX'], shoot: ['KeyK', 'KeyC'], lob: ['KeyL', 'KeyV'],
    trick: ['KeyQ', 'KeyZ'], flick: ['KeyE', 'KeyB'], pause: ['Escape', 'KeyP'], camera: ['KeyF'], skip: ['Space', 'Enter'],
  };
  I.BIND = BIND;
  const st = I.state = {
    mx: 0, my: 0, sprint: false, shoot: false, any: false,
    passP: false, shootP: false, shootR: false, lobP: false, trickP: false, flickP: false, pauseP: false, cameraP: false, skipP: false,
    tdx: 0, tdy: 0, // Trickrichtung (Bildschirm)
    device: 'keyboard',
  };
  const touch = { mx: 0, my: 0, sprint: false, stickSprint: false, shoot: false, tdx: null, tdy: 0, down: new Set(), up: new Set() };
  let pad = { prev: [], flickReady: true };

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (!keys.has(e.code)) edgeDown.add(e.code);
    keys.add(e.code); st.device = 'keyboard';
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code) && I.captureKeys) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys.delete(e.code); edgeUp.add(e.code); });
  window.addEventListener('blur', () => keys.clear());

  const held = (a) => BIND[a].some((c) => keys.has(c));
  const down = (a) => BIND[a].some((c) => edgeDown.has(c));
  const up = (a) => BIND[a].some((c) => edgeUp.has(c));

  I.update = function () {
    let mx = (held('right') ? 1 : 0) - (held('left') ? 1 : 0);
    let my = (held('up') ? 1 : 0) - (held('down') ? 1 : 0);
    let sprint = held('sprint'), shoot = held('shoot');
    let passP = down('pass'), shootP = down('shoot'), shootR = up('shoot'), lobP = down('lob'), trickP = down('trick'), flickP = down('flick');
    let pauseP = down('pause'), cameraP = down('camera'), skipP = down('skip') || passP || shootP;
    let tdx = mx, tdy = my;

    // Gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((p) => p && p.connected);
    if (gp) {
      const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const bd = (i) => b(i) && !pad.prev[i];
      const bu = (i) => !b(i) && pad.prev[i];
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.2) { mx = ax; my = -ay; st.device = 'pad'; }
      if (b(12)) my = 1; if (b(13)) my = -1; if (b(14)) mx = -1; if (b(15)) mx = 1;
      sprint = sprint || b(5) || b(7);
      shoot = shoot || b(1);
      if (bd(0)) passP = true; if (bd(1)) shootP = true; if (bu(1)) shootR = true; if (bd(2)) lobP = true;
      if (bd(3) || bd(11)) flickP = true; if (bd(4) || bd(6)) { trickP = true; tdx = mx; tdy = my; }
      if (bd(9)) pauseP = true; if (bd(8)) cameraP = true;
      if (bd(0) || bd(1) || bd(9)) skipP = true;
      const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0, rm = Math.hypot(rx, ry);
      if (rm > 0.65 && pad.flickReady) { trickP = true; tdx = rx; tdy = -ry; pad.flickReady = false; st.device = 'pad'; }
      if (rm < 0.3) pad.flickReady = true;
      if (gp.buttons.some((x) => x.pressed)) st.device = 'pad';
      pad.prev = gp.buttons.map((x) => x.pressed);
    }
    // Touch
    if (Math.hypot(touch.mx, touch.my) > 0.15) { mx = touch.mx; my = touch.my; }
    sprint = sprint || touch.sprint || touch.stickSprint; shoot = shoot || touch.shoot;
    if (touch.down.has('pass')) passP = true; if (touch.down.has('shoot')) shootP = true; if (touch.up.has('shoot')) shootR = true;
    if (touch.down.has('lob')) lobP = true; if (touch.down.has('trick')) { trickP = true; if (touch.tdx !== null) { tdx = touch.tdx; tdy = touch.tdy; } else { tdx = mx; tdy = my; } } if (touch.down.has('flick')) flickP = true;
    if (touch.down.size) skipP = true;
    touch.down.clear(); touch.up.clear();

    const m = Math.hypot(mx, my); if (m > 1) { mx /= m; my /= m; }
    Object.assign(st, { mx, my, sprint, shoot, passP, shootP, shootR, lobP, trickP, flickP, pauseP, cameraP, skipP, tdx, tdy });
    st.any = passP || shootP || lobP || trickP || flickP || pauseP || skipP;
    edgeDown.clear(); edgeUp.clear();
  };

  // ---------- Touch-Steuerung ----------
  let touchSeen = matchMedia('(pointer: coarse)').matches;
  I.isTouch = () => touchSeen;
  I.onTouchSeen = null;
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && !touchSeen) { touchSeen = true; if (I.onTouchSeen) I.onTouchSeen(); }
    if (e.pointerType === 'touch') st.device = 'touch';
  }, true);
  const buzz = (ms = 8) => { try { if (navigator.vibrate && I.haptics !== false) navigator.vibrate(ms); } catch (e) { /* ignore */ } };

  I.setupTouch = function (root) {
    const zone = root.querySelector('.tzone'), stick = root.querySelector('.tstick'), knob = root.querySelector('.tknob');
    let sid = null, cx = 0, cy = 0;
    const R = 56;
    const move = (e) => {
      if (e.pointerId !== sid) return;
      let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
      const sprint = d > R * 1.25;
      if (sprint !== touch.stickSprint) { touch.stickSprint = sprint; stick.classList.toggle('sprint', sprint); if (sprint) buzz(6); }
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      touch.mx = dx / R; touch.my = -dy / R;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (sid !== null) return;
      e.preventDefault();
      sid = e.pointerId; try { zone.setPointerCapture(sid); } catch (err) { /* ignore */ }
      cx = e.clientX; cy = e.clientY;
      stick.style.left = cx + 'px'; stick.style.top = cy + 'px';
      stick.classList.add('active');
      move(e);
    });
    zone.addEventListener('pointermove', move);
    const end = (e) => {
      if (e.pointerId !== sid) return;
      sid = null; touch.mx = touch.my = 0; touch.stickSprint = false;
      knob.style.transform = ''; stick.style.left = ''; stick.style.top = '';
      stick.classList.remove('active', 'sprint');
    };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);

    root.querySelectorAll('[data-tb]').forEach((b) => {
      const a = b.dataset.tb;
      let pid = null, sx = 0, sy = 0, fired = false;
      const fireTrick = (dx, dy) => {
        if (fired) return; fired = true;
        const d = Math.hypot(dx, dy);
        if (d > 22) { touch.tdx = dx / d; touch.tdy = -dy / d; } else touch.tdx = null;
        touch.down.add('trick');
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        pid = e.pointerId; try { b.setPointerCapture(pid); } catch (err) { /* ignore */ }
        sx = e.clientX; sy = e.clientY; fired = false;
        b.classList.add('on'); buzz();
        if (a === 'trick') return; // Trick erst nach Wischen/Loslassen (Wischrichtung = Trickrichtung)
        touch.down.add(a);
        if (a === 'sprint') touch.sprint = true;
        if (a === 'shoot') touch.shoot = true;
      });
      b.addEventListener('pointermove', (e) => {
        if (e.pointerId !== pid || a !== 'trick') return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.hypot(dx, dy) > 34) fireTrick(dx, dy);
      });
      const rel = (e) => {
        if (e.pointerId !== pid) return;
        pid = null; b.classList.remove('on');
        if (a === 'trick') fireTrick(e.clientX - sx, e.clientY - sy);
        if (a === 'sprint') touch.sprint = false;
        if (a === 'shoot') { touch.shoot = false; touch.up.add('shoot'); }
      };
      b.addEventListener('pointerup', rel); b.addEventListener('pointercancel', rel);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  };
})(window.SF);
