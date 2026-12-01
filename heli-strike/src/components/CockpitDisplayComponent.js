// CockpitDisplayComponent
// Draws the two multi-purpose displays (MPD), the up-front display (EUFD),
// standby instruments, assist annunciator panel and radio panel from the
// display model. Page buttons are defined here so drawing and interaction
// share one table.
import { MPD_PAGES } from '../game/cockpitModel.js';
import { ASSIST_FUNCS, ASSIST_SHORT, ASSIST_LEVELS } from './FlightAssistComponent.js';
import { clamp, wrap360 } from '../core/math.js';

const GRN = '#5dff7a', DIM = '#2a8a3c', WHT = '#e8f4ea', AMB = '#ffb22e', RED = '#ff4a3a', CYA = '#55d8ff', BG = '#020a04';

// Side buttons per page: [label(model) -> string, action id]
export const PAGE_BUTTONS = {
  FLT: {
    L: [[() => 'ASSIST\nSTUFE', 'assistCycle'], [(m) => `HOVER\n${m.ui.hoverMode ? 'EIN' : 'AUS'}`, 'fltHover'], null, null, [() => 'TRIM\nRESET', 'trimReset']],
    R: [[(m) => `ALT\n${m.ui.altSrc}`, 'fltAltSrc'], null, null, null, [() => 'ACK', 'ack']],
  },
  TSD: {
    L: [[(m) => `RNG\n${m.ui.tsdRange / 1000}KM`, 'tsdRangeUp'], [() => 'RNG −', 'tsdRangeDown'], [(m) => `BEDR.\n${m.ui.tsdThreats ? 'EIN' : 'AUS'}`, 'tsdThreats'], null, null],
    R: [[() => 'WP ▶', 'wpNext'], [() => 'WP ◀', 'wpPrev'], [(m) => (m.ui.tsdNorthUp ? 'NORD\nOBEN' : 'KURS\nOBEN'), 'tsdOrient'], null, [() => 'ACK', 'ack']],
  },
  WPN: {
    L: [[() => 'GUN', 'wpnGun'], [() => 'RKT', 'wpnRocket'], [() => 'MSL', 'wpnMissile'], [(m) => (m.systems.masterArm ? 'ARMED' : 'SAFE'), 'masterArm'], [() => 'ACQ', 'lock']],
    R: [[(m) => `BURST\n${m.weapons?.burstLabel ?? ''}`, 'gunBurst'], [(m) => `SALVO\n${m.weapons?.salvo ?? ''}`, 'rocketSalvo'], [(m) => `SIGHT\n${m.weapons?.sight ?? ''}`, 'sightMode'], [(m) => `CM\n${m.systems.cmAuto ? 'AUTO' : 'MAN'}`, 'cmAuto'], [(m) => (m.ui.jettArmed ? 'JETT\nBESTÄT.' : 'JETT'), 'jettison']],
  },
  ENG: {
    L: [[(m) => (m.engine.startSeq ? `START\n${m.engine.startSeq}` : 'START\nSEQ'), 'startEngines'], [() => 'ENG 1\nHEBEL', 'eng1'], [() => 'ENG 2\nHEBEL', 'eng2'], null, null],
    R: [null, null, null, null, [() => 'ACK', 'ack']],
  },
  FUEL: { L: [null, null, null, null, null], R: [null, null, null, null, [() => 'ACK', 'ack']] },
  SYS: {
    L: ASSIST_FUNCS.slice(0, 5).map((f) => [(m) => `${ASSIST_SHORT[f]}\n${m.assist.funcs[f].state}`, 'assist.' + f]),
    R: [[(m) => `LDG\n${m.assist.funcs.landing.state}`, 'assist.landing'], [(m) => `STUFE\n${m.assist.custom ? 'BEN.' : m.assist.level}`, 'assistCycle'], [() => 'STÄRKE\n+', 'assistStrUp'], [() => 'STÄRKE\n−', 'assistStrDown'], [() => 'BIT\nTEST', 'bit']],
  },
};

export class CockpitDisplayComponent {
  constructor(cockpit) {
    this.c = cockpit;
    this.d = cockpit.displays;
    this.page = { L: 'FLT', R: 'TSD' };
    this.ui = { hoverMode: false, altSrc: 'BARO', tsdRange: 5000, tsdThreats: true, tsdNorthUp: false, jettArmed: false, brightness: { L: 1, R: 1 }, selAssist: 'attitude' };
    this.frame = 0;
    this.time = 0;
  }

