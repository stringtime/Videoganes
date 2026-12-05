'use strict';
/* Spiellogik: Spieler, Ball, Tricks, KI, Torwart, Street-Meter, Tore, Wiederholung, Kamera. */
(function (SF) {
  const U = SF.U, F = SF.F, R = SF.BALL_R, G = SF.G;
  const V3 = THREE.Vector3;
  const TWO_PI = Math.PI * 2;
  const MAXM = () => SF.METER_MAX;

  function kitFor(crew, away, otherCrew) {
    const c = new THREE.Color(crew.c1), o = new THREE.Color(otherCrew.c1);
    const clash = Math.abs(c.r - o.r) + Math.abs(c.g - o.g) + Math.abs(c.b - o.b) < 0.55;
    const alt = new THREE.Color(crew.c2);
    const clash2 = Math.abs(alt.r - o.r) + Math.abs(alt.g - o.g) + Math.abs(alt.b - o.b) < 0.55;
    if (away && clash && clash2) return { shirt: crew.c3, shorts: crew.c2, socks: crew.c3, shoes: crew.c1, trim: crew.c1, numColor: crew.c1, main: crew.c3 };
    if (away && clash) return { shirt: crew.c2, shorts: crew.c1, socks: crew.c2, shoes: crew.c3, trim: crew.c1, numColor: crew.c1, main: crew.c2 };
    return { shirt: crew.c1, shorts: crew.c2, socks: crew.c1, shoes: crew.c3, trim: crew.c3, numColor: crew.c2 === '#ffffff' || crew.c2 === '#f8fafc' || crew.c2 === '#f1f7ea' ? crew.c2 : '#ffffff', main: crew.c1 };
  }

  class Team {
    constructor(m, idx, crew, other, human) {
      this.m = m; this.idx = idx; this.crew = crew; this.human = human;
      this.dir = idx === 0 ? 1 : -1;
      this.score = 0; this.style = 0; this.meter = 0; this.pot = 0; this.combo = 0; this.fever = 0;
      this.stats = { shots: 0, onTarget: 0, tricks: 0, pannas: 0, tackles: 0, passes: 0, poss: 0, goals: 0 };
      this.players = []; this.ctrl = null; this.chaser = null; this.presser = null;
      this.kit = kitFor(crew, idx === 1, other);
      this.color = this.kit.main;
      this.gkKit = { shirt: idx === 0 ? '#ff9f1c' : '#22d3ee', shorts: '#16161c', socks: idx === 0 ? '#ff9f1c' : '#22d3ee', shoes: '#16161c', trim: '#ffffff', gloves: '#f5f5f5', numColor: '#16161c' };
    }
    get ownGoalX() { return -this.dir * F.HL; }
    get oppGoalX() { return this.dir * F.HL; }
  }

  class Player {
    constructor(m, team, idx, def) {
      this.m = m; this.team = team; this.idx = idx; this.def = def; this.gk = idx === 0;
      this.model = SF.Models.buildPlayer({ look: def.look, kit: this.gk ? team.gkKit : team.kit, num: def.num, keeper: this.gk });
      m.scene.add(this.model.root);
      this.pos = new V3(); this.vel = new V3(); this.facing = 0;
      this.phase = Math.random() * 6; this.speedN = 0;
      this.act = null; this.jug = null; this.charge = -1; this.chargeFull = 0;
      this.stun = 0; this.kickCd = 0; this.tackleCd = 0;
      this.want = new V3(); this.sprint = false; this.faceTo = null;
      this.ai = { think: Math.random() * 0.3, dir: new V3(1, 0, 0), hold: 0, passReq: null, jugT: 0, jugLimit: 2, tz: 0, evade: 0 };
      this.pose = { kind: 'run', u: 0, phase: 0, speed: 0, sgn: 1, lift: 0 };
      this.goals = 0;
    }
    get name() { return this.def.nick; }
    fwd() { return { x: Math.sin(this.facing), z: Math.cos(this.facing) }; }
    busy() { return !!this.act; }
    distTo(x, z) { return U.hyp(x - this.pos.x, z - this.pos.z); }
  }

  class Match {
    constructor(app, cfg) {
      this.app = app; this.scene = app.scene; this.camera = app.camera; this.cfg = cfg;
      this.mode = SF.MODES[cfg.mode]; this.diff = Object.assign({}, SF.DIFF[cfg.difficulty] || SF.DIFF.normal);
      { const TU = SF.TUNING, d = this.diff;
        d.keeper = U.clamp(d.keeper + (TU.oppKeeper[cfg.oppKeeper] || 0), 0.2, 0.97);
        d.aim = U.clamp(d.aim + (TU.aim[cfg.aim] || 0), 0.5, 0.98);
        d.tackle = U.clamp(d.tackle * (TU.aiTackle[cfg.aiTackle] || 1), 0.05, 1);
        this.tempo = TU.tempo[cfg.tempo] || 1; }
      this.ui = SF.UI;
      const home = SF.CREWS.find((c) => c.id === cfg.home), away = SF.CREWS.find((c) => c.id === cfg.away);
      this.teams = [new Team(this, 0, home, away, true), new Team(this, 1, away, home, false)];
      this.players = [];
      this.teams.forEach((T) => {
        const n = cfg.mode === 'training' && T.idx === 1 ? 2 : 4;
        for (let i = 0; i < n; i++) { const p = new Player(this, T, i, T.crew.players[i]); T.players.push(p); this.players.push(p); }
      });
      // Ball
      this.ball = { pos: new V3(0, R, 0), vel: new V3(), owner: null, last: null, shot: null, passTo: null, curve: 0, mesh: SF.Models.buildBall(), bounceCd: 0 };
      this.scene.add(this.ball.mesh);
      // Markierung des gesteuerten Spielers
      const ringMat = new THREE.MeshBasicMaterial({ color: '#ffe14d', transparent: true, opacity: 0.95, depthWrite: false });
      this.ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 32), ringMat);
      this.ring.rotation.x = -Math.PI / 2; this.ring.renderOrder = 2; this.scene.add(this.ring);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 3), new THREE.MeshBasicMaterial({ color: '#ffe14d' }));
      arrow.rotation.x = Math.PI; this.arrow = arrow; this.scene.add(arrow);
      this.recvRing = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.4, 24), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false }));
      this.recvRing.rotation.x = -Math.PI / 2; this.recvRing.visible = false; this.scene.add(this.recvRing);

      this.fx = SF.FX.create(this.scene);
      this.clock = cfg.duration * 60; this.golden = false; this.pendingEnd = false;
      this.time = 0; this.timeScale = 1; this.slowT = 0; this.excite = 0.2; this.shake = 0;
      this.phase = 'kickoff'; this.phaseT = 0;
      this.camPos = new V3(0, 14, 24); this.camLook = new V3(0, 0, 0);
      this.rec = []; this.recAcc = 0; this.REC_MAX = 30 * 10;
      this.feverFX = false;
      this.kickoff(0, true);
    }

    other(T) { return this.teams[1 - T.idx]; }

    dispose() {
      const rm = (o) => { this.scene.remove(o); o.traverse((c) => { if (c.geometry && !c.geometry.userData.shared) c.geometry.dispose(); }); };
      this.players.forEach((p) => { rm(p.model.root); p.model.numMat.map.dispose(); p.model.numMat.dispose(); });
      rm(this.ball.mesh); rm(this.ring); rm(this.arrow); rm(this.recvRing);
      ['glow', 'dust', 'confetti'].forEach((k) => { this.scene.remove(this.fx[k].points); this.fx[k].points.geometry.dispose(); this.fx[k].mat.dispose(); });
      document.body.classList.remove('fever');
    }

    // ---------------------------------------------------------------- Anstoß
    kickoff(tIdx, first) {
      this.phase = 'kickoff'; this.phaseT = 0; this.kickTeam = tIdx;
      const b = this.ball;
      b.vel.set(0, 0, 0); b.shot = null; b.passTo = null; b.curve = 0;
      for (const T of this.teams) {
        T.combo = 0;
        for (const p of T.players) {
          p.act = null; p.stun = 0; p.jug = null; p.charge = -1; p.vel.set(0, 0, 0); p.kickCd = 0; p.tackleCd = 0; p.ai.passReq = null;
          const d = T.dir; let x, z;
          if (p.gk) { x = -d * (F.HL - 0.9); z = 0; }
          else if (this.cfg.mode === 'training' && T.idx === 1) { x = 4; z = 0; }
          else {
            const slots = T.idx === tIdx ? [[-0.55, 0], [-3.5, -5.5], [-3.5, 5.5]] : [[-6.5, 0], [-4.5, -4.5], [-4.5, 4.5]];
            const s = slots[p.idx - 1]; x = s[0] * d; z = s[1];
          }
          p.pos.set(x, 0, z); p.facing = d > 0 ? Math.PI / 2 : -Math.PI / 2;
          if (this.cfg.mode === 'training' && T.idx === 1 && !p.gk) p.facing = -Math.PI / 2;
        }
      }
      const kicker = this.teams[tIdx].players[1];
      b.owner = kicker; b.last = kicker;
      const f = kicker.fwd(); b.pos.set(kicker.pos.x + f.x * 0.5, R, kicker.pos.z + f.z * 0.5);
      const T0 = this.teams[0];
      if (T0.human) T0.ctrl = tIdx === 0 ? kicker : T0.players[1];
      this.phaseT = first ? -1.6 : -0.7;
      if (this.cfg.mode === 'training') this.phaseT = 1.5;
      this.ui.banner(first ? `${this.teams[0].crew.short} vs ${this.teams[1].crew.short}` : (this.golden ? 'GOLDEN GOAL' : 'ANSTOSS'), first ? this.mode.name : '', 1.2);
    }

    // ---------------------------------------------------------------- Hauptschleife
    update(rawDt) {
      const I = SF.Input.state;
      if (I.cameraP) this.app.toggleCamera();
      if (this.phase === 'replay') { this.updateReplay(rawDt, I); return; }
      if (this.slowT > 0) { this.slowT -= rawDt; if (this.slowT <= 0) this.timeScale = 1; }
      const dt = rawDt * this.timeScale;
      this.time += dt; this.phaseT += dt;

      if (this.phase === 'kickoff') {
        const steps = [[0.0, '3'], [0.6, '2'], [1.2, '1']];
        for (const [t, s] of steps) if (this.phaseT - dt < t && this.phaseT >= t && this.cfg.mode !== 'training') { this.ui.banner(s, '', 0.5); SF.Audio.count(false); }
        if (this.phaseT >= 1.8) { this.phase = 'play'; this.ui.banner('LOS!', '', 0.6); SF.Audio.whistle(false); SF.Audio.count(true); }
      }
      if (this.phase === 'play') {
        if (this.mode.clock) {
          this.clock -= dt;
          if (this.clock <= 0 && !this.golden) { this.clock = 0; this.onClockEnd(); }
        }
        this.updateHuman(dt);
        this.teamThink();
        for (const p of this.players) if (p !== this.teams[0].ctrl || p.gk) this.ai(p, dt);
        for (const T of this.teams) {
          if (T.fever > 0) { T.fever -= dt; T.meter = MAXM() * Math.max(0, T.fever / 15); if (T.fever <= 0) { T.fever = 0; T.meter = 0; this.ui.float('Fever vorbei', this.ballCarrierPos(), 'small'); } }
        }
        const o = this.ball.owner; if (o) o.team.stats.poss += dt;
      } else if (this.phase === 'goal') {
        this.updateCelebration(dt);
        if (this.phaseT > 3.4) {
          if (this.app.settings.replays && this.rec.length > 60) this.startReplay(); else this.afterGoal();
        }
      }
      for (const p of this.players) this.updatePlayer(p, dt);
      this.separate();
      this.updateBall(dt);
      if (this.phase === 'play') { this.checkPossession(); }
      this.record(dt);
      this.updateFeverFX();
      this.excite = U.damp(this.excite, 0.15 + (this.phase === 'goal' ? 1 : 0), 0.8, rawDt);
      SF.Audio.crowd(Math.min(1, this.excite));
      this.render(rawDt);
    }

    render(rawDt) {
      for (const p of this.players) {
        p.model.root.position.copy(p.pos); p.model.root.rotation.y = p.facing;
        this.computePose(p); SF.Models.applyPose(p.model, p.pose);
      }
      this.ball.mesh.position.copy(this.ball.pos);
      const c = this.teams[0].ctrl;
      const showRing = c && this.phase !== 'replay';
      this.ring.visible = this.arrow.visible = !!showRing;
      if (showRing) {
        this.ring.position.set(c.pos.x, 0.03, c.pos.z);
        this.ring.material.color.set(this.teams[0].fever > 0 ? '#ff7a1a' : '#ffe14d');
        this.arrow.position.set(c.pos.x, 2.45 + Math.sin(this.time * 6) * 0.06, c.pos.z);
        this.arrow.material.color.copy(this.ring.material.color);
      }
      const pt = this.ball.passTo;
      this.recvRing.visible = !!(pt && !this.ball.owner && this.phase === 'play');
      if (this.recvRing.visible) this.recvRing.position.set(pt.pos.x, 0.03, pt.pos.z);
      this.fx.update(rawDt * Math.max(0.3, this.timeScale));
      this.app.venue.update(rawDt, this.time, this.excite);
      this.updateCamera(rawDt);
      this.ui.hud(this);
    }

    slowmo(scale, dur) { this.timeScale = scale; this.slowT = dur; }

    // ---------------------------------------------------------------- Menschliche Steuerung
    inputDir(mx, my) { return { x: mx, z: -my, m: Math.min(1, U.hyp(mx, my)) }; }

    updateHuman(dt) {
      const T = this.teams[0];
      const I = SF.Input.state;
      let p = T.ctrl; if (!p || !T.human) return;
      const dir = this.inputDir(I.mx, I.my);
      const b = this.ball;
      p.want.set(dir.x, 0, dir.z); p.sprint = I.sprint;
      if (p.stun > 0) return;
      if (b.owner === p) {
        if (p.busy()) return;
        if (p.jug) {
          if (I.trickP) this.doTrick(p, 'atw');
          else if (I.shootP) this.volley(p, dir);
          else if (I.passP) this.pass(p, dir, false);
          else if (I.lobP) this.pass(p, dir, true);
          else if (I.flickP) this.endJuggle(p);
          return;
        }
        if (I.shootP && p.charge < 0) { p.charge = 0; p.chargeFull = 0; }
        if (p.charge >= 0) {
          p.charge = Math.min(1, p.charge + dt * 1.3);
          if (p.charge >= 1) p.chargeFull += dt;
          if (I.shootR || !I.shoot || p.chargeFull > 0.35) { const pw = p.charge; p.charge = -1; this.shoot(p, 0.3 + pw * 0.7, dir); }
          return;
        }
        if (I.passP) this.pass(p, dir, false);
        else if (I.lobP) { if (this.inChipRange(p)) this.chip(p, dir); else this.pass(p, dir, true); }
        else if (I.trickP) this.chooseTrick(p, this.inputDir(I.tdx, I.tdy), I.sprint);
        else if (I.flickP) this.doTrick(p, 'flickup');
      } else {
        p.charge = -1;
        const own = b.owner && b.owner.team === T;
        if (own) {
          if (I.passP && b.owner !== p) { b.owner.ai.passReq = p; this.ui.float('Hier!', p.pos, 'small'); }
        } else {
          if (I.passP) this.switchPlayer(T);
          if (I.shootP) this.tackle(p, I.sprint);
          // Passempfang ohne Eingabe: zum Ball laufen
          if (b.passTo === p && dir.m < 0.1) { const t = this.predictBall(Math.min(0.8, p.distTo(b.pos.x, b.pos.z) / 7)); this.moveTo(p, t.x, t.z, 1.5, 99); }
          else if (!b.owner && dir.m < 0.1 && p.distTo(b.pos.x, b.pos.z) < 4 && !b.shot) { this.moveTo(p, b.pos.x, b.pos.z, 1.0, 99); }
        }
      }
    }

    switchPlayer(T, auto) {
      const b = this.ball;
      if (!T.human) return;
      let best = null, bd = 1e9;
      for (const q of T.players) {
        if (q.gk || q === T.ctrl) continue;
        const d = q.distTo(b.pos.x, b.pos.z) + (q.stun > 0 ? 4 : 0);
        if (d < bd) { bd = d; best = q; }
      }
      if (!best) return;
      if (auto && T.ctrl && !T.ctrl.gk && T.ctrl.distTo(b.pos.x, b.pos.z) < bd + 2.5) return;
      T.ctrl = best; if (T.ctrl) T.ctrl.charge = -1;
      if (!auto) SF.Audio.ui();
    }

    // ---------------------------------------------------------------- KI
    teamThink() {
      const b = this.ball;
      for (const T of this.teams) {
        // Verfolger bei freiem Ball
        T.chaser = null; T.presser = null;
        let best = null, bt = 1e9;
        for (const p of T.players) {
          if (p.gk || p.stun > 0) continue;
          const d = p.distTo(b.pos.x, b.pos.z) + (b.passTo === p ? -6 : 0);
          if (d < bt) { bt = d; best = p; }
        }
        if (!b.owner) T.chaser = best;
        else if (b.owner.team !== T) {
          // Presser: nächster zum Ballführer
          let pb = null, pd = 1e9;
          for (const p of T.players) { if (p.gk || p.stun > 0) continue; const d = p.distTo(b.owner.pos.x, b.owner.pos.z); if (d < pd) { pd = d; pb = p; } }
          T.presser = pb;
          // Deckungszuordnung
          const O = this.other(T);
          const opps = O.players.filter((q) => !q.gk && q !== b.owner).sort((a, c) => Math.abs(a.pos.x - T.ownGoalX) - Math.abs(c.pos.x - T.ownGoalX));
          const defs = T.players.filter((q) => !q.gk && q !== pb);
          defs.forEach((d, i) => { d.ai.mark = opps[i] || null; });
        }
      }
    }

    ai(p, dt) {
      p.want.set(0, 0, 0); p.sprint = false; p.faceTo = null;
      if (p.stun > 0) return;
      const b = this.ball, T = p.team;
      p.ai.think -= dt;
      if (p.gk) return this.aiKeeper(p, dt);
      if (this.cfg.mode === 'training' && T.idx === 1) return this.aiSparring(p, dt);
      if (b.owner === p) return this.aiCarrier(p, dt);
      if (b.owner && b.owner.team === T) return this.aiSupport(p, dt);
      if (b.owner) return this.aiDefend(p, dt);
      return this.aiLoose(p, dt);
    }

    moveTo(p, x, z, arrive = 1.5, sprintDist = 6) {
      x = U.clamp(x, -F.HL + 0.5, F.HL - 0.5); z = U.clamp(z, -F.HW + 0.5, F.HW - 0.5);
      const dx = x - p.pos.x, dz = z - p.pos.z, d = U.hyp(dx, dz);
      if (d < 0.2) { p.want.set(0, 0, 0); return d; }
      const s = Math.min(1, d / arrive);
      p.want.set(dx / d * s, 0, dz / d * s);
      p.sprint = d > sprintDist;
      return d;
    }

    predictBall(t) {
      const b = this.ball;
      const decay = Math.max(0.3, 1 - t * 0.35);
      return { x: U.clamp(b.pos.x + b.vel.x * t * decay, -F.HL + 0.4, F.HL - 0.4), z: U.clamp(b.pos.z + b.vel.z * t * decay, -F.HW + 0.4, F.HW - 0.4) };
    }

    slot(p, mode) {
      const T = p.team, d = T.dir, b = this.ball.pos;
      const side = p.idx === 2 ? -1 : 1;
      let x, z;
      const wob = Math.sin(this.time * 0.6 + p.idx * 2.1) * 0.9;
      if (mode === 'attack') {
        if (p.idx === 1) { x = b.x - d * 7; z = b.z * 0.3; }
        else { x = b.x + d * (p.idx === 2 ? 5.5 : 3); z = side * 6 + b.z * 0.25; }
      } else {
        if (p.idx === 1) { x = U.lerp(T.ownGoalX + d * 3, b.x, 0.4); z = b.z * 0.5; }
        else { x = b.x - d * 4.5; z = side * 4.5 + b.z * 0.4; }
      }
      // nicht zu tief / nicht zu weit vorne
      const minX = T.ownGoalX + d * 2.5;
      if ((x - minX) * d < 0) x = minX;
      x = U.clamp(x + wob, -F.HL + 2, F.HL - 2); z = U.clamp(z + wob * 0.6, -F.HW + 1.2, F.HW - 1.2);
      return { x, z };
    }

    aiLoose(p, dt) {
      const T = p.team, b = this.ball;
      const humanCtrl = T.human ? T.ctrl : null;
      if (p === T.chaser && !(humanCtrl && humanCtrl.distTo(b.pos.x, b.pos.z) < p.distTo(b.pos.x, b.pos.z) + 1)) {
        const d = p.distTo(b.pos.x, b.pos.z);
        const t = this.predictBall(Math.min(1.2, d / 7.5));
        this.moveTo(p, t.x, t.z, 0.8, 2.5);
        if (b.pos.y > 0.4 && b.pos.y < 2.2 && d < 1.2 && !p.busy() && Math.random() < 0.05) { p.act = { kind: 'header', t: 0, dur: 0.4 }; }
        return;
      }
      const s = this.slot(p, b.last && b.last.team === T ? 'attack' : 'defend');
      this.moveTo(p, s.x, s.z, 2, 8);
    }

    aiSupport(p, dt) {
      const b = this.ball, c = b.owner;
      const s = this.slot(p, 'attack');
      // Abstand zum Ballführer
      const dx = s.x - c.pos.x, dz = s.z - c.pos.z, d = U.hyp(dx, dz);
      if (d < 4.5) { s.x = c.pos.x + dx / (d || 1) * 4.5; s.z = c.pos.z + dz / (d || 1) * 4.5; }
      // Gegnern ausweichen (freilaufen)
      const O = this.other(p.team);
      for (const q of O.players) {
        const ex = s.x - q.pos.x, ez = s.z - q.pos.z, e = U.hyp(ex, ez);
        if (e < 2.5 && e > 0.01) { s.z += (ez / e) * (2.5 - e); s.x += (ex / e) * (2.5 - e) * 0.5; }
      }
      this.moveTo(p, s.x, s.z, 2, 7);
    }

    aiDefend(p, dt) {
      const T = p.team, b = this.ball, c = b.owner;
      const humanTeam = T.human;
      if (p === T.presser) {
        // Menschliche Teams: KI presst nur, wenn der gesteuerte Spieler weiter weg ist
        if (humanTeam && T.ctrl && T.ctrl.distTo(c.pos.x, c.pos.z) < p.distTo(c.pos.x, c.pos.z) + 1.5) { this.markOrSlot(p); return; }
        if (c.gk) { this.markOrSlot(p); return; }
        const cf = c.fwd();
        // zwischen Ball und eigenes Tor stellen
        const gx = T.ownGoalX;
        const toG = U.hyp(gx - c.pos.x, -c.pos.z) || 1;
        const tx = c.pos.x + cf.x * 0.7 + (gx - c.pos.x) / toG * 0.6, tz = c.pos.z + cf.z * 0.7 + (-c.pos.z) / toG * 0.6;
        const d = this.moveTo(p, tx, tz, 0.8, 3.5);
        if (d > 2.5) p.want.multiplyScalar(1);
        const dc = p.distTo(c.pos.x, c.pos.z);
        if (dc < 3) p.faceTo = c.pos;
        if (dc < 1.6 && p.tackleCd <= 0 && !p.busy()) {
          const rate = humanTeam ? 0.45 : this.diff.tackle;
          if (Math.random() < rate * dt * 3.2) this.tackle(p, dc > 1.25 && Math.random() < 0.25);
        }
        return;
      }
      this.markOrSlot(p);
    }

    markOrSlot(p) {
      const T = p.team, m = p.ai.mark;
      if (m) {
        const gx = T.ownGoalX; const dx = gx - m.pos.x, dz = -m.pos.z, d = U.hyp(dx, dz) || 1;
        const bx = this.ball.pos.x - m.pos.x, bz = this.ball.pos.z - m.pos.z, bd = U.hyp(bx, bz) || 1;
        const k = 1.7;
        this.moveTo(p, m.pos.x + (dx / d * 0.6 + bx / bd * 0.4) * k, m.pos.z + (dz / d * 0.6 + bz / bd * 0.4) * k, 1.5, 5);
      } else { const s = this.slot(p, 'defend'); this.moveTo(p, s.x, s.z, 2, 6); }
    }

    nearestOpp(p, frontOnly) {
      const O = this.other(p.team), f = p.fwd();
      let best = null, bd = 1e9;
      for (const q of O.players) {
        if (q.stun > 0) continue;
        const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = U.hyp(dx, dz);
        if (frontOnly && (dx * f.x + dz * f.z) / (d || 1) < 0.35) continue;
        if (d < bd) { bd = d; best = q; }
      }
      return best ? { q: best, d: bd } : null;
    }

    aiCarrier(p, dt) {
      const T = p.team, ai = p.ai, b = this.ball;
      const gx = T.oppGoalX, dGoal = U.hyp(gx - p.pos.x, -p.pos.z);
      if (p.busy()) return;
      if (p.jug) {
        ai.jugT += dt;
        this.moveTo(p, gx, 0, 1, 99); p.sprint = false;
        if (ai.jugT > ai.jugLimit) { if (dGoal < 17) this.volley(p, { x: 0, z: 0, m: 0 }); else this.endJuggle(p); }
        else if (Math.random() < dt * 0.3 * this.diff.trick) this.doTrick(p, 'atw');
        return;
      }
      if (ai.passReq) { const r = ai.passReq; ai.passReq = null; if (!r.stun) { this.pass(p, { x: r.pos.x - p.pos.x, z: r.pos.z - p.pos.z, m: 1 }, false, r); return; } }
      const fever = T.fever > 0;
      const trickRate = (T.human ? 0.3 : this.diff.trick) * (0.6 + p.def.skill * 0.6);
      if (ai.think <= 0) {
        ai.think = (T.human ? 0.25 : this.diff.react) * U.rand(0.7, 1.3);
        const front = this.nearestOpp(p, true), any = this.nearestOpp(p, false);
        const range = 10 + p.def.shot * 4 + (fever ? 6 : 0);
        const angleOk = Math.abs(p.pos.z) < dGoal * 0.8 + 1.5;
        const gk = this.other(T).players[0];
        if (dGoal < range && angleOk && (Math.random() < 0.5 || dGoal < 8 || fever)) {
          const aimZ = (gk.pos.z > 0 ? -1 : 1) * F.GW * U.rand(0.25, 0.42);
          this.shoot(p, U.clamp(dGoal / 17 + 0.2, 0.45, 0.95), null, { aimZ });
          return;
        }
        if (front && front.d < 2.6) {
          if (Math.random() < trickRate) { this.aiTrick(p, front); return; }
          const tgt = this.pickReceiver(p, null);
          if (tgt && tgt.score > -0.5 && Math.random() < 0.7) { this.pass(p, null, tgt.lob, tgt.q); return; }
          ai.evade = (p.pos.z > front.q.pos.z ? 1 : -1);
        } else ai.evade *= 0.5;
        if (!front || front.d > 5) {
          if (Math.random() < trickRate * 0.12 && dGoal > 15) { this.doTrick(p, 'flickup'); ai.jugT = 0; ai.jugLimit = U.rand(1.2, 3); return; }
          if (Math.random() < trickRate * 0.15) { this.doTrick(p, 'stepover'); return; }
        }
        const tgt = this.pickReceiver(p, null);
        if (tgt && tgt.fwdGain > 4 && Math.random() < 0.28) { this.pass(p, null, tgt.lob, tgt.q); return; }
        if (any && any.d < 1.4 && tgt && Math.random() < 0.5) { this.pass(p, null, false, tgt.q); return; }
        if (Math.random() < 0.3) ai.tz = U.rand(-3.5, 3.5);
      }
      // Dribbelrichtung: zum Tor + Gegnern ausweichen + Wände meiden
      let dx = gx - T.dir * 2 - p.pos.x, dz = ai.tz - p.pos.z;
      const dl = U.hyp(dx, dz) || 1; dx /= dl; dz /= dl;
      const O = this.other(T);
      for (const q of O.players) {
        const ex = p.pos.x - q.pos.x, ez = p.pos.z - q.pos.z, e = U.hyp(ex, ez);
        if (e < 5 && e > 0.01) { const w = (5 - e) / 5 * 1.6; dx += ex / e * w * 0.6; dz += ez / e * w; }
      }
      dz += ai.evade * 0.8;
      if (p.pos.z > F.HW - 2.5) dz -= 1; if (p.pos.z < -F.HW + 2.5) dz += 1;
      const l = U.hyp(dx, dz) || 1;
      p.want.set(dx / l, 0, dz / l);
      const nOpp = this.nearestOpp(p, false);
      p.sprint = !nOpp || nOpp.d > 3.5 || fever;
    }

    aiTrick(p, front) {
      const f = p.fwd();
      const sidePos = { x: f.z, z: -f.x };
      const rel = (front.q.pos.x - p.pos.x) * sidePos.x + (front.q.pos.z - p.pos.z) * sidePos.z;
      const sgn = rel > 0 ? -1 : 1;
      const sideV = { x: sidePos.x * sgn, z: sidePos.z * sgn };
      const r = Math.random();
      if (front.d < 2.4 && !front.q.gk && r < 0.3 + p.def.skill * 0.3) return this.doTrick(p, 'panna', { opp: front.q });
      const k = Math.random();
      if (k < 0.3) return this.doTrick(p, 'roulette', { sideV });
      if (k < 0.5) return this.doTrick(p, 'elastico', { sideV });
      if (k < 0.7) return this.doTrick(p, 'rainbow');
      if (k < 0.85) return this.doTrick(p, 'stepover');
      return this.doTrick(p, 'dragback');
    }

    aiSparring(p, dt) {
      const b = this.ball, h = this.teams[0].ctrl;
      if (b.owner === p) {
        p.ai.hold += dt;
        if (p.ai.hold > 0.6 && h) { p.ai.hold = 0; this.pass(p, null, false, h); }
        return;
      }
      p.ai.hold = 0;
      if (!h) return;
      const hf = h.fwd();
      const tx = h.pos.x + hf.x * 2.3, tz = h.pos.z + hf.z * 2.3;
      this.moveTo(p, tx, tz, 2, 99); p.want.multiplyScalar(0.55); p.sprint = false;
      p.faceTo = h.pos;
      if (!b.owner && p.distTo(b.pos.x, b.pos.z) < 3 && b.vel.length() < 4) this.moveTo(p, b.pos.x, b.pos.z, 1, 99);
    }

    inBox(T, pos) { return Math.abs(pos.x - T.ownGoalX) < 6 && Math.abs(pos.z) < 6.5; }

    aiKeeper(p, dt) {
      const T = p.team, d = T.dir, gx = T.ownGoalX, b = this.ball;
      if (b.owner === p) {
        p.ai.hold += dt;
        p.facing = d > 0 ? Math.PI / 2 : -Math.PI / 2;
        if (p.ai.hold > 1.1 && !p.busy()) {
          let tgt = null;
          if (this.cfg.mode === 'training' && T.idx === 1) tgt = { q: this.teams[0].ctrl, lob: false };
          else tgt = this.pickReceiver(p, { x: d, z: 0, m: 0.3 });
          if (tgt && tgt.q) { this.pass(p, null, U.hyp(tgt.q.pos.x - p.pos.x, tgt.q.pos.z - p.pos.z) > 13, tgt.q); p.act = { kind: 'throw', t: 0.25, dur: 0.6 }; }
        }
        return;
      }
      p.ai.hold = 0;
      if (p.busy()) return;
      let tx = gx + d * 0.9, tz = U.clamp(b.pos.z * 0.42, -F.GW / 2 + 0.35, F.GW / 2 - 0.35);
      const carrier = b.owner && b.owner.team !== T ? b.owner : null;
      if (carrier) {
        const cx = carrier.pos.x - gx, cz = carrier.pos.z, dg = U.hyp(cx, cz);
        if (dg < 10) { const k = 0.9 + U.clamp((10 - dg) / 10, 0, 1) * 2.4; tx = gx + cx / dg * k; tz = cz / dg * k; }
      }
      const loose = !b.owner && !b.shot && this.inBox(T, b.pos) && b.vel.length() < 10 && b.pos.y < 2.2;
      if (loose) { tx = b.pos.x; tz = b.pos.z; }
      this.moveTo(p, tx, tz, 0.8, loose ? 1 : 3);
      p.want.multiplyScalar(loose ? 1 : 0.9);
      p.faceTo = b.pos;
      // Paraden
      const s = b.shot;
      if (s && s.team !== T && !b.owner && !s.gkTried) {
        const vx = b.vel.x;
        if (vx * -d > 3) {
          const tt = (p.pos.x - b.pos.x) / vx;
          if (tt > 0 && tt < 0.55) {
            const zz = b.pos.z + b.vel.z * tt, yy = b.pos.y + b.vel.y * tt - 0.5 * G * tt * tt;
            const skill = T.human ? this.diff.own : this.diff.keeper;
            const reach = 0.7 + 1.8 * skill;
            const dz = zz - p.pos.z;
            s.gkTried = true;
            if (Math.abs(dz) < reach + 0.4 && yy < 2.8) {
              const sp = b.vel.length();
              let chance = skill * 1.27 - Math.max(0, sp - 15) / 55 - Math.abs(dz) / reach * 0.2 - Math.max(0, yy - 1.7) * 0.15;
              if (s.chip) chance -= 0.25;
              if (s.fever) chance = 0.04;
              const will = Math.random() < chance;
              const sgnLocal = Math.sign(dz * -Math.sin(p.facing) || 1);
              const kind = Math.abs(dz) > 0.75 ? 'dive' : (yy < 0.6 ? 'dive' : 'chest');
              const reachZ = will ? dz : dz * U.rand(0.4, 0.7);
              p.act = { kind, t: 0, dur: kind === 'dive' ? 1.1 : 0.5, sgn: sgnLocal, lift: U.clamp((yy - 0.9) / 1.2, -0.3, 0.9), tt, will, z0: p.pos.z, dz: reachZ, resolved: false, gkSave: true };
            }
          }
        }
      }
    }

    // ---------------------------------------------------------------- Aktionen
    pickReceiver(p, dir) {
      const T = p.team, O = this.other(T);
      let best = null, bs = -1e9;
      for (const q of T.players) {
        if (q === p || q.stun > 0) continue;
        const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = U.hyp(dx, dz);
        if (d < 2) continue;
        let s = 0;
        if (dir && dir.m > 0.3) { const al = (dx * dir.x + dz * dir.z) / d / (U.hyp(dir.x, dir.z) || 1); s += al * 3; if (al < 0.4) s -= 5; }
        else s += (q.pos.x - p.pos.x) * T.dir * 0.08;
        s -= d * 0.05;
        let blocked = 0;
        for (const o of O.players) {
          const ox = o.pos.x - p.pos.x, oz = o.pos.z - p.pos.z;
          const t = U.clamp((ox * dx + oz * dz) / (d * d), 0, 1);
          const px = p.pos.x + dx * t - o.pos.x, pz = p.pos.z + dz * t - o.pos.z;
          if (U.hyp(px, pz) < 1.2 && t > 0.1) blocked++;
        }
        s -= blocked * 1.6;
        if (q.gk) s -= 3;
        if (s > bs) { bs = s; best = { q, score: s, lob: blocked > 0 && d > 6, fwdGain: (q.pos.x - p.pos.x) * T.dir }; }
      }
      return best;
    }

    release(p, vx, vy, vz) {
      const b = this.ball;
      b.owner = null; b.last = p; b.vel.set(vx, vy, vz); b.curve = 0; b.shot = null; b.passTo = null;
      if (b.pos.y < R) b.pos.y = R;
      p.kickCd = 0.35; p.jug = null; p.charge = -1;
    }

    pass(p, dir, lob, forced) {
      const T = p.team, b = this.ball;
      let q = forced || null;
      if (!q) { const r = this.pickReceiver(p, dir && dir.m > 0.3 ? dir : null); q = r ? r.q : null; }
      const fromAir = !!p.jug;
      let tx, tz, dist;
      if (q) {
        dist = U.hyp(q.pos.x - b.pos.x, q.pos.z - b.pos.z);
        const spd = U.clamp(9 + dist * 0.6, 10, 21);
        const tEst = lob ? 0.55 + dist * 0.045 : dist / (spd * 0.85);
        tx = q.pos.x + q.vel.x * tEst * 0.8; tz = q.pos.z + q.vel.z * tEst * 0.8;
      } else {
        const f = dir && dir.m > 0.3 ? { x: dir.x / dir.m, z: dir.z / dir.m } : p.fwd();
        tx = p.pos.x + f.x * 10; tz = p.pos.z + f.z * 10;
      }
      tx = U.clamp(tx, -F.HL + 0.6, F.HL - 0.6); tz = U.clamp(tz, -F.HW + 0.6, F.HW - 0.6);
      const dx = tx - b.pos.x, dz = tz - b.pos.z; dist = U.hyp(dx, dz) || 1;
      if (lob) {
        const t = 0.55 + dist * 0.045;
        this.release(p, dx / t, (0.6 - b.pos.y + 0.5 * G * t * t) / t, dz / t);
      } else {
        const spd = U.clamp(9 + dist * 0.6, 10, 21);
        // Reibung ausgleichen
        const v = Math.sqrt(spd * spd * 0.55 + 2 * 2.6 * dist * 0.75);
        this.release(p, dx / dist * v, fromAir ? 1.5 : 0.4, dz / dist * v);
      }
      b.passTo = q;
      p.act = { kind: fromAir ? 'volley' : 'pass', t: 0.3 * 0.4, dur: 0.4 };
      T.stats.passes++;
      SF.Audio.kick(lob ? 0.5 : 0.35);
      if (T.human && q && !q.gk) T.ctrl = q;
    }

    shoot(p, power, dir, o = {}) {
      const T = p.team, b = this.ball;
      const gx = T.oppGoalX;
      let aimZ = o.aimZ;
      if (aimZ === undefined) {
        if (dir && Math.abs(dir.z) > 0.25) aimZ = Math.sign(dir.z) * F.GW * 0.38;
        else aimZ = U.rand(-0.3, 0.3) * F.GW;
      }
      const acc = (T.human ? this.diff.aim : this.diff.acc) * (0.65 + 0.35 * p.def.shot);
      const near = this.nearestOpp(p, false);
      const pressure = near && near.d < 1.6 ? 0.4 : 0;
      const err = (1 - acc) * 1.5 + Math.max(0, power - 0.88) * 5 + pressure;
      aimZ += U.rand(-1, 1) * err;
      let aimY = U.clamp(0.3 + power * 1.0 + U.rand(-0.2, 0.5) * err + (o.extraY || 0), 0.15, 4);
      const fever = T.fever > 0;
      const speed = fever ? 34 : 13 + power * 16 + p.def.shot * 3;
      const curve = o.curve !== undefined ? o.curve : U.rand(-1, 1) * 3;
      let dx = gx - b.pos.x, dz = aimZ - b.pos.z;
      const dist = U.hyp(dx, dz) || 1;
      const t = dist / speed;
      // Kurve vorkompensieren
      const px = -dz / dist, pz = dx / dist, shift = 0.5 * curve * t * t;
      dx -= px * shift; dz -= pz * shift;
      const vy = (aimY - b.pos.y + 0.5 * G * t * t) / t;
      this.release(p, dx / t, vy, dz / t);
      b.curve = curve;
      b.shot = { team: T, fever, power, by: p, t: 0, gkTried: false, chip: !!o.chip, kind: o.kind || 'shot', dist };
      b.lastShot = { p, t: this.time, shot: b.shot };
      T.stats.shots++;
      if (Math.abs(aimZ) < F.GW / 2 && aimY < F.GH) T.stats.onTarget++;
      if (!o.keepAct) p.act = { kind: 'kick', t: 0.32 * 0.55, dur: 0.55 };
      p.kickCd = 0.45;
      SF.Audio.kick(power);
      if (power > 0.8 || fever) this.shake = Math.max(this.shake, fever ? 0.5 : 0.25);
      if (fever) { SF.Audio.swoosh(1.4); this.fx.sparks(b.pos, 30, '#ff7a1a', 6); this.slowmo(0.45, 0.35); }
    }

    inChipRange(p) {
      const T = p.team, gx = T.oppGoalX, dx = gx - p.pos.x, dz = -p.pos.z, d = U.hyp(dx, dz);
      const f = p.fwd();
      return d < 16 && (dx * f.x + dz * f.z) / d > 0.45;
    }

    chip(p, dir) {
      const T = p.team, b = this.ball, gx = T.oppGoalX;
      const aimZ = U.clamp((dir && Math.abs(dir.z) > 0.25 ? Math.sign(dir.z) * 1.1 : U.rand(-0.8, 0.8)), -F.GW / 2 + 0.4, F.GW / 2 - 0.4);
      const dx = gx + T.dir * 0.4 - b.pos.x, dz = aimZ - b.pos.z, dist = U.hyp(dx, dz);
      const t = 0.75 + dist * 0.045;
      const yT = 1.4;
      this.release(p, dx / t, (yT - b.pos.y + 0.5 * G * t * t) / t, dz / t);
      b.shot = { team: T, fever: T.fever > 0, power: 0.5, by: p, t: 0, gkTried: false, chip: true, kind: 'chip', dist };
      b.lastShot = { p, t: this.time, shot: b.shot };
      T.stats.shots++; T.stats.onTarget++;
      p.act = { kind: 'pass', t: 0.15, dur: 0.45 };
      SF.Audio.kick(0.4);
    }

    volley(p, dir) {
      const T = p.team, gx = T.oppGoalX, f = p.fwd();
      const dx = gx - p.pos.x, dz = -p.pos.z, d = U.hyp(dx, dz) || 1;
      const facingGoal = (dx * f.x + dz * f.z) / d;
      const bicycle = facingGoal < -0.3;
      const kind = bicycle ? 'bicycle' : 'volley';
      p.jug = null;
      p.act = { kind, t: 0, dur: SF.TRICKS[kind].dur, pend: true, dir };
      this.style(p, SF.TRICKS[kind].pts, SF.TRICKS[kind].name);
      if (bicycle) this.slowmo(0.4, 0.5);
    }

    endJuggle(p) {
      p.jug = null; this.ui.float('Ball runter', p.pos, 'small');
    }

    pannaTarget(p) {
      const O = this.other(p.team), f = p.fwd();
      let best = null, bd = 1e9;
      for (const q of O.players) {
        if (q.gk || q.stun > 0) continue;
        const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = U.hyp(dx, dz);
        if (d > 2.6 || d < 0.4) continue;
        if ((dx * f.x + dz * f.z) / d < 0.5) continue;
        if (d < bd) { bd = d; best = q; }
      }
      return best;
    }

    chooseTrick(p, dir, sprint) {
      const f = p.fwd();
      const m = dir.m, fd = dir.x * f.x + dir.z * f.z;
      const opp = this.pannaTarget(p);
      if (opp && !sprint && (m < 0.3 || fd > 0.5 * m)) return this.doTrick(p, 'panna', { opp });
      if (m < 0.3) return this.doTrick(p, 'stepover');
      if (fd > 0.6 * m) return this.doTrick(p, 'rainbow');
      if (fd < -0.6 * m) return this.doTrick(p, 'dragback');
      let sx = dir.x - f.x * fd, sz = dir.z - f.z * fd; const sl = U.hyp(sx, sz) || 1; sx /= sl; sz /= sl;
      return this.doTrick(p, sprint ? 'elastico' : 'roulette', { sideV: { x: sx, z: sz } });
    }

    doTrick(p, kind, o = {}) {
      if (p.busy() || this.ball.owner !== p) return;
      const TR = SF.TRICKS[kind]; const f = p.fwd();
      const a = p.act = { kind, t: 0, dur: TR.dur, trick: true, sx: p.pos.x, sz: p.pos.z, f0: p.facing, fx: f.x, fz: f.z, evade: TR.evade };
      const sideV = o.sideV || { x: f.z, z: -f.x };
      a.svx = sideV.x; a.svz = sideV.z;
      a.spin = Math.sign(f.x * sideV.z - f.z * sideV.x) || 1;
      a.sgn = -a.spin;
      if (kind === 'panna') {
        const q = o.opp; a.opp = q;
        a.ex = q.pos.x + f.x * 1.4; a.ez = q.pos.z + f.z * 1.4;
        const side = Math.random() < 0.5 ? 1 : -1;
        a.cx = q.pos.x + f.z * side * 1.3; a.cz = q.pos.z - f.x * side * 1.3;
        a.bx0 = this.ball.pos.x; a.bz0 = this.ball.pos.z;
        q.stun = 1.15; q.act = { kind: 'spin', t: 0, dur: 1.1 }; q.jug = null;
        const T = p.team; T.stats.pannas++;
        if (this.cfg.mode === 'panna') { T.score++; this.ui.float('+1 PUNKT', q.pos, 'big'); this.checkWin(T); }
        this.slowmo(0.5, 0.45); SF.Audio.ooh();
        this.excite += 0.6;
      }
      if (kind === 'flickup') { p.ai.jugT = 0; p.ai.jugLimit = U.rand(1.5, 3.2); }
      if (kind !== 'atw' && kind !== 'flickup') this.app.venue && (this.excite += 0.15);
      this.style(p, TR.pts, TR.name);
      SF.Audio.swoosh(kind === 'panna' ? 0.7 : 1);
    }

    tackle(p, slide) {
      if (p.busy() || p.tackleCd > 0 || p.stun > 0 || p.gk) return;
      const b = this.ball;
      if (b.owner && b.owner !== p) { const c = b.owner; const dx = c.pos.x - p.pos.x, dz = c.pos.z - p.pos.z; if (U.hyp(dx, dz) < 3.5) p.facing = Math.atan2(dx, dz); }
      p.act = { kind: slide ? 'slide' : 'tackle', t: 0, dur: slide ? 0.85 : 0.45, hit: false };
      p.tackleCd = slide ? 1.3 : 0.7;
      if (slide) { const f = p.fwd(); p.vel.set(f.x * 8.5, 0, f.z * 8.5); this.fx.dustPuff(p.pos.x, p.pos.z, 10); }
      SF.Audio.swoosh(0.6);
    }

    resolveTackle(p) {
      const a = p.act, b = this.ball, c = b.owner;
      const f = p.fwd();
      const reachD = a.kind === 'slide' ? 1.05 : 0.9;
      const fx = p.pos.x + f.x * (a.kind === 'slide' ? 0.9 : 0.7), fz = p.pos.z + f.z * (a.kind === 'slide' ? 0.9 : 0.7);
      const d = U.hyp(b.pos.x - fx, b.pos.z - fz);
      if (d > reachD || b.pos.y > 1.2) return;
      if (!c) { // freier Ball: wegspitzeln
        a.hit = true; b.last = p; b.vel.set(f.x * 6 + U.rand(-1, 1), 1, f.z * 6 + U.rand(-1, 1)); b.shot = null; SF.Audio.kick(0.3); return;
      }
      if (c.team === p.team || c.gk) return;
      a.hit = true;
      const ca = c.act;
      if (ca && ca.trick && ca.t / ca.dur >= ca.evade[0] && ca.t / ca.dur <= ca.evade[1]) {
        p.stun = a.kind === 'slide' ? 1.0 : 0.75; p.act = { kind: 'stumble', t: 0, dur: p.stun, sgn: 1 };
        this.style(c, 150, 'Ausgetanzt!');
        return;
      }
      let chance = 0.5 + p.def.def * 0.3 - c.def.skill * 0.22 + (c.jug ? 0.15 : 0) + (a.kind === 'slide' ? 0.08 : 0) + (c.charge >= 0 ? 0.12 : 0);
      if (!p.team.human) chance *= 0.75 + 0.35 * this.diff.tackle;
      if (Math.random() < chance) {
        b.owner = null; b.last = p; b.shot = null; b.passTo = null;
        b.vel.set(f.x * 4 + U.rand(-1.5, 1.5), 1.2, f.z * 4 + U.rand(-1.5, 1.5));
        c.stun = a.kind === 'slide' ? 1.0 : 0.6; c.act = { kind: a.kind === 'slide' ? 'fall' : 'stumble', t: 0, dur: c.stun, sgn: Math.random() < 0.5 ? 1 : -1 };
        c.jug = null; c.charge = -1; c.kickCd = 0.4;
        p.team.stats.tackles++;
        SF.Audio.tackle(); this.fx.dustPuff(c.pos.x, c.pos.z, 12); this.shake = Math.max(this.shake, 0.15);
        if (a.kind === 'slide') this.ui.float('Grätsche!', p.pos, 'small');
      } else {
        p.stun = Math.max(p.stun, a.kind === 'slide' ? 0.5 : 0.25);
      }
    }

    // ---------------------------------------------------------------- Style / Meter
    style(p, pts, name) {
      const T = p.team;
      T.combo++;
      const mult = Math.min(4, 1 + (T.combo - 1) * 0.25);
      const v = Math.round(pts * mult / 5) * 5;
      T.pot += v; T.stats.tricks++;
      this.ui.float(`${name} +${v}${mult > 1 ? ' ×' + mult.toFixed(2).replace(/\.?0+$/, '') : ''}`, p.pos, name === 'PANNA!' ? 'big' : (T.human ? '' : 'opp'));
      SF.Audio.trick(T.combo);
      this.excite += 0.12;
      if (this.cfg.mode === 'trick') this.ui.dirty = true;
    }

    bank(T, k, reason) {
      if (T.pot <= 0) return;
      const v = Math.round(T.pot * k);
      T.style += v; T.pot = 0; T.combo = 0;
      if (T.fever <= 0) T.meter = Math.min(MAXM(), T.meter + v);
      if (this.cfg.mode === 'trick') T.score = T.style;
      this.ui.toast(`${T.crew.short}: +${v} Style gesichert${reason ? ' (' + reason + ')' : ''}`, T.human ? 'me' : 'opp');
      if (T.meter >= MAXM() && T.fever <= 0) this.startFever(T);
    }

    startFever(T) {
      T.fever = 15; T.meter = MAXM();
      this.ui.banner('STREET FEVER!', T.crew.name, 1.6, 'fever');
      SF.Audio.fever(); this.slowmo(0.5, 0.6); this.excite += 0.8;
    }

    updateFeverFX() {
      const on = this.teams.some((T) => T.fever > 0);
      if (on !== this.feverFX) { this.feverFX = on; document.body.classList.toggle('fever', on); }
    }

    // ---------------------------------------------------------------- Spieler-Update
    updatePlayer(p, dt) {
      p.kickCd -= dt; p.tackleCd -= dt; if (p.stun > 0) p.stun -= dt;
      const T = p.team, b = this.ball;
      let maxV = (5.3 + p.def.pace * 1.5) * (T.human ? 1 : this.diff.speed);
      if (p.sprint) maxV *= 1.32;
      if (b.owner === p) maxV *= p.jug ? 0.42 : 0.9;
      if (T.fever > 0) maxV *= 1.1;
      if (p.gk) maxV *= 0.85;
      if (p.charge >= 0) maxV *= 0.5;
      if (this.phase === 'kickoff' || this.phase === 'end') { p.vel.multiplyScalar(this.phase === 'end' ? 0.9 : 0); p.want.set(0, 0, 0); }
      const a = p.act;
      let moved = false;
      if (a) {
        a.t += dt;
        const u = Math.min(1, a.t / a.dur);
        if (a.trick) { this.trickStep(p, a, u, dt); moved = true; }
        else if (a.kind === 'slide') { p.vel.multiplyScalar(Math.exp(-2.2 * dt)); if (!a.hit && u > 0.05 && u < 0.6) this.resolveTackle(p); }
        else if (a.kind === 'tackle') { p.vel.multiplyScalar(Math.exp(-6 * dt)); if (!a.hit && u > 0.15 && u < 0.65) this.resolveTackle(p); }
        else if (a.gkSave) { this.keeperDiveStep(p, a, dt); moved = true; }
        else if (a.kind === 'volley' || a.kind === 'bicycle') { this.volleyStep(p, a, u); p.vel.multiplyScalar(Math.exp(-6 * dt)); }
        else if (a.kind === 'celebrate') { const d = p.want; p.vel.set(d.x * maxV * 0.8, 0, d.z * maxV * 0.8); }
        else if (a.kind === 'pass' || a.kind === 'kick' || a.kind === 'throw' || a.kind === 'header' || a.kind === 'chest') {
          const d = p.want; p.vel.x = U.damp(p.vel.x, d.x * maxV * 0.5, 6, dt); p.vel.z = U.damp(p.vel.z, d.z * maxV * 0.5, 6, dt);
        } else p.vel.multiplyScalar(Math.exp(-5 * dt));
        if (a.t >= a.dur) this.endAct(p, a);
      } else if (p.stun <= 0) {
        const w = p.want, wl = Math.min(1, U.hyp(w.x, w.z));
        const tx = w.x * maxV, tz = w.z * maxV;
        const k = b.owner === p ? 7 : 9;
        p.vel.x = U.damp(p.vel.x, tx, k, dt); p.vel.z = U.damp(p.vel.z, tz, k, dt);
        let target = null;
        if (p.faceTo && (wl < 0.4 || p.gk)) target = Math.atan2(p.faceTo.x - p.pos.x, p.faceTo.z - p.pos.z);
        else if (wl > 0.1) target = Math.atan2(w.x, w.z);
        if (target !== null) {
          const rate = (b.owner === p ? 8 : 12) * dt;
          p.facing += U.clamp(U.angDiff(p.facing, target), -rate, rate);
        }
      } else p.vel.multiplyScalar(Math.exp(-5 * dt));
      if (!moved) { p.pos.x += p.vel.x * dt; p.pos.z += p.vel.z * dt; }
      p.pos.x = U.clamp(p.pos.x, -F.HL + 0.35, F.HL - 0.35);
      p.pos.z = U.clamp(p.pos.z, -F.HW + 0.35, F.HW - 0.35);
      const sp = U.hyp(p.vel.x, p.vel.z);
      p.speedN = U.clamp(sp / 7.2, 0, 1);
      p.phase += dt * (1.6 + sp * 1.75);
      if (p.sprint && sp > 6.5 && Math.random() < dt * 6) this.fx.dustPuff(p.pos.x, p.pos.z, 2);
      // Juggling
      if (p.jug && b.owner === p && !p.act) {
        const P = 0.55;
        const before = Math.floor(p.jug.t / P);
        p.jug.t += dt;
        if (Math.floor(p.jug.t / P) !== before) {
          p.jug.n++; p.jug.foot *= -1; SF.Audio.bounce(0.6);
          if (p.jug.n <= 12) this.style(p, 25, 'Jonglieren');
        }
      }
      if (b.owner !== p && p.jug) p.jug = null;
    }

    endAct(p, a) {
      p.act = null;
      if (a.trick) {
        if (a.kind === 'dragback') p.facing = a.f0 + Math.PI;
        if (a.kind === 'roulette') p.facing = a.f0;
        if (a.kind === 'flickup' && this.ball.owner === p) p.jug = { t: 0, n: 0, foot: 1 };
        if (a.kind === 'atw' && this.ball.owner === p) p.jug = { t: 0, n: 0, foot: 1 };
        if (a.kind === 'panna' && a.opp) { a.opp.act = null; }
      }
      if (a.kind === 'bicycle') { p.stun = 0.5; p.act = { kind: 'fall', t: 0.55 * 1.2, dur: 1.2 }; }
    }

    trickStep(p, a, u, dt) {
      const b = this.ball;
      const own = b.owner === p;
      const fx = a.fx, fz = a.fz, sx = a.svx, sz = a.svz;
      const px0 = p.pos.x, pz0 = p.pos.z;
      let px = a.sx, pz = a.sz, bx = null, by = R, bz = null;
      const e = U.smooth(u);
      switch (a.kind) {
        case 'stepover':
          px += fx * 1.1 * u; pz += fz * 1.1 * u;
          bx = px + fx * 0.55; bz = pz + fz * 0.55; break;
        case 'dragback': {
          p.facing = a.f0 + Math.PI * e;
          px -= fx * 0.5 * u; pz -= fz * 0.5 * u;
          const k = U.lerp(0.5, -1.05, e); bx = a.sx + fx * k; bz = a.sz + fz * k; break;
        }
        case 'roulette': {
          p.facing = a.f0 + a.spin * TWO_PI * e;
          px += sx * 1.7 * e + fx * 0.3 * u; pz += sz * 1.7 * e + fz * 0.3 * u;
          const f = p.fwd(); bx = px + f.x * 0.32; bz = pz + f.z * 0.32; break;
        }
        case 'elastico': {
          const k = U.smooth(U.clamp((u - 0.35) / 0.65, 0, 1));
          px += sx * 1.4 * k + fx * 0.5 * u; pz += sz * 1.4 * k + fz * 0.5 * u;
          const side = u < 0.35 ? -0.35 * U.bump(u / 0.35) : 0.35 * U.bump((u - 0.35) / 0.65);
          bx = px + fx * 0.5 + sx * side; bz = pz + fz * 0.5 + sz * side; break;
        }
        case 'rainbow': {
          px += fx * 2.8 * u; pz += fz * 2.8 * u;
          const k = U.lerp(-0.2, 3.35, e); bx = a.sx + fx * k; bz = a.sz + fz * k; by = R + 2.3 * U.bump(u); break;
        }
        case 'panna': {
          const P1x = a.ex - fx * 0.55, P1z = a.ez - fz * 0.55;
          const w = e, iw = 1 - w;
          px = iw * iw * a.sx + 2 * iw * w * a.cx + w * w * P1x; pz = iw * iw * a.sz + 2 * iw * w * a.cz + w * w * P1z;
          const k = U.smooth(U.clamp((u - 0.1) / 0.45, 0, 1));
          bx = U.lerp(a.bx0, a.ex, k); bz = U.lerp(a.bz0, a.ez, k);
          const ang = Math.atan2(px - px0, pz - pz0); if (U.hyp(px - px0, pz - pz0) > 0.001) p.facing += U.clamp(U.angDiff(p.facing, ang), -10 * dt, 10 * dt);
          break;
        }
        case 'flickup':
          px += fx * 0.3 * u; pz += fz * 0.3 * u;
          bx = px + fx * 0.42; bz = pz + fz * 0.42; by = R + 1.0 * e; break;
        case 'atw':
          px = p.pos.x + p.want.x * dt * 1.5; pz = p.pos.z + p.want.z * dt * 1.5;
          { const f = p.fwd(); bx = px + f.x * 0.4; bz = pz + f.z * 0.4; by = R + 0.3 + 1.9 * U.bump(u); }
          break;
        default: break;
      }
      px = U.clamp(px, -F.HL + 0.35, F.HL - 0.35); pz = U.clamp(pz, -F.HW + 0.35, F.HW - 0.35);
      p.vel.set((px - px0) / Math.max(dt, 1e-4), 0, (pz - pz0) / Math.max(dt, 1e-4));
      if (p.vel.length() > 14) p.vel.setLength(14);
      p.pos.x = px; p.pos.z = pz;
      if (own && bx !== null) {
        b.pos.set(U.clamp(bx, -F.HL + R, F.HL - R), by, U.clamp(bz, -F.HW + R, F.HW - R));
        b.vel.copy(p.vel);
      }
    }

    volleyStep(p, a, u) {
      const b = this.ball;
      if (a.pend && b.owner === p) {
        // Ball fällt auf Schusshöhe
        const f = p.fwd();
        const hit = a.kind === 'bicycle' ? 0.45 : 0.4;
        const target = a.kind === 'bicycle' ? 1.6 : 0.8;
        b.pos.set(p.pos.x + f.x * 0.45, U.lerp(b.pos.y, target, 0.2), p.pos.z + f.z * 0.45);
        if (u >= hit) {
          a.pend = false;
          const dir = a.dir || { x: 0, z: 0, m: 0 };
          this.shoot(p, 0.85, dir, { keepAct: true, kind: a.kind, extraY: a.kind === 'bicycle' ? -0.2 : 0 });
          this.fx.sparks(b.pos, 18, '#ffffff', 5);
        }
      }
    }

    keeperDiveStep(p, a, dt) {
      const b = this.ball;
      const tt = Math.max(0.12, a.tt);
      const k = U.smooth(Math.min(1, a.t / tt));
      p.pos.z = U.clamp(a.z0 + a.dz * k, -F.GW / 2 - 0.6, F.GW / 2 + 0.6);
      p.vel.set(0, 0, a.dz / tt);
      if (!a.resolved && a.t >= tt * 0.95) {
        a.resolved = true;
        const d = U.hyp(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
        if (!b.shot || b.owner || d > 2.6) return;
        if (b.shot.fever) {
          // Fever-Schuss reißt den Keeper um
          this.ui.float('Unhaltbar!', p.pos, 'big'); b.vel.multiplyScalar(0.85); p.stun = 1.2; this.fx.sparks(b.pos, 30, '#ff7a1a', 7);
          return;
        }
        if (a.will) {
          const sp = b.vel.length();
          if (sp < 21 && Math.random() < 0.55) { this.gainBall(p); this.ui.float('Gefangen!', p.pos, 'small'); }
          else {
            b.vel.set(-b.vel.x * 0.3, U.rand(2.5, 5.5), U.rand(-5, 5) + Math.sign(b.pos.z || 1) * 2);
            b.last = p; b.shot = null; SF.Audio.wall(8); this.ui.float('Parade!', p.pos, 'small'); this.excite += 0.4; SF.Audio.ooh();
          }
          this.fx.sparks(b.pos, 10, '#ffffff', 3);
        }
      }
    }

    separate() {
      const P = this.players;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const a = P[i], c = P[j];
        if ((a.act && a.act.kind === 'panna') || (c.act && c.act.kind === 'panna')) continue;
        const dx = c.pos.x - a.pos.x, dz = c.pos.z - a.pos.z, d = U.hyp(dx, dz);
        if (d < 0.7 && d > 0.0001) { const push = (0.7 - d) / 2; a.pos.x -= dx / d * push; a.pos.z -= dz / d * push; c.pos.x += dx / d * push; c.pos.z += dz / d * push; }
      }
    }

    computePose(p) {
      const P = p.pose; const a = p.act;
      P.phase = p.phase; P.speed = p.speedN; P.sgn = 1; P.lift = 0; P.u = 0; P.kind = 'run';
      if (a) { P.kind = a.kind; P.u = Math.min(1, a.t / a.dur); P.sgn = a.sgn || 1; P.lift = a.lift || 0; }
      else if (p.jug && this.ball.owner === p) { P.kind = 'juggle'; P.u = ((p.jug.t % 0.55) / 0.55 + 0.5) % 1; P.sgn = p.jug.foot; }
      else if (p.gk && this.ball.owner === p) P.kind = 'hold';
      else if (p.gk && p.speedN < 0.6) P.kind = 'gkready';
      else if (p.charge >= 0) { P.kind = 'kick'; P.u = 0.33 * p.charge; }
      else if (p.celebrate) { P.kind = p.celebrate.kind; P.u = p.celebrate.u; P.sgn = p.celebrate.v; }
    }

    // ---------------------------------------------------------------- Ball
    ballCarrierPos() { return this.ball.owner ? this.ball.owner.pos : this.ball.pos; }

    updateBall(dt) {
      const b = this.ball;
      const prev = b.pos.clone();
      if (b.owner) this.ownedBall(b.owner, dt);
      else this.freeBall(dt);
      // Rollen
      const mx = b.pos.x - prev.x, mz = b.pos.z - prev.z, ml = U.hyp(mx, mz);
      if (ml > 1e-5) { const axis = new V3(mz / ml, 0, -mx / ml); b.mesh.rotateOnWorldAxis(axis, ml / R); }
      if (b.shot && !b.owner) {
        b.shot.t += dt;
        if (b.shot.fever) { this.fx.trail(b.pos, '#ff7a1a', 0.7); this.fx.trail(b.pos, '#ffd166', 0.4); }
        else if (b.vel.length() > 22) this.fx.trail(b.pos, '#ffffff', 0.25);
        if (b.vel.length() < 5 && b.shot.t > 0.3) b.shot = null;
      }
      if (b.passTo && (b.owner || b.vel.length() < 2)) b.passTo = null;
    }

    ownedBall(p, dt) {
      const b = this.ball;
      if (p.act && p.act.trick) return; // trickStep setzt die Position
      if (p.act && (p.act.kind === 'volley' || p.act.kind === 'bicycle')) return;
      const f = p.fwd();
      if (p.gk) { b.pos.set(p.pos.x + f.x * 0.35, 1.05, p.pos.z + f.z * 0.35); b.vel.copy(p.vel); return; }
      if (p.jug) {
        const P = 0.55, u = (p.jug.t % P) / P;
        b.pos.set(p.pos.x + f.x * 0.42, R + 0.18 + 0.95 * U.bump(u), p.pos.z + f.z * 0.42);
        b.vel.copy(p.vel); return;
      }
      const lead = 0.48 + 0.22 * Math.max(0, Math.sin(p.phase * 0.5)) * p.speedN;
      const tx = p.pos.x + f.x * lead, tz = p.pos.z + f.z * lead;
      b.pos.x = U.damp(b.pos.x, tx, 22, dt); b.pos.z = U.damp(b.pos.z, tz, 22, dt);
      b.pos.y = U.damp(b.pos.y, R, 18, dt);
      b.vel.copy(p.vel);
    }

    freeBall(dt) {
      const b = this.ball, v = b.vel, p = b.pos;
      const steps = Math.max(1, Math.ceil(v.length() * dt / 0.12));
      const h = dt / steps;
      for (let s = 0; s < steps; s++) {
        v.y -= G * h;
        if (b.curve) {
          const hl = U.hyp(v.x, v.z) || 1;
          v.x += (-v.z / hl) * b.curve * h; v.z += (v.x / hl) * b.curve * h;
          b.curve *= Math.exp(-0.6 * h);
        }
        if (p.y > R + 0.02) { v.x *= Math.exp(-0.05 * h); v.z *= Math.exp(-0.05 * h); }
        p.addScaledVector(v, h);
        // Boden
        if (p.y < R) {
          p.y = R;
          if (v.y < -1.6) { if (b.bounceCd <= 0) { SF.Audio.bounce(-v.y * 0.1); b.bounceCd = 0.08; } v.y = -v.y * 0.55; v.x *= 0.92; v.z *= 0.92; }
          else v.y = 0;
        }
        if (p.y <= R + 0.01) {
          const hs = U.hyp(v.x, v.z);
          if (hs > 0) { const ns = Math.max(0, hs - 2.6 * h) * Math.exp(-0.35 * h); v.x *= ns / hs; v.z *= ns / hs; }
          b.curve *= Math.exp(-4 * h);
        }
        this.collide(b);
      }
      b.bounceCd -= dt;
    }

    collide(b) {
      const p = b.pos, v = b.vel;
      const ax = Math.abs(p.x), sx = Math.sign(p.x) || 1;
      const inMouth = Math.abs(p.z) < F.GW / 2 - R * 0.6 && p.y < F.GH - R * 0.4;
      // Stirnseiten
      if (ax > F.HL - R && ax < F.HL + 0.35 && !inMouth && (Math.abs(p.z) > F.GW / 2 || p.y > F.GH)) {
        p.x = sx * (F.HL - R); if (v.x * sx > 0) { this.wallHit(Math.abs(v.x)); v.x = -v.x * 0.7; v.z *= 0.9; }
      }
      // Torraum (hinter der Linie)
      if (ax > F.HL) {
        if (this.phase === 'play' && ax > F.HL + R && Math.abs(p.z) < F.GW / 2 && p.y < F.GH) this.onGoal(p.x > 0 ? this.teams[0] : this.teams[1]);
        if (Math.abs(p.z) > F.GW / 2 - R) { p.z = Math.sign(p.z) * (F.GW / 2 - R); v.z *= -0.25; }
        if (ax > F.HL + F.GD - R) { p.x = sx * (F.HL + F.GD - R); v.x *= -0.15; v.z *= 0.5; }
        if (p.y > F.GH - R) { p.y = F.GH - R; v.y = -Math.abs(v.y) * 0.3; }
      }
      // Längsseiten
      if (Math.abs(p.z) > F.HW - R) { const s = Math.sign(p.z); p.z = s * (F.HW - R); if (v.z * s > 0) { this.wallHit(Math.abs(v.z)); v.z = -v.z * 0.7; v.x *= 0.9; } }
      if (p.y > F.CEIL) { p.y = F.CEIL; v.y = -Math.abs(v.y) * 0.5; }
      // Pfosten
      for (const gx of [-F.HL, F.HL]) for (const gz of [-F.GW / 2, F.GW / 2]) {
        if (p.y > F.GH + 0.07) continue;
        const dx = p.x - gx, dz = p.z - gz, d = U.hyp(dx, dz), rr = R + 0.065;
        if (d < rr && d > 1e-4) {
          const nx = dx / d, nz = dz / d; p.x = gx + nx * rr; p.z = gz + nz * rr;
          const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= 1.7 * vn * nx; v.z -= 1.7 * vn * nz; this.postHit(); }
        }
      }
      // Latte
      if (Math.abs(p.z) < F.GW / 2) for (const gx of [-F.HL, F.HL]) {
        const dx = p.x - gx, dy = p.y - F.GH, d = U.hyp(dx, dy), rr = R + 0.065;
        if (d < rr && d > 1e-4) {
          const nx = dx / d, ny = dy / d; p.x = gx + nx * rr; p.y = F.GH + ny * rr;
          const vn = v.x * nx + v.y * ny; if (vn < 0) { v.x -= 1.7 * vn * nx; v.y -= 1.7 * vn * ny; this.postHit(); }
        }
      }
    }
    wallHit(s) { if (s > 2.5 && this.ball.bounceCd <= 0) { SF.Audio.wall(s); this.ball.bounceCd = 0.1; if (s > 12) this.shake = Math.max(this.shake, 0.12); } }
    postHit() {
      if (this.ball.bounceCd > 0) return; this.ball.bounceCd = 0.15;
      SF.Audio.post(); if (this.phase === 'play' && this.ball.shot) { this.ui.float('Aluminium!', this.ball.pos, 'small'); SF.Audio.ooh(); this.excite += 0.5; }
      if (this.ball.shot) this.ball.shot.gkTried = true;
    }

    checkPossession() {
      const b = this.ball; if (b.owner) return;
      let best = null, bd = 1e9;
      for (const p of this.players) {
        if (p.stun > 0 || p.kickCd > 0) continue;
        if (p.act && p.act.gkSave) continue;
        if (p.act && !p.act.trick && !['tackle', 'slide', 'pass', 'header', 'chest'].includes(p.act.kind)) continue;
        const f = p.fwd(); const fx = p.pos.x + f.x * 0.3, fz = p.pos.z + f.z * 0.3;
        const d = U.hyp(b.pos.x - fx, b.pos.z - fz);
        const gkBox = p.gk && this.inBox(p.team, b.pos);
        const reach = gkBox ? 1.1 : 0.72;
        const hmax = gkBox ? 2.5 : 1.35;
        if (d < reach && b.pos.y < hmax && d < bd) { bd = d; best = p; }
      }
      if (!best) return;
      const isShot = b.shot && b.shot.team !== best.team;
      if (best.gk && isShot && !b.shot.gkTried) return;
      const spd = b.vel.length();
      const ctrl = b.passTo === best ? 34 : (best.gk ? 24 : 15 + best.def.skill * 6);
      if (isShot && b.shot.fever) {
        // Fever-Schuss: walzt durch
        if (!best.gk || b.shot.gkTried) {
          best.stun = 0.9; best.act = { kind: 'fall', t: 0, dur: 1.0 }; best.jug = null; best.charge = -1;
          b.vel.multiplyScalar(0.85); this.fx.sparks(b.pos, 20, '#ff7a1a', 6); this.ui.float('Umgehauen!', best.pos, 'small');
          return;
        }
      }
      if (spd > ctrl) {
        // Abpraller
        const nx = b.pos.x - best.pos.x, nz = b.pos.z - best.pos.z, nl = U.hyp(nx, nz) || 1;
        b.vel.set(nx / nl * spd * 0.35 + U.rand(-1, 1), Math.abs(b.vel.y) * 0.3 + U.rand(0.5, 2.5), nz / nl * spd * 0.35 + U.rand(-1, 1));
        best.kickCd = 0.25; b.last = best; if (b.shot) { b.shot = null; this.ui.float('Geblockt!', best.pos, 'small'); }
        SF.Audio.bounce(1); return;
      }
      this.gainBall(best);
    }

    gainBall(p) {
      const b = this.ball, prev = b.last, T = p.team;
      const wasHigh = b.pos.y > 0.9;
      b.owner = p; b.shot = null; b.passTo = null; b.curve = 0;
      p.act && p.act.kind === 'pass' && (p.act = null);
      if (prev && prev.team !== T) {
        const O = prev.team;
        if (O.pot > 0) { this.ui.toast(`${O.crew.short}: Combo-Pot verloren (−${O.pot})`, O.human ? 'lost' : 'opp'); O.pot = 0; SF.Audio.lost(); }
        O.combo = 0;
        if (!T.human && this.teams[0].human) this.switchPlayer(this.teams[0], true);
      } else if (prev && prev !== p && prev.team === T) {
        this.bank(T, 1, 'Pass');
      }
      b.last = p;
      if (wasHigh && !p.gk && !p.act) p.act = { kind: b.pos.y > 1.5 ? 'header' : 'chest', t: 0, dur: 0.3 };
      if (T.human && !p.gk) T.ctrl = p;
      p.ai.hold = 0; p.ai.think = 0.15;
    }

    // ---------------------------------------------------------------- Tore & Spielende
    onGoal(T) {
      if (this.phase !== 'play') return;
      const b = this.ball;
      this.phase = 'goal'; this.phaseT = 0; this.goalTime = this.time;
      let shooter = b.last; let own = shooter && shooter.team !== T;
      const ls = b.lastShot && b.lastShot.p.team === T && this.time - b.lastShot.t < 2.5 ? b.lastShot : null;
      if (own && ls) { shooter = ls.p; own = false; } // abgefälschter Schuss zählt für den Schützen
      const shot = b.shot && b.shot.team === T ? b.shot : (ls ? ls.shot : null);
      const fever = !!(shot && shot.fever);
      const kind = shot ? shot.kind : 'shot';
      const dist = shot ? shot.dist : 0;
      if (!own && shooter) {
        if (kind === 'chip') this.style(shooter, 200, 'Heber-Tor');
        if (kind === 'bicycle') this.style(shooter, 500, 'Fallrückzieher-Tor');
        else if (kind === 'volley') this.style(shooter, 250, 'Volley-Tor');
        if (dist > 17) this.style(shooter, 200, 'Distanzschuss');
      }
      const pts = fever ? 2 : 1;
      if (this.cfg.mode !== 'trick') T.score += pts;
      T.stats.goals++;
      if (shooter && !own) shooter.goals++;
      this.bank(T, this.cfg.mode === 'trick' ? 2 : 1, 'Tor');
      const O = this.other(T); if (O.pot > 0) { O.pot = 0; O.combo = 0; }
      if (fever) { T.fever = 0; T.meter = 0; }
      this.scorer = !own ? shooter : null;
      const sub = own ? `Eigentor von ${shooter.name}` : (shooter ? `${shooter.def.name} „${shooter.name}“ #${shooter.def.num}` : '');
      this.ui.banner(own ? 'EIGENTOR!' : (fever ? 'FEVER-TOR!' : 'TOR!'), sub + (fever && this.cfg.mode !== 'trick' ? ' · zählt doppelt' : ''), 2.6, fever ? 'fever' : 'goal');
      SF.Audio.cheer(1); SF.Audio.whistle(false);
      this.excite = 1.4; this.shake = 0.4;
      const gx = T.oppGoalX;
      this.fx.confettiBurst(gx - T.dir * 1.5, 1.5, 0, [T.color, T.crew.c3, '#ffffff', T.crew.c1]);
      this.fx.sparks(b.pos, 40, '#ffe14d', 7);
      this.slowmo(0.3, 0.9);
      // Jubel
      const v = U.randi(0, 3);
      for (const p of this.players) {
        p.charge = -1; p.jug = null;
        if (p.act && !p.act.gkSave) p.act = null;
        p.celebrate = null;
        if (p.team === T && !p.gk) p.celebrate = { kind: 'celebrate', u: 0, v: p === this.scorer ? v : U.randi(0, 3), t: 0 };
        else if (p.team !== T) p.celebrate = { kind: 'sad', u: 0.5, v: 1, t: 0 };
      }
      this.checkWin(T);
    }

    updateCelebration(dt) {
      const sc = this.scorer;
      for (const p of this.players) {
        p.want.set(0, 0, 0); p.sprint = false; p.faceTo = null;
        if (!p.celebrate) continue;
        const c = p.celebrate; c.t += dt; c.u = (c.t % 2.5) / 2.5;
        if (c.kind === 'sad') { c.u = 0.5; continue; }
        if (p === sc) {
          if (c.t < 1.1) { // zur Eckfahne / Publikum laufen
            const tx = U.clamp(p.pos.x, -F.HL + 3, F.HL - 3), tz = -F.HW + 1.5;
            this.moveTo(p, tx, tz, 1, 0); p.sprint = true; c.kind = 'run';
          } else { c.kind = 'celebrate'; p.faceTo = this.camPos; }
        } else if (sc) {
          const d = this.moveTo(p, sc.pos.x + Math.cos(p.idx * 2) * 1.3, sc.pos.z + Math.sin(p.idx * 2) * 1.3, 1, 2);
          c.kind = d > 1 ? 'run' : 'celebrate'; if (d <= 1) p.faceTo = sc.pos;
        }
      }
    }

    afterGoal() {
      for (const p of this.players) p.celebrate = null;
      this.ui.replay(false);
      if (this.pendingEnd) { this.end(); return; }
      const conceded = this.teams.find((T) => T !== this.lastScorerTeam) || this.teams[1];
      this.kickoff(this.cfg.mode === 'training' ? 0 : conceded.idx);
    }

    checkWin(T) {
      this.lastScorerTeam = T;
      if (this.cfg.mode === 'training') return;
      if (this.golden && this.cfg.mode !== 'trick') { this.pendingEnd = true; return; }
      if (this.mode.target && T.score >= this.mode.target) this.pendingEnd = true;
      if (this.pendingEnd && this.phase === 'play') { this.phase = 'goal'; this.phaseT = 2.2; this.scorer = null; }
    }

    onClockEnd() {
      const [a, c] = this.teams;
      if (this.cfg.mode === 'trick') { this.bank(a, 1); this.bank(c, 1); this.end(); return; }
      if (a.score === c.score) {
        this.golden = true; this.ui.banner('GOLDEN GOAL', 'Das nächste Tor entscheidet!', 2.2, 'fever'); SF.Audio.whistle(true);
      } else this.end();
    }

    end() {
      this.phase = 'end';
      SF.Audio.whistle(true);
      setTimeout(() => SF.Audio.whistle(true), 450);
      const [a, c] = this.teams;
      const sa = this.cfg.mode === 'trick' ? a.style : a.score, sc = this.cfg.mode === 'trick' ? c.style : c.score;
      const res = {
        mode: this.cfg.mode,
        winner: sa === sc ? null : (sa > sc ? a : c),
        teams: this.teams.map((T) => ({ name: T.crew.name, short: T.crew.short, color: T.color, score: T.score, style: T.style, stats: T.stats, human: T.human })),
        top: this.players.filter((p) => p.goals > 0).sort((x, y) => y.goals - x.goals).map((p) => `${p.def.name} „${p.name}“ (${p.team.crew.short}) – ${p.goals} Tor${p.goals > 1 ? 'e' : ''}`),
      };
      setTimeout(() => this.app.onMatchEnd(res), 1300);
    }

    // ---------------------------------------------------------------- Wiederholung
    record(dt) {
      if (this.phase === 'replay') return;
      this.recAcc += dt;
      if (this.recAcc < 1 / 30) return;
      this.recAcc = 0;
      const N = this.players.length, fr = new Float32Array(5 + N * 10), b = this.ball;
      fr[0] = b.pos.x; fr[1] = b.pos.y; fr[2] = b.pos.z; fr[3] = b.shot && b.shot.fever ? 1 : 0; fr[4] = this.time;
      this.players.forEach((p, i) => {
        this.computePose(p);
        const o = 5 + i * 10, P = p.pose;
        fr[o] = p.pos.x; fr[o + 1] = p.pos.y; fr[o + 2] = p.pos.z; fr[o + 3] = p.facing;
        fr[o + 4] = SF.Models.kindIndex[P.kind] || 0; fr[o + 5] = P.u; fr[o + 6] = P.phase; fr[o + 7] = P.speed; fr[o + 8] = P.sgn; fr[o + 9] = P.lift;
      });
      this.rec.push(fr); if (this.rec.length > this.REC_MAX) this.rec.shift();
    }

    startReplay() {
      const t0 = this.goalTime - 3.4, t1 = this.goalTime + 0.8;
      const frames = this.rec.filter((f) => f[4] >= t0 && f[4] <= t1);
      if (frames.length < 20) { this.afterGoal(); return; }
      this.replayFrames = frames; this.replayT = 0; this.phase = 'replay';
      this.replayAngle = U.rand(-0.6, 0.6);
      this.ui.replay(true);
      this.ring.visible = this.arrow.visible = this.recvRing.visible = false;
    }

    updateReplay(dt, I) {
      const fr = this.replayFrames;
      this.replayT += dt * 30 * 0.65;
      const i = Math.floor(this.replayT);
      if (I.skipP || I.pauseP || i >= fr.length - 1) { this.afterGoal(); this.render(0.016); return; }
      const a = fr[i], c = fr[i + 1], k = this.replayT - i;
      const L = (o) => U.lerp(a[o], c[o], k);
      const prevB = this.ball.mesh.position.clone();
      this.ball.mesh.position.set(L(0), L(1), L(2));
      const mx = this.ball.mesh.position.x - prevB.x, mz = this.ball.mesh.position.z - prevB.z, ml = U.hyp(mx, mz);
      if (ml > 1e-5 && ml < 2) this.ball.mesh.rotateOnWorldAxis(new V3(mz / ml, 0, -mx / ml), ml / R);
      if (a[3] > 0.5) this.fx.trail(this.ball.mesh.position, '#ff7a1a', 0.6);
      this.players.forEach((p, j) => {
        const o = 5 + j * 10;
        p.model.root.position.set(L(o), L(o + 1), L(o + 2));
        p.model.root.rotation.y = a[o + 3] + U.angDiff(a[o + 3], c[o + 3]) * k;
        const P = { kind: SF.Models.KINDS[a[o + 4]], u: a[o + 4] === c[o + 4] ? L(o + 5) : a[o + 5], phase: L(o + 6), speed: L(o + 7), sgn: a[o + 8], lift: a[o + 9] };
        SF.Models.applyPose(p.model, P);
      });
      // Kino-Kamera
      const bp = this.ball.mesh.position;
      this.replayAngle += dt * 0.25;
      const r = 8.5;
      const cx = bp.x - Math.sign(bp.x || 1) * Math.cos(this.replayAngle) * r * 0.6, cz = bp.z + Math.cos(this.replayAngle) * r, cy = 2.6 + bp.y * 0.4;
      this.camPos.set(U.damp(this.camPos.x, cx, 3, dt), U.damp(this.camPos.y, cy, 3, dt), U.damp(this.camPos.z, cz, 3, dt));
      this.camLook.set(U.damp(this.camLook.x, bp.x, 6, dt), U.damp(this.camLook.y, bp.y * 0.6 + 0.6, 6, dt), U.damp(this.camLook.z, bp.z, 6, dt));
      this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
      this.fx.update(dt);
      this.app.venue.update(dt, this.time + this.replayT / 30, this.excite);
    }

    // ---------------------------------------------------------------- Kamera
    updateCamera(dt) {
      const b = this.ball.pos, cam = this.camera;
      const aspect = cam.aspect;
      const portrait = aspect < 1.1 ? U.clamp((1.1 - aspect) * 1.6 + 1, 1, 2.1) : 1;
      let tp, tl;
      const close = this.app.settings.camera === 'nah';
      if (this.phase === 'goal' && this.scorer && this.phaseT > 0.9) {
        const s = this.scorer.pos;
        tp = new V3(s.x * 0.9, 3.4, s.z + 8 * portrait); tl = new V3(s.x, 1.1, s.z);
      } else {
        const fx = U.clamp(b.x, -F.HL + (close ? 4 : 7), F.HL - (close ? 4 : 7));
        const feverZoom = this.teams.some((T) => T.fever > 0) ? 0.92 : 1;
        if (aspect < 0.9) {
          // Hochformat: steiler von oben und enger am Ball, damit das Feld den schmalen Bildschirm füllt
          const px = U.clamp(b.x, -F.HL + 3, F.HL - 3), zz = close ? 0.8 : 1;
          tp = new V3(px, 19 * zz * feverZoom, b.z * 0.4 + 14.5 * zz * feverZoom); tl = new V3(px, 0, b.z * 0.55 + 1.2);
        } else if (close) { tp = new V3(fx, 8.5 * portrait * feverZoom, b.z * 0.55 + 13.5 * portrait * feverZoom); tl = new V3(fx, 0.6, b.z * 0.6 - 1); }
        else { tp = new V3(fx * 0.92, 11 * portrait * feverZoom, b.z * 0.35 + 17 * portrait * feverZoom); tl = new V3(fx * 0.94, 0.4, b.z * 0.5 - 1.2); }
      }
      const k = this.phase === 'goal' ? 2.5 : 3.5;
      this.camPos.x = U.damp(this.camPos.x, tp.x, k, dt); this.camPos.y = U.damp(this.camPos.y, tp.y, k, dt); this.camPos.z = U.damp(this.camPos.z, tp.z, k, dt);
      this.camLook.x = U.damp(this.camLook.x, tl.x, k * 1.3, dt); this.camLook.y = U.damp(this.camLook.y, tl.y, k * 1.3, dt); this.camLook.z = U.damp(this.camLook.z, tl.z, k * 1.3, dt);
      cam.position.copy(this.camPos);
      if (this.shake > 0) { cam.position.x += U.rand(-1, 1) * this.shake * 0.4; cam.position.y += U.rand(-1, 1) * this.shake * 0.3; this.shake = Math.max(0, this.shake - dt * 1.5); }
      cam.lookAt(this.camLook);
    }
  }

  SF.Match = Match;
})(window.SF);
