// IHADSS-style helmet display drawn as a screen overlay (2D canvas).
// Every element can be switched off in the HUD settings; colour, brightness
// and scale are configurable. All values come from the display model.
import * as THREE from 'three';
import { clamp, DEG, wrap360 } from '../core/math.js';

export const HUD_ELEMENTS = {
  flight: 'Fluglage-Daten (Geschw., Höhe, VS)', heading: 'Kursband', horizon: 'Horizontlinie', fpv: 'Flugbahnvektor / Schwebe-Vektor',
  weapons: 'Waffenstatus', targets: 'Zielmarkierungen', waypoint: 'Wegpunkt-Marker', objectives: 'Missionsziel', warnings: 'Warnungen',
  assist: 'Assistenz-Status', engine: 'Drehmoment / Rotordrehzahl', wind: 'Windanzeige', inputs: 'Steuereingaben (Lernhilfe)', radio: 'Funk-Untertitel',
};
export const DEFAULT_HUD = {
  enabled: true, color: '#62ff8a', brightness: 1, scale: 1,
  elements: Object.fromEntries(Object.keys(HUD_ELEMENTS).map((k) => [k, k !== 'inputs'])),
};

export class HUD {
  constructor(canvas, settings) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.s = settings;
    this.messages = []; this.radio = [];
    this._v = new THREE.Vector3();
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = Math.round(innerWidth * dpr); this.cv.height = Math.round(innerHeight * dpr);
    this.dpr = dpr;
  }

  message(t, dur = 2) { this.messages.push({ t, dur }); if (this.messages.length > 3) this.messages.shift(); }
  radioLine(from, text, dur) { this.radio.push({ from, text, dur }); if (this.radio.length > 3) this.radio.shift(); }

  project(p, cam) {
    this._v.copy(p).project(cam);
    if (this._v.z > 1) return null;
    return [(this._v.x * 0.5 + 0.5) * innerWidth, (-this._v.y * 0.5 + 0.5) * innerHeight];
  }

  draw(dt, m, g) {
    const ctx = this.ctx, s = this.s, E = s.elements;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    for (const arr of [this.messages, this.radio]) for (let i = arr.length - 1; i >= 0; i--) { arr[i].dur -= dt; if (arr[i].dur <= 0) arr.splice(i, 1); }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = innerWidth, H = innerHeight;
    const col = s.color;
    ctx.globalAlpha = clamp(s.brightness, 0.2, 1) * (g.interact.active ? 0.35 : 1);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.6;
    const sc = s.scale * clamp(Math.min(W, H) / 800, 0.65, 1.4);
    const font = (px, w = 'bold') => { ctx.font = `${w} ${Math.round(px * sc)}px "Share Tech Mono", ui-monospace, monospace`; };
    const txt = (t, x, y, align = 'center', base = 'middle') => { ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(t, x, y); };
    const cx = W / 2, cy = H / 2;
    const f = m.flight;
    const cam = g.camera;

    if (s.enabled) {
      // ---- horizon line (world-stabilized)
      if (E.horizon) {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(g.heli.quaternion); fwd.y = 0; fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const base = cam.position.clone().addScaledVector(fwd, 2000);
        const a = this.project(base.clone().addScaledVector(right, -400), cam), b = this.project(base.clone().addScaledVector(right, 400), cam);
        if (a && b) { ctx.save(); ctx.setLineDash([24, 10]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore(); }
      }
      // ---- heading tape
      if (E.heading) {
        const y = 40 * sc, w = 360 * sc;
        ctx.save(); ctx.beginPath(); ctx.rect(cx - w / 2, y - 20 * sc, w, 50 * sc); ctx.clip();
        font(14);
        const hdgView = g.camera3.mode === 'cockpit' ? wrap360(f.heading - g.camera3.head.yaw / DEG) : f.heading;
        for (let a = -60; a <= 60; a += 5) {
          const v = Math.round(hdgView / 5) * 5 + a, x = cx + (v - hdgView) * 3 * sc, vv = wrap360(v);
          ctx.fillRect(x - 1, y, 2, vv % 10 ? 6 * sc : 11 * sc);
          if (vv % 30 === 0) txt({ 0: 'N', 90: 'O', 180: 'S', 270: 'W' }[vv] ?? String(vv / 10), x, y + 22 * sc);
        }
        ctx.restore();
        font(18); txt(String(Math.round(hdgView)).padStart(3, '0'), cx, y - 10 * sc);
        // waypoint bearing caret
        if (m.nav && E.waypoint) {
          const dx = ((m.nav.bearing - hdgView + 540) % 360) - 180;
          const x = cx + clamp(dx, -60, 60) * 3 * sc;
          ctx.beginPath(); ctx.moveTo(x, y + 30 * sc); ctx.lineTo(x - 6 * sc, y + 40 * sc); ctx.lineTo(x + 6 * sc, y + 40 * sc); ctx.closePath(); ctx.stroke();
        }
      }
      // ---- flight data
      if (E.flight) {
        font(22);
        const lx = cx - 230 * sc, rx = cx + 230 * sc;
        txt(`${Math.round(f.ias)}`, lx, cy, 'right'); font(12); txt('KM/H', lx, cy + 18 * sc, 'right');
        font(22); txt(`${Math.round(f.altRadar < 450 ? f.altRadar : f.altBaro)}${f.altRadar < 450 ? 'R' : ''}`, rx, cy, 'left'); font(12); txt(f.altRadar < 450 ? 'RADAR M' : 'BARO M', rx, cy + 18 * sc, 'left');
        // vertical speed scale
        const vsH = 90 * sc, vx = rx - 20 * sc;
        ctx.beginPath(); ctx.moveTo(vx, cy - vsH); ctx.lineTo(vx, cy + vsH); ctx.stroke();
        const vy = cy - clamp(f.vs / 10, -1, 1) * vsH;
        ctx.beginPath(); ctx.moveTo(vx - 10 * sc, vy); ctx.lineTo(vx, vy - 5 * sc); ctx.lineTo(vx, vy + 5 * sc); ctx.closePath(); ctx.fill();
        font(14); txt(`${f.vs >= 0 ? '+' : ''}${f.vs.toFixed(1)}`, vx - 14 * sc, vy, 'right');
        font(14); txt(`GS ${Math.round(f.gs)}`, lx, cy + 40 * sc, 'right');
      }
      if (E.engine) {
        font(18);
        const ty = cy + 120 * sc, lx = cx - 230 * sc;
        ctx.fillStyle = m.engine.torque > 100 ? '#ff5544' : col; txt(`TQ ${Math.round(m.engine.torque)}%`, lx, ty, 'right');
        ctx.fillStyle = m.engine.nr < 95 || m.engine.nr > 106 ? '#ff5544' : col; txt(`NR ${Math.round(m.engine.nr)}%`, lx, ty + 22 * sc, 'right');
        ctx.fillStyle = col;
      }
      // ---- flight path vector / hover velocity vector
      if (E.fpv) {
        if (f.gs > 30) {
          const v = g.heliVel.clone().normalize().multiplyScalar(500).add(cam.position);
          const p = this.project(v, cam);
          if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 7 * sc, 0, Math.PI * 2); ctx.moveTo(p[0] - 17 * sc, p[1]); ctx.lineTo(p[0] - 7 * sc, p[1]); ctx.moveTo(p[0] + 7 * sc, p[1]); ctx.lineTo(p[0] + 17 * sc, p[1]); ctx.moveTo(p[0], p[1] - 7 * sc); ctx.lineTo(p[0], p[1] - 14 * sc); ctx.stroke(); }
        } else {
          const hx = cx + 300 * sc, hy = cy + 150 * sc, R = 50 * sc;
          ctx.save(); ctx.globalAlpha *= 0.8; ctx.beginPath(); ctx.arc(hx, hy, R, 0, Math.PI * 2); ctx.stroke();
          const vx = clamp(f.velRight / 6, -1.2, 1.2) * R, vy = clamp(-f.velFwd / 6, -1.2, 1.2) * R;
          ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + vx, hy + vy); ctx.stroke();
          ctx.beginPath(); ctx.arc(hx + vx, hy + vy, 4 * sc, 0, Math.PI * 2); ctx.fill();
          font(12); txt('SCHWEBE-VEKTOR 6 M/S', hx, hy + R + 14 * sc); ctx.restore();
        }
      }
      // ---- sight / weapons
      if (E.weapons && m.weapons) {
        const w = m.weapons;
        // LOS reticle (where the gun/sight points)
        const sl = g.weapons.sightLine();
        const sp = this.project(sl.origin.clone().addScaledVector(sl.dir, 800), cam);
        if (sp) {
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(sp[0] - 22 * sc, sp[1]); ctx.lineTo(sp[0] - 8 * sc, sp[1]); ctx.moveTo(sp[0] + 8 * sc, sp[1]); ctx.lineTo(sp[0] + 22 * sc, sp[1]);
          ctx.moveTo(sp[0], sp[1] - 22 * sc); ctx.lineTo(sp[0], sp[1] - 8 * sc); ctx.moveTo(sp[0], sp[1] + 8 * sc); ctx.lineTo(sp[0], sp[1] + 22 * sc); ctx.stroke();
          if (w.selected === 'gun' && g.weapons.gunLimit) { font(14); ctx.fillStyle = '#ffaa33'; txt('LIMIT', sp[0], sp[1] + 34 * sc); ctx.fillStyle = col; }
          ctx.lineWidth = 1.6;
        }
        font(18);
        const by = H - 110 * sc;
        const ammo = w.selected === 'gun' ? m.gunRounds : w.selected === 'rkt' ? w.rockets : w.missiles;
        txt(`${m.systems.masterArm ? 'ARM' : 'SAFE'}  ${w.selectedLabel}  ${ammo}`, cx, by);
        font(14);
        txt(`SIGHT ${w.sight}   ${w.selected === 'gun' ? 'BURST ' + w.burstLabel : w.selected === 'rkt' ? 'SALVE ' + w.salvo : 'LST ' + w.laserCode}   FLR ${m.flares}`, cx, by + 22 * sc);
        if (w.lock) txt(`${w.lock.name}  ${(w.lock.range / 1000).toFixed(2)} KM  ${w.lock.lased ? 'LASER' : 'KEINE SICHT'}${w.selected === 'msl' ? (w.lock.inEnvelope ? '  ✓ REICHW.' : '  ✗ REICHW.') : ''}`, cx, by + 42 * sc);
      }
      // ---- targets
      if (E.targets) {
        for (const u of g.units) {
          if (!u.known || !u.alive) continue;
          const p = this.project(u.center(this._v), cam);
          if (!p) continue;
          const d = u.pos.distanceTo(g.playerPos);
          const r = clamp(2000 / d, 6, 18) * sc;
          ctx.strokeStyle = u.friendly ? '#55d8ff' : u.threat ? '#ff6655' : col;
          if (u.friendly) { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, Math.PI * 2); ctx.stroke(); }
          else if (u.threat) { ctx.beginPath(); ctx.moveTo(p[0], p[1] - r); ctx.lineTo(p[0] + r, p[1]); ctx.lineTo(p[0], p[1] + r); ctx.lineTo(p[0] - r, p[1]); ctx.closePath(); ctx.stroke(); }
          else ctx.strokeRect(p[0] - r, p[1] - r, r * 2, r * 2);
          if (g.weapons.lock === u) { ctx.lineWidth = 3; ctx.strokeRect(p[0] - r - 6, p[1] - r - 6, (r + 6) * 2, (r + 6) * 2); ctx.lineWidth = 1.6; }
          if (d < 3000) { font(11); ctx.fillStyle = ctx.strokeStyle; txt(`${u.name} ${(d / 1000).toFixed(1)}`, p[0], p[1] + r + 10 * sc); }
        }
        // locked target outside the view: arrow at the screen edge
        const L = g.weapons.lock;
        if (L && L.alive) {
          const v = L.center(new THREE.Vector3()).applyMatrix4(cam.matrixWorldInverse);
          const pr = this.project(L.center(new THREE.Vector3()), cam);
          const off = v.z > 0 || !pr || pr[0] < 0 || pr[0] > innerWidth || pr[1] < 0 || pr[1] > innerHeight;
          if (off) {
            const ang = Math.atan2(-v.y, v.x), cx = innerWidth / 2, cy = innerHeight / 2;
            const rx = cx - 70 * sc, ry = cy - 70 * sc, k = Math.min(rx / Math.abs(Math.cos(ang) || 1e-6), ry / Math.abs(Math.sin(ang) || 1e-6));
            const ax = cx + Math.cos(ang) * k, ay = cy + Math.sin(ang) * k, A = 16 * sc;
            ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
            ctx.fillStyle = '#ff6655'; ctx.beginPath(); ctx.moveTo(A, 0); ctx.lineTo(-A * 0.7, -A * 0.75); ctx.lineTo(-A * 0.3, 0); ctx.lineTo(-A * 0.7, A * 0.75); ctx.closePath(); ctx.fill();
            ctx.restore();
            font(12); ctx.fillStyle = '#ff6655'; txt(`${L.name} ${(L.pos.distanceTo(g.playerPos) / 1000).toFixed(1)}`, ax - Math.cos(ang) * 34 * sc, ay - Math.sin(ang) * 26 * sc);
          }
        }
        ctx.strokeStyle = col; ctx.fillStyle = col;
      }
      // ---- waypoint marker
      if (E.waypoint && m.nav) {
        const w = m.nav.waypoints[m.nav.current];
        if (w) {
          const h = g.terrain.height(w.x, w.z) + 30;
          const p = this.project(new THREE.Vector3(w.x, h, w.z), cam);
          if (p) { const r = 9 * sc; ctx.beginPath(); ctx.moveTo(p[0], p[1] - r); ctx.lineTo(p[0] + r, p[1]); ctx.lineTo(p[0], p[1] + r); ctx.lineTo(p[0] - r, p[1]); ctx.closePath(); ctx.stroke(); font(12); txt(`${w.name} ${(m.nav.distance / 1000).toFixed(1)}KM`, p[0], p[1] - 18 * sc); }
        }
      }
      // ---- wind
      if (E.wind) {
        const wx = W - 70 * sc, wy = 120 * sc;
        const rel = (m.flight.wind.from - (g.camera3.mode === 'cockpit' ? f.heading : f.heading)) * DEG;
        ctx.beginPath(); ctx.arc(wx, wy, 26 * sc, 0, Math.PI * 2); ctx.stroke();
        const L = clamp(m.flight.wind.speed / 15, 0.2, 1) * 24 * sc;
        ctx.save(); ctx.translate(wx, wy); ctx.rotate(rel + Math.PI); ctx.beginPath(); ctx.moveTo(0, L); ctx.lineTo(0, -L); ctx.lineTo(-5 * sc, -L + 8 * sc); ctx.moveTo(0, -L); ctx.lineTo(5 * sc, -L + 8 * sc); ctx.stroke(); ctx.restore();
        font(12); txt(`${Math.round(m.flight.wind.speed * 1.944)} KT`, wx, wy + 38 * sc);
      }
      // ---- assist
      if (E.assist) {
        font(13);
        const a = m.assist;
        const items = Object.entries(a.funcs).map(([k, v]) => `${{ attitude: 'ATT', hover: 'HOV', altitude: 'ALT', heading: 'HDG', trim: 'TRM', landing: 'LDG' }[k]}${v.state === 'OFF' ? '·' : v.state === 'FAIL' ? '✗' : v.active ? '●' : '○'}`);
        txt(`ASSIST ${a.custom ? 'BEN.' : a.level}  ${items.join(' ')}`, 16, H - 20 * sc, 'left');
        const fl = a.flags;
        const notes = [fl.altHold && `${fl.altHold.mode === 'radar' ? 'R' : 'B'}-HOLD ${Math.round(fl.altHold.value)}`, fl.torqueLimit && 'TQ LIMIT', fl.sinkLimited && 'SINK LIMIT', fl.sinkWarning && 'SINKRATE!', fl.driftWarning && 'DRIFT!'].filter(Boolean);
        if (notes.length) { ctx.fillStyle = '#ffcc44'; txt(notes.join('   '), cx, cy + 70 * sc); ctx.fillStyle = col; }
      }
      // ---- control inputs (learning aid)
      if (E.inputs && m.controls.final) {
        const c = m.controls.final, p = m.controls.pilot || {};
        const bx = W - 140 * sc, by = H - 150 * sc, R = 45 * sc;
        ctx.strokeRect(bx - R, by - R, R * 2, R * 2);
        ctx.beginPath(); ctx.arc(bx + (p.roll || 0) * R, by - (p.pitch || 0) * R, 4 * sc, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(bx + c.roll * R, by - c.pitch * R, 4 * sc, 0, Math.PI * 2); ctx.fill();
        ctx.strokeRect(bx + R + 12 * sc, by - R, 10 * sc, R * 2); ctx.fillRect(bx + R + 12 * sc, by + R - c.collective * R * 2, 10 * sc, c.collective * R * 2);
        ctx.strokeRect(bx - R, by + R + 10 * sc, R * 2, 8 * sc); ctx.fillRect(bx + c.yaw * R - 2, by + R + 10 * sc, 4, 8 * sc);
        font(10); txt('CYC ○ PILOT ● GESAMT', bx, by - R - 10 * sc);
      }
      // ---- objective
      if (E.objectives && g.mission.activeObjective) { font(15); txt(`▸ ${g.mission.activeObjective.text}`, 16, 80 * sc, 'left'); }
      // hoist and passengers (rescue missions)
      const M = g.mission;
      if (M.st) {
        const pax = M.localPax?.() || 0;
        if (pax) { font(15); txt(`PAX ${pax}/8`, 16, 100 * sc, 'left'); }
        if (M.hoistLocal > 0.02) {
          const bw = 220 * sc, bx = W / 2 - bw / 2, by = H * 0.7;
          font(14); txt('WINDE', W / 2, by - 8 * sc);
          ctx.strokeRect(bx, by, bw, 12 * sc); ctx.fillRect(bx, by, bw * Math.min(1, M.hoistLocal), 12 * sc);
        }
      }
    }
    // ---- warnings (always visible when enabled in settings, even with HUD off)
    if (E.warnings) {
      const ws = m.damage.warnings.filter((w) => w.level !== 'advisory').slice(0, 4);
      font(20);
      ws.forEach((w, i) => {
        const blink = !w.ack && Math.floor(performance.now() / 300) % 2;
        ctx.fillStyle = w.level === 'warning' ? (blink ? '#ff3020' : '#a01a10') : '#ffb020';
        txt(w.text, cx, 92 * sc + i * 24 * sc);
      });
      ctx.fillStyle = col;
    }
    // ---- messages & radio
    font(20);
    this.messages.forEach((mm, i) => { ctx.fillStyle = '#ffffff'; txt(mm.t, cx, cy - 120 * sc - i * 26 * sc); });
    if (E.radio) {
      font(15, 'normal');
      this.radio.forEach((r, i) => {
        const y = H - 70 * sc - (this.radio.length - 1 - i) * 22 * sc;
        const t = `[${r.from}] ${r.text}`;
        ctx.globalAlpha = 0.75; ctx.fillStyle = '#000'; const wdt = ctx.measureText(t).width; ctx.fillRect(cx - wdt / 2 - 8, y - 11 * sc, wdt + 16, 22 * sc);
        ctx.globalAlpha = 1; ctx.fillStyle = '#ffd890'; txt(t, cx, y);
      });
    }
    ctx.globalAlpha = 1;
  }
}