  setPage(side, page) { if (MPD_PAGES.includes(page)) this.page[side] = page; }

  sideAction(side, col, idx) {
    const def = PAGE_BUTTONS[this.page[side]]?.[col]?.[idx];
    return def ? def[1] : null;
  }

  update(dt, model) {
    this.time += dt;
    this.frame++;
    const m = { ...model, ui: this.ui };
    // stagger redraws (each surface ~20 Hz)
    const f = this.frame % 3;
    if (f === 0) this.drawMPD('L', m);
    if (f === 1) this.drawMPD('R', m);
    if (f === 2) { this.drawEUFD(m); this.drawStandby(m); this.drawAssist(m); this.drawRadio(m); }
  }

  // ------------------------------------------------------------ helpers
  text(ctx, s, x, y, col = GRN, size = 22, align = 'left', weight = 'bold') {
    ctx.fillStyle = col; ctx.font = `${weight} ${size}px "Share Tech Mono", ui-monospace, monospace`; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }

  frameMPD(ctx, side, m) {
    ctx.fillStyle = BG; ctx.fillRect(0, 0, 512, 512);
    // page tabs (top buttons T1..T6)
    MPD_PAGES.forEach((p, i) => {
      const x = 512 / 2 + (-0.0875 + i * 0.035) / 0.21 * 512;
      const act = this.page[side] === p;
      if (act) { ctx.fillStyle = GRN; ctx.fillRect(x - 34, 4, 68, 26); }
      this.text(ctx, p, x, 18, act ? BG : GRN, 20, 'center');
    });
    // side labels
    const defs = PAGE_BUTTONS[this.page[side]];
    for (const col of ['L', 'R']) {
      (defs?.[col] || []).forEach((def, i) => {
        if (!def) return;
        const y = 256 - (0.08 - i * 0.04) / 0.21 * 512;
        const lines = def[0](m).split('\n');
        lines.forEach((ln, k) => this.text(ctx, ln, col === 'L' ? 6 : 506, y + (k - (lines.length - 1) / 2) * 18, WHT, 17, col === 'L' ? 'left' : 'right'));
        ctx.fillStyle = GRN; ctx.fillRect(col === 'L' ? 0 : 508, y - 8, 4, 16);
      });
    }
  }

  drawMPD(side, m) {
    const s = this.d['mpd' + side], ctx = s.ctx;
    ctx.save();
    this.frameMPD(ctx, side, m);
    ctx.save(); ctx.beginPath(); ctx.rect(70, 36, 372, 470); ctx.clip();
    const pg = this.page[side];
    if (pg === 'FLT') this.pageFLT(ctx, m);
    else if (pg === 'TSD') this.pageTSD(ctx, m);
    else if (pg === 'WPN') this.pageWPN(ctx, m);
    else if (pg === 'ENG') this.pageENG(ctx, m);
    else if (pg === 'FUEL') this.pageFUEL(ctx, m);
    else if (pg === 'SYS') this.pageSYS(ctx, m);
    ctx.restore();
    // master warning banner bottom
    const top = m.damage.warnings[0];
    if (top && top.level !== 'advisory') {
      ctx.fillStyle = top.level === 'warning' ? RED : AMB; ctx.fillRect(70, 482, 372, 26);
      this.text(ctx, top.text, 256, 495, BG, 18, 'center');
    }
    const b = this.ui.brightness[side];
    if (b < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - b})`; ctx.fillRect(0, 0, 512, 512); }
    ctx.restore();
    s.tex.needsUpdate = true;
  }

  pageFLT(ctx, m) {
    const f = m.flight;
    const cx = 256, cy = 230, R = 120;
    if (this.ui.hoverMode) return this.hoverPage(ctx, m);
    // attitude
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy); ctx.rotate(-f.bank * Math.PI / 180);
    const off = clamp(f.pitch * 4, -R * 1.5, R * 1.5);
    ctx.fillStyle = '#0c3a5c'; ctx.fillRect(-300, -600 + off, 600, 600);
    ctx.fillStyle = '#3a2a12'; ctx.fillRect(-300, off, 600, 600);
    ctx.strokeStyle = WHT; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-300, off); ctx.lineTo(300, off); ctx.stroke();
    for (let p = -30; p <= 30; p += 5) {
      if (!p) continue;
      const y = off - p * 4, w = p % 10 ? 22 : 45;
      ctx.beginPath(); ctx.moveTo(-w, y); ctx.lineTo(w, y); ctx.stroke();
      if (!(p % 10)) this.text(ctx, String(Math.abs(p)), w + 18, y, WHT, 14, 'center');
    }
    ctx.restore();
    ctx.strokeStyle = GRN; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = AMB; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(cx - 60, cy); ctx.lineTo(cx - 18, cy); ctx.lineTo(cx - 10, cy + 10); ctx.moveTo(cx + 60, cy); ctx.lineTo(cx + 18, cy); ctx.lineTo(cx + 10, cy + 10); ctx.stroke();
    // bank pointer
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-f.bank * Math.PI / 180);
    ctx.fillStyle = WHT; ctx.beginPath(); ctx.moveTo(0, -R + 2); ctx.lineTo(-7, -R + 16); ctx.lineTo(7, -R + 16); ctx.fill(); ctx.restore();
    // slip ball
    const sx = clamp(f.slip * 4, -40, 40);
    ctx.strokeStyle = WHT; ctx.strokeRect(cx - 45, cy + R + 10, 90, 18);
    ctx.fillStyle = WHT; ctx.beginPath(); ctx.arc(cx + sx, cy + R + 19, 7, 0, Math.PI * 2); ctx.fill();
    // tapes
    this.tape(ctx, 90, cy, f.ias, 'KM/H', 20, GRN);
    this.tape(ctx, 422, cy, this.ui.altSrc === 'RAD' ? f.altRadar : f.altBaro, this.ui.altSrc === 'RAD' ? 'R-ALT' : 'ALT M', 50, GRN);
    // VSI
    this.text(ctx, `VS ${f.vs >= 0 ? '+' : ''}${f.vs.toFixed(1)}`, 422, cy + 70, f.vs < -6 ? AMB : GRN, 18, 'center');
    this.text(ctx, `R ${Math.round(f.altRadar)}`, 422, cy - 70, GRN, 18, 'center');
    // heading
    this.text(ctx, String(Math.round(f.heading)).padStart(3, '0') + '°', cx, 58, WHT, 26, 'center');
    // bottom data
    this.text(ctx, `TQ ${Math.round(m.engine.torque)}%`, 90, 400, m.engine.torque > 100 ? RED : GRN, 20);
    this.text(ctx, `NR ${Math.round(m.engine.nr)}%`, 90, 425, m.engine.nr < 95 ? RED : GRN, 20);
    this.text(ctx, `G ${f.gload.toFixed(1)}`, 90, 450, GRN, 20);
    this.text(ctx, `WIND ${String(Math.round(f.wind.from)).padStart(3, '0')}/${Math.round(f.wind.speed * 1.944)}KT`, 420, 400, CYA, 18, 'right');
    this.text(ctx, `DA ${Math.round(f.densityAlt)}M  OAT ${Math.round(f.oat)}°`, 420, 425, CYA, 16, 'right');
    const lvl = m.assist.custom ? 'BEN.' : m.assist.level;
    this.text(ctx, `ASSIST ${lvl}`, 420, 450, WHT, 18, 'right');
    if (m.assist.flags.altHold) this.text(ctx, `${m.assist.flags.altHold.mode === 'radar' ? 'R' : 'B'}-HOLD ${Math.round(m.assist.flags.altHold.value)}`, 256, 470, CYA, 16, 'center');
  }

  hoverPage(ctx, m) {
    const f = m.flight, cx = 256, cy = 250;
    ctx.strokeStyle = DIM; ctx.lineWidth = 2;
    for (const r of [50, 100, 150]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
    this.text(ctx, 'HOVER  (1 RING = 5 M/S)', cx, 60, WHT, 18, 'center');
    const vx = clamp(f.velRight * 10, -170, 170), vy = clamp(-f.velFwd * 10, -170, 170);
    ctx.strokeStyle = GRN; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + vx, cy + vy); ctx.stroke();
    ctx.fillStyle = GRN; ctx.beginPath(); ctx.arc(cx + vx, cy + vy, 8, 0, Math.PI * 2); ctx.fill();
    // acceleration cue is the pilot stick
    const p = m.controls.final;
    if (p) { ctx.strokeStyle = CYA; ctx.strokeRect(cx + p.roll * 60 - 8, cy - p.pitch * 60 - 8, 16, 16); }
    this.text(ctx, `R-ALT ${f.altRadar.toFixed(1)} M`, cx, 440, GRN, 22, 'center');
    this.text(ctx, `VS ${f.vs.toFixed(1)}`, cx, 466, f.vs < -2 ? AMB : GRN, 20, 'center');
  }

  tape(ctx, x, cy, v, label, step, col) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 44, cy - 110, 88, 220);
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.strokeRect(x - 44, cy - 110, 88, 220);
    ctx.save(); ctx.beginPath(); ctx.rect(x - 44, cy - 110, 88, 220); ctx.clip();
    const pxPer = 40 / step;
    const base = Math.floor(v / step) * step;
    for (let k = -4; k <= 4; k++) {
      const val = base + k * step, y = cy - (val - v) * pxPer;
      ctx.fillStyle = col; ctx.fillRect(x - 44, y - 1, 12, 2);
      this.text(ctx, String(Math.round(val)), x + 8, y, col, 16, 'center', 'normal');
    }
    ctx.restore();
    ctx.fillStyle = BG; ctx.fillRect(x - 40, cy - 15, 80, 30); ctx.strokeStyle = WHT; ctx.strokeRect(x - 40, cy - 15, 80, 30);
    this.text(ctx, String(Math.round(v)), x, cy, WHT, 22, 'center');
    this.text(ctx, label, x, cy + 125, col, 15, 'center');
  }

  pageTSD(ctx, m) {
    const nav = m.nav;
    const cx = 256, cy = 300, f = m.flight;
    const range = this.ui.tsdRange, scale = 200 / range;
    const rot = this.ui.tsdNorthUp ? 0 : -f.heading * Math.PI / 180;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1.5;
    for (const r of [0.5, 1]) { ctx.beginPath(); ctx.arc(cx, cy, 200 * r, 0, Math.PI * 2); ctx.stroke(); }
    this.text(ctx, `${(range / 2000).toFixed(1)}`, cx + 104, cy - 6, DIM, 14);
    if (!nav) return;
    const P = (wx, wz) => {
      const dx = (wx - nav.pos.x) * scale, dz = (wz - nav.pos.z) * scale;
      const c = Math.cos(rot), s = Math.sin(rot);
      return [cx + dx * c - dz * s, cy + dx * s + dz * c];
    };
    // terrain contour hints (sampled grid)
    if (nav.terrainSamples) {
      for (const t of nav.terrainSamples(range)) {
        const [x, y] = P(t.x, t.z);
        const rel = t.h - f.altBaro;
        ctx.fillStyle = rel > 0 ? 'rgba(255,80,40,0.25)' : rel > -150 ? 'rgba(255,190,40,0.15)' : 'rgba(80,200,90,0.06)';
        ctx.fillRect(x - 5, y - 5, 10, 10);
      }
    }
    // route
    ctx.strokeStyle = WHT; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.beginPath();
    nav.waypoints.forEach((w, i) => { const [x, y] = P(w.x, w.z); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
    nav.waypoints.forEach((w, i) => {
      const [x, y] = P(w.x, w.z);
      const cur = i === nav.current;
      ctx.strokeStyle = cur ? CYA : WHT; ctx.lineWidth = cur ? 3 : 2;
      ctx.beginPath(); ctx.arc(x, y, cur ? 11 : 8, 0, Math.PI * 2); ctx.stroke();
      this.text(ctx, w.name, x + 14, y - 10, cur ? CYA : WHT, 15);
    });
    // threats & targets
    for (const t of nav.contacts) {
      const [x, y] = P(t.x, t.z);
      if (t.threat && this.ui.tsdThreats && t.alive) {
        ctx.strokeStyle = 'rgba(255,74,58,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, t.range * scale, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = !t.alive ? DIM : t.friendly ? CYA : t.threat ? RED : AMB;
      ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 7, y + 6); ctx.lineTo(x - 7, y + 6); ctx.closePath(); ctx.fill();
      if (t.locked) { ctx.strokeStyle = WHT; ctx.strokeRect(x - 11, y - 11, 22, 22); }
    }
    // ownship
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(this.ui.tsdNorthUp ? f.heading * Math.PI / 180 : 0);
    ctx.fillStyle = GRN; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(9, 10); ctx.lineTo(0, 5); ctx.lineTo(-9, 10); ctx.closePath(); ctx.fill(); ctx.restore();
    // north arrow
    ctx.save(); ctx.translate(410, 70); ctx.rotate(rot); this.text(ctx, 'N', 0, -16, WHT, 16, 'center'); ctx.strokeStyle = WHT; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 14); ctx.stroke(); ctx.restore();
    // waypoint data
    const w = nav.waypoints[nav.current];
    if (w) {
      this.text(ctx, `${w.name}`, 80, 56, CYA, 20);
      this.text(ctx, `BRG ${String(Math.round(nav.bearing)).padStart(3, '0')}°  ${(nav.distance / 1000).toFixed(1)} KM`, 80, 80, WHT, 18);
      this.text(ctx, nav.eta != null ? `ETA ${Math.floor(nav.eta / 60)}:${String(Math.floor(nav.eta % 60)).padStart(2, '0')}` : 'ETA --:--', 80, 102, WHT, 18);
    }
  }

  pageWPN(ctx, m) {
    const w = m.weapons;
    this.text(ctx, m.systems.masterArm ? 'MASTER ARM' : 'MASTER SAFE', 256, 58, m.systems.masterArm ? RED : GRN, 24, 'center');
    if (!w) return;
    // aircraft plan view with stations
    const cx = 256, cy = 230;
    ctx.strokeStyle = GRN; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy - 90); ctx.lineTo(cx + 20, cy - 40); ctx.lineTo(cx + 20, cy + 90); ctx.lineTo(cx - 20, cy + 90); ctx.lineTo(cx - 20, cy - 40); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 150, cy); ctx.lineTo(cx + 150, cy); ctx.stroke();
    m.stores.forEach((s, i) => {
      const x = cx + [-125, -65, 65, 125][i];
      const sel = (w.selected === 'rkt' && s.type === 'rockets') || (w.selected === 'msl' && s.type === 'missiles');
      ctx.strokeStyle = sel ? CYA : GRN; ctx.lineWidth = sel ? 3 : 1.5;
      ctx.strokeRect(x - 24, cy + 8, 48, 60);
      const label = s.jettisoned ? 'JETT' : s.store === 'm261' ? 'RKT' : s.store === 'm299' ? 'MSL' : s.store === 'tank' ? 'TANK' : '—';
      this.text(ctx, label, x, cy + 24, sel ? CYA : GRN, 15, 'center');
      if (s.type && s.type !== 'fuel' && !s.jettisoned) this.text(ctx, String(s.count), x, cy + 50, WHT, 22, 'center');
    });
    // gun
    this.text(ctx, `30MM ${m.gunRounds}`, cx, cy - 112, w.selected === 'gun' ? CYA : GRN, 22, 'center');
    const lines = [
      `WAFFE  ${w.selectedLabel}`,
      `SICHT  ${w.sight}`,
      w.lock ? `ZIEL   ${w.lock.name} ${(w.lock.range / 1000).toFixed(1)} KM` : 'ZIEL   ---',
      w.lock ? `LASER  ${w.lock.lased ? 'AKTIV' : 'AUS'}  ${w.lock.inEnvelope ? 'IN REICHW.' : 'AUSSER REICHW.'}` : '',
      `TÄUSCHK. ${m.flares}  CM ${m.systems.cmAuto ? 'AUTO' : 'MAN'}`,
    ];
    lines.forEach((l, i) => this.text(ctx, l, 84, 345 + i * 26, i === 2 && w.lock ? CYA : WHT, 18));
    if (this.ui.jettArmed) this.text(ctx, 'NOTABWURF: R5 BESTÄTIGEN', 256, 470, RED, 18, 'center');
  }

  pageENG(ctx, m) {
    const e = m.engine;
    // Nr / Np
    this.bar(ctx, 100, 90, 'NR', e.nr, 0, 115, [95, 106], `${Math.round(e.nr)}%`);
    e.engines.forEach((en, i) => {
      const x = 190 + i * 150;
      this.text(ctx, `ENG ${i + 1}`, x + 30, 62, en.fire ? RED : WHT, 20, 'center');
      this.bar(ctx, x, 90, 'TQ', en.torque, 0, 125, [100, 115], `${Math.round(en.torque)}`);
      this.bar(ctx, x + 60, 90, 'TGT', en.tgt, 0, 950, [810, e.tgtLimit], `${Math.round(en.tgt)}`);
      const st = en.fire ? 'FIRE' : en.handle ? 'HANDLE' : en.starting ? 'START' : en.running ? en.lever : en.lever === 'OFF' ? 'OFF' : 'OUT';
      this.text(ctx, st, x + 30, 330, en.fire || (!en.running && en.lever !== 'OFF') ? RED : GRN, 20, 'center');
      this.text(ctx, `NG ${Math.round(en.ng)}%`, x + 30, 356, WHT, 17, 'center');
      this.text(ctx, `FF ${Math.round(en.fuelFlow)}`, x + 30, 380, WHT, 17, 'center');
      this.text(ctx, `ZUST ${Math.round(en.health * 100)}%`, x + 30, 404, en.health < 0.5 ? AMB : WHT, 17, 'center');
    });
    this.text(ctx, `GESAMT TQ ${Math.round(e.torque)}%   P ${Math.round(e.powerReq)} KW`, 256, 440, WHT, 18, 'center');
    this.text(ctx, `HYD PRI ${Math.round(m.damage.systems.find((s) => s.id === 'hydPrimary').health * 100)}%  UTIL ${Math.round(m.damage.systems.find((s) => s.id === 'hydUtility').health * 100)}%`, 256, 466, WHT, 17, 'center');
  }

  bar(ctx, x, y, label, v, min, max, [caution, limit], txt) {
    const h = 200, w = 40;
    ctx.strokeStyle = GRN; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, w, h);
    const f = clamp((v - min) / (max - min), 0, 1);
    ctx.fillStyle = v >= limit ? RED : v >= caution ? AMB : GRN;
    ctx.fillRect(x + 4, y + h - f * h, w - 8, f * h);
    for (const t of [caution, limit]) { const ty = y + h - (t - min) / (max - min) * h; ctx.fillStyle = t === limit ? RED : AMB; ctx.fillRect(x - 6, ty - 1, w + 12, 3); }
    this.text(ctx, label, x + w / 2, y + h + 16, WHT, 15, 'center');
    this.text(ctx, txt, x + w / 2, y + h + 36, WHT, 18, 'center');
  }

  pageFUEL(ctx, m) {
    const fu = m.fuel;
    this.text(ctx, 'KRAFTSTOFF', 256, 58, WHT, 22, 'center');
    fu.tanks.forEach((t, i) => {
      const x = 150 + i * 160, y = 100;
      ctx.strokeStyle = GRN; ctx.lineWidth = 2; ctx.strokeRect(x, y, 90, 140);
      const f = t.kg / t.capacity;
      ctx.fillStyle = f < 0.15 ? AMB : DIM; ctx.fillRect(x + 3, y + 140 - f * 137, 84, f * 137);
      this.text(ctx, t.label, x + 45, y + 158, WHT, 16, 'center');
      this.text(ctx, `${Math.round(t.kg)} KG`, x + 45, y + 180, WHT, 18, 'center');
    });
    fu.external.forEach((t, i) => this.text(ctx, `AUSSENTANK ST${t.station}: ${Math.round(t.kg)} KG`, 256, 300 + i * 22, CYA, 17, 'center'));
    const end = Number.isFinite(fu.endurance) ? `${Math.floor(fu.endurance / 60)}:${String(Math.floor(fu.endurance % 60)).padStart(2, '0')} H` : '--';
    const rows = [
      [`GESAMT ${Math.round(fu.total)} KG`, fu.total < 300 ? AMB : WHT],
      [`VERBRAUCH ${Math.round(fu.flow)} KG/H   REST ${end}`, WHT],
      [`GEWICHT ${Math.round(fu.mass)} / ${fu.maxGross} KG`, fu.mass > fu.maxGross ? RED : WHT],
      [`SCHWERPUNKT X ${fu.cg.x >= 0 ? '+' : ''}${(fu.cg.x * 100).toFixed(0)} CM  Z ${fu.cg.z >= 0 ? '+' : ''}${(fu.cg.z * 100).toFixed(0)} CM`, Math.abs(fu.cg.x) > 0.06 ? AMB : WHT],
      [fu.leak > 1 ? `LECK ${Math.round(fu.leak)} KG/H` : 'KEIN LECK', fu.leak > 1 ? RED : GRN],
    ];
    rows.forEach(([t, c], i) => this.text(ctx, t, 256, 360 + i * 24, c, 18, 'center'));
  }

  pageSYS(ctx, m) {
    this.text(ctx, 'FLUGASSISTENZ', 256, 56, WHT, 20, 'center');
    ASSIST_FUNCS.forEach((f, i) => {
      const a = m.assist.funcs[f], y = 86 + i * 24;
      const col = a.state === 'FAIL' ? RED : a.state === 'DEGR' ? AMB : a.state === 'OFF' ? DIM : GRN;
      const sel = this.ui.selAssist === f;
      if (sel) { ctx.fillStyle = 'rgba(93,255,122,0.12)'; ctx.fillRect(80, y - 11, 352, 22); }
      this.text(ctx, `${ASSIST_SHORT[f].padEnd(5)}${a.state.padEnd(5)}${a.mode.padEnd(7)}${Math.round(a.strength * 100)}%${a.active ? ' ●' : ''}`, 90, y, col, 18);
    });
    this.text(ctx, m.assist.custom ? 'STUFE: BENUTZERDEF.' : `STUFE ${m.assist.level}: ${ASSIST_LEVELS[m.assist.level].label.toUpperCase()}`, 256, 236, WHT, 15, 'center');
    this.text(ctx, 'SYSTEMZUSTAND', 256, 262, WHT, 20, 'center');
    m.damage.systems.forEach((s, i) => {
      const col = s.health < 0.3 ? RED : s.health < 0.7 ? AMB : GRN;
      const x = i % 2 ? 262 : 82, y = 288 + Math.floor(i / 2) * 22;
      this.text(ctx, `${s.label.slice(0, 13).padEnd(13)} ${String(Math.round(s.health * 100)).padStart(3)}`, x, y, col, 15);
    });
    if (this.bitResult) {
      const ok = this.bitResult.ok;
      this.text(ctx, ok ? 'BIT / CHECKLISTE OK' : 'BIT: ' + this.bitResult.items.filter(([, v]) => !v).map(([t]) => t).join(', '), 256, 460, ok ? GRN : AMB, 14, 'center');
    }
  }

  drawEUFD(m) {
    const s = this.d.eufd, ctx = s.ctx;
    ctx.fillStyle = '#060300'; ctx.fillRect(0, 0, 512, 214);
    const Y = '#ffc84a';
    // warnings column
    const ws = m.damage.warnings.slice(0, 6);
    ws.forEach((w, i) => this.text(ctx, w.text, 10, 18 + i * 30, w.level === 'warning' ? RED : w.level === 'caution' ? AMB : Y, 21, 'left', w.ack ? 'normal' : 'bold'));
    if (!ws.length) this.text(ctx, 'KEINE MELDUNG', 10, 18, Y, 20, 'left', 'normal');
    // separator
    ctx.fillStyle = '#5a3d10'; ctx.fillRect(300, 6, 2, 202);
    // radio + fuel + time
    const r = m.radio;
    if (r) {
      this.text(ctx, `COM ${r.freq}`, 312, 20, Y, 21);
      this.text(ctx, r.name, 312, 48, Y, 18);
    }
    this.text(ctx, `FUEL ${Math.round(m.fuel.total)} KG`, 312, 84, m.fuel.total < 300 ? RED : Y, 20);
    this.text(ctx, `LST ${m.weapons ? m.weapons.laserCode : '1688'}`, 312, 114, Y, 18);
    this.text(ctx, `TRIM ${m.assist.trim.pitch.toFixed(2)}/${m.assist.trim.roll.toFixed(2)}`, 312, 144, Y, 16);
    const t = m.missionTime || 0;
    this.text(ctx, `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`, 312, 176, Y, 22);
    s.tex.needsUpdate = true;
  }

  drawStandby(m) {
    const s = this.d.standby, ctx = s.ctx, f = m.flight;
    ctx.fillStyle = '#0c0d0e'; ctx.fillRect(0, 0, 512, 189);
    const R = 78;
    const gauge = (cx, label) => { ctx.fillStyle = '#050505'; ctx.beginPath(); ctx.arc(cx, 94, R, 0, Math.PI * 2); ctx.fill(); this.text(ctx, label, cx, 94 + R * 0.55, '#9a9a90', 14, 'center'); };
    const needle = (cx, a, len, col = '#f2f2e6') => { ctx.save(); ctx.translate(cx, 94); ctx.rotate(a); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-3, 6); ctx.lineTo(0, -len); ctx.lineTo(3, 6); ctx.fill(); ctx.restore(); };
    // airspeed (kt)
    gauge(90, 'KNOTS');
    for (let k = 0; k <= 200; k += 20) { const a = -2.6 + k / 200 * 5.2; ctx.save(); ctx.translate(90, 94); ctx.rotate(a); ctx.fillStyle = '#ddd'; ctx.fillRect(-1, -R + 4, 2, 12); ctx.restore(); }
    needle(90, -2.6 + clamp(f.ias / 1.852, 0, 200) / 200 * 5.2, R - 10);
    // attitude
    ctx.save(); ctx.beginPath(); ctx.arc(256, 94, R, 0, Math.PI * 2); ctx.clip();
    ctx.translate(256, 94); ctx.rotate(-f.bank * Math.PI / 180);
    const off = clamp(f.pitch * 2.6, -R, R);
    ctx.fillStyle = '#2f6db0'; ctx.fillRect(-200, -200 + off, 400, 200);
    ctx.fillStyle = '#6b4520'; ctx.fillRect(-200, off, 400, 200);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-200, off); ctx.lineTo(200, off); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(256 - 40, 94); ctx.lineTo(256 - 10, 94); ctx.moveTo(256 + 10, 94); ctx.lineTo(256 + 40, 94); ctx.stroke();
    // altimeter (ft like the real standby, labelled)
    gauge(422, 'ALT ×100 FT');
    const ft = f.altBaro * 3.281;
    for (let k = 0; k < 10; k++) { ctx.save(); ctx.translate(422, 94); ctx.rotate(k / 10 * Math.PI * 2); ctx.fillStyle = '#ddd'; ctx.fillRect(-1, -R + 4, 2, 12); ctx.restore(); }
    needle(422, (ft % 1000) / 1000 * Math.PI * 2, R - 10);
    needle(422, (ft % 10000) / 10000 * Math.PI * 2, R - 35, '#bbb');
    this.text(ctx, String(Math.round(ft)).padStart(5, '0'), 422, 94 - 28, '#9de09d', 14, 'center');
    s.tex.needsUpdate = true;
  }

  drawAssist(m) {
    const s = this.d.assist, ctx = s.ctx;
    ctx.fillStyle = '#0b0c0d'; ctx.fillRect(0, 0, 512, 155);
    const items = [...ASSIST_FUNCS, 'level'];
    this.text(ctx, 'FLIGHT ASSIST', 256, 18, '#9a9a90', 18, 'center');
    items.forEach((f, i) => {
      const x = 256 + (-0.084 + i * 0.028) / 0.198 * 512;
      let label, col, lit;
      if (f === 'level') { label = m.assist.custom ? 'BEN' : `L${m.assist.level}`; col = WHT; lit = true; }
      else {
        const a = m.assist.funcs[f];
        label = ASSIST_SHORT[f];
        col = a.state === 'FAIL' ? RED : a.state === 'DEGR' ? AMB : a.state === 'OFF' ? '#3a3f3a' : GRN;
        lit = a.state !== 'OFF';
        if (a.active && lit) { ctx.fillStyle = col; ctx.fillRect(x - 30, 98, 60, 6); }
      }
      ctx.fillStyle = lit ? 'rgba(255,255,255,0.05)' : 'transparent'; ctx.fillRect(x - 32, 40, 64, 52);
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.strokeRect(x - 32, 40, 64, 52);
      this.text(ctx, label, x, 66, col, 20, 'center');
    });
    const fl = m.assist.flags;
    const notes = [fl.torqueLimit && 'TQ LIMIT', fl.nrProtect && 'NR PROT', fl.sinkLimited && 'SINK LIM', fl.sinkWarning && 'SINK!', fl.driftWarning && 'DRIFT!'].filter(Boolean);
    this.text(ctx, notes.join('  '), 256, 130, AMB, 18, 'center');
    s.tex.needsUpdate = true;
  }

  drawRadio(m) {
    const s = this.d.radio, ctx = s.ctx;
    ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, 384, 144);
    const r = m.radio;
    if (r) {
      this.text(ctx, `${r.freq}`, 20, 40, '#ffb84a', 36);
      this.text(ctx, r.name, 20, 86, '#ffb84a', 22);
      this.text(ctx, r.tx ? 'TX' : 'RX', 330, 40, r.tx ? RED : '#6a5', 26, 'center');
      this.text(ctx, `PRESET ${r.preset + 1}`, 20, 122, '#c9a', 18);
    }
    s.tex.needsUpdate = true;
  }
}

export { wrap360 };
