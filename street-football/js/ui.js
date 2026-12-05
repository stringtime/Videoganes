'use strict';
/* Menüs, HUD, Banner, schwebende Trick-Texte, Ergebnisbildschirm. */
(function (SF) {
  const UI = SF.UI = {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  let app = null;
  const cache = {};
  function setText(el, key, v) { if (cache[key] !== v) { cache[key] = v; el.textContent = v; } }

  const setup = { mode: 'klassik', home: 'kings', away: 'kobras', venue: 'hof' };

  UI.init = function (a) {
    app = a;
    // Navigation
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => { SF.Audio.init(); SF.Audio.ui(); UI.show(b.dataset.go); }));
    $('#btnPlay').addEventListener('click', () => { SF.Audio.init(); setup.mode = setup.mode === 'training' ? 'klassik' : setup.mode; UI.renderSetup(); UI.show('scr-setup'); });
    $('#btnTraining').addEventListener('click', () => { SF.Audio.init(); setup.mode = 'training'; UI.renderSetup(); UI.show('scr-setup'); });
    $('#btnKickoff').addEventListener('click', () => {
      SF.Audio.init(); SF.Audio.ui();
      const S = app.settings;
      app.startMatch(Object.assign({}, setup, { difficulty: S.difficulty, duration: S.duration, tempo: S.tempo, oppKeeper: S.oppKeeper, aim: S.aim, aiTackle: S.aiTackle }));
    });
    $('#btnResume').addEventListener('click', () => app.resume());
    $('#btnRestart').addEventListener('click', () => app.restart());
    $('#btnQuit').addEventListener('click', () => app.quit());
    $('#btnPauseHelp').addEventListener('click', () => { UI.helpBack = 'scr-pause'; UI.show('scr-help'); });
    $('#btnHelpBack').addEventListener('click', () => { UI.show(UI.helpBack || 'scr-title'); UI.helpBack = null; });
    $('#btnRematch').addEventListener('click', () => app.restart());
    $('#btnResultsMenu').addEventListener('click', () => app.quit());
    $('#pauseBtn').addEventListener('click', () => app.pause());
    // Optionen
    $$('[data-opt]').forEach((el) => {
      const k = el.dataset.opt;
      el.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]'); if (!b) return;
        let v = b.dataset.v; if (v === 'true') v = true; else if (v === 'false') v = false; else if (/^\d+$/.test(v)) v = +v;
        app.setSetting(k, v); UI.renderOptions(); SF.Audio.ui();
      });
    });
    UI.initTeams();
    UI.renderOptions();
    UI.renderSetup();
    UI.renderTricks();
    SF.Input.setupTouch($('#touch'));
    SF.Input.onTouchSeen = () => UI.applyTouch();
    UI.applyTouch();
    $('#rotOk').addEventListener('click', () => document.body.classList.add('rot-ok'));
    // Vollbild (vor allem fürs Handy)
    const root = document.documentElement;
    const canFs = !!(root.requestFullscreen || root.webkitRequestFullscreen);
    $$('.fsBtn').forEach((b) => {
      b.hidden = !canFs;
      b.addEventListener('click', () => { SF.Audio.init(); SF.Audio.ui(); UI.toggleFullscreen(); });
    });
    const fsLabel = () => { const on = !!(document.fullscreenElement || document.webkitFullscreenElement); $$('.fsBtn').forEach((b) => { b.textContent = on ? 'Vollbild beenden' : 'Vollbild'; }); };
    document.addEventListener('fullscreenchange', fsLabel); document.addEventListener('webkitfullscreenchange', fsLabel);
  };

  UI.applyTouch = function () {
    const mode = app.settings.touch || 'auto';
    const on = mode === 'an' || (mode === 'auto' && (SF.Input.isTouch() || 'ontouchstart' in window));
    document.body.classList.toggle('touchy', on);
    SF.Input.haptics = app.settings.haptics !== false;
  };

  UI.toggleFullscreen = function () {
    const d = document, el = d.documentElement;
    try {
      if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
      const lock = () => { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* ignore */ } };
      if (p && p.then) p.then(lock, () => {}); else lock();
    } catch (e) { /* ignore */ }
  };

  UI.show = function (id) {
    $$('.screen').forEach((s) => { s.hidden = s.id !== id; });
    UI.current = id;
    const inMatch = id === null;
    document.body.classList.toggle('in-match', inMatch);
    const first = id && $(`#${id} button`); if (first && !document.body.classList.contains('touchy')) first.focus({ preventScroll: true });
  };

  UI.renderOptions = function () {
    $$('[data-opt]').forEach((el) => {
      const v = app.settings[el.dataset.opt];
      $$('button[data-v]', el).forEach((b) => b.classList.toggle('on', String(v) === b.dataset.v));
    });
    const d = SF.DIFF[app.settings.difficulty]; const dd = $('#diffDesc'); if (dd && d) dd.textContent = d.desc;
  };

  function crewCard(c, side) {
    const stat = (l, v) => `<div class="stat"><span>${l}</span><i><b style="width:${Math.round(v * 100)}%"></b></i></div>`;
    return `<div class="crew" style="--c1:${c.c1};--c2:${c.c2};--c3:${c.c3}">
      <div class="crew-top"><button class="arrow" data-crew="${side}" data-d="-1" aria-label="Vorherige Crew">‹</button>
      <button class="crew-pick" data-pick="${side}" aria-label="Team auswählen"><div class="crew-badge"><span>${esc(c.short)}</span></div></button>
      <button class="arrow" data-crew="${side}" data-d="1" aria-label="Nächste Crew">›</button></div>
      <div class="crew-group">${SF.CREW_GROUPS[c.group] || ''}</div>
      <div class="crew-name"><h3>${esc(c.name)}</h3></div>
      <div class="crew-acts"><button class="mini" data-pick="${side}">Alle Teams</button><button class="mini" data-rename="${c.id}">✎ Umbenennen</button></div>
      <p class="motto">${c.motto}</p>
      ${stat('Tempo', c.pace)}${stat('Technik', c.skill)}${stat('Schuss', c.shot)}${stat('Abwehr', c.def)}
      <ul class="roster">${c.players.map((p, i) => `<li><b>#${p.num}</b> ${p.name} <em>„${p.nick}“</em>${i === 0 ? ' <small>TW</small>' : ''}</li>`).join('')}</ul>
    </div>`;
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // Eigene Teamnamen (nur lokal gespeichert)
  const NAMES_KEY = 'streetfootball.teamnames';
  function loadNames() {
    let m = {}; try { m = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}') || {}; } catch (e) { /* ignore */ }
    SF.CREWS.forEach((c) => { const o = m[c.id]; c.name = (o && o.name) || c.orig.name; c.short = (o && o.short) || c.orig.short; });
    return m;
  }
  function saveName(id, name, short) {
    const m = loadNames();
    if (name === null) delete m[id]; else m[id] = { name, short };
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(m)); } catch (e) { /* ignore */ }
    loadNames();
  }
  let editId = null;
  function openEdit(id) {
    const c = SF.CREWS.find((x) => x.id === id); if (!c) return;
    editId = id; $('#editName').value = c.name; $('#editShort').value = c.short;
    $('#teamEdit').hidden = false;
  }
  function openPicker(side) {
    const other = setup[side === 'home' ? 'away' : 'home'];
    $('#pickTitle').textContent = side === 'home' ? 'Dein Team wählen' : 'Gegner wählen';
    const groups = Object.keys(SF.CREW_GROUPS);
    $('#pickList').innerHTML = groups.map((g) => `<div class="pickGroup">${SF.CREW_GROUPS[g]}</div><div class="pickGrid">${
      SF.CREWS.filter((c) => c.group === g).map((c) => `<button class="pickTeam ${setup[side] === c.id ? 'on' : ''}" data-team="${c.id}" ${c.id === other && setup.mode !== 'training' ? 'disabled' : ''} style="--c1:${c.c1};--c2:${c.c2};--c3:${c.c3}"><i></i><span>${esc(c.name)}<small>${esc(c.short)}</small></span></button>`).join('')
    }</div>`).join('');
    $$('[data-team]', $('#pickList')).forEach((b) => b.addEventListener('click', () => {
      setup[side] = b.dataset.team; SF.Audio.ui(); $('#teamPicker').hidden = true; UI.renderSetup();
    }));
    $('#teamPicker').hidden = false;
  }
  UI.initTeams = function () {
    loadNames();
    $$('.overlay [data-close]').forEach((b) => b.addEventListener('click', () => { b.closest('.overlay').hidden = true; SF.Audio.ui(); }));
    $$('.overlay').forEach((o) => o.addEventListener('click', (e) => { if (e.target === o) o.hidden = true; }));
    $('#editSave').addEventListener('click', () => {
      const n = $('#editName').value.trim(), s = $('#editShort').value.trim().toUpperCase();
      if (editId) { if (n) saveName(editId, n, s || n.slice(0, 3).toUpperCase()); else saveName(editId, null); }
      $('#teamEdit').hidden = true; SF.Audio.ui(); UI.renderSetup();
    });
    $('#editReset').addEventListener('click', () => { if (editId) saveName(editId, null); $('#teamEdit').hidden = true; SF.Audio.ui(); UI.renderSetup(); });
  };

  UI.renderSetup = function () {
    const modes = $('#modeList');
    modes.innerHTML = Object.entries(SF.MODES).map(([k, m]) => `<button class="mode ${setup.mode === k ? 'on' : ''}" data-mode="${k}"><b>${m.name}</b><span>${m.desc}</span></button>`).join('');
    $$('[data-mode]', modes).forEach((b) => b.addEventListener('click', () => { setup.mode = b.dataset.mode; SF.Audio.ui(); UI.renderSetup(); }));
    const ci = (id) => SF.CREWS.findIndex((c) => c.id === id);
    $('#crewHome').innerHTML = crewCard(SF.CREWS[ci(setup.home)], 'home');
    $('#crewAway').innerHTML = crewCard(SF.CREWS[ci(setup.away)], 'away');
    $$('[data-crew]').forEach((b) => b.addEventListener('click', () => {
      const side = b.dataset.crew, d = +b.dataset.d, n = SF.CREWS.length;
      let i = ci(setup[side]);
      do { i = (i + d + n) % n; } while (SF.CREWS[i].id === setup[side === 'home' ? 'away' : 'home']);
      setup[side] = SF.CREWS[i].id; SF.Audio.ui(); UI.renderSetup();
    }));
    $$('[data-pick]').forEach((b) => b.addEventListener('click', () => { SF.Audio.ui(); openPicker(b.dataset.pick); }));
    $$('[data-rename]').forEach((b) => b.addEventListener('click', () => { SF.Audio.ui(); openEdit(b.dataset.rename); }));
    const vl = $('#venueList');
    vl.innerHTML = Object.entries(SF.VENUES).map(([k, v]) => `<button class="venue v-${k} ${setup.venue === k ? 'on' : ''}" data-venue="${k}"><b>${v.name}</b><span>${v.desc}</span></button>`).join('');
    $$('[data-venue]', vl).forEach((b) => b.addEventListener('click', () => { setup.venue = b.dataset.venue; SF.Audio.ui(); UI.renderSetup(); app.previewVenue(setup.venue); }));
    $('#setupAway').hidden = setup.mode === 'training';
    $('.vs').hidden = setup.mode === 'training';
  };

  UI.renderTricks = function () {
    const rows = [
      ['Übersteiger', 'Q (stehend)', 'RS kurz antippen', 100],
      ['Regenbogen', 'Q + vorwärts', 'RS nach vorn', 300],
      ['Zurückzieher', 'Q + rückwärts', 'RS nach hinten', 120],
      ['Roulette', 'Q + seitlich', 'RS zur Seite', 200],
      ['Elastico', 'Shift + Q + seitlich', 'Sprint + RS zur Seite', 220],
      ['PANNA (Tunnel)', 'Q, Gegner direkt vor dir', 'RS, Gegner vor dir', 500],
      ['Ball hochlupfen', 'E', 'Y / RS-Klick', 50],
      ['Jonglieren', 'automatisch nach E', '–', '25 / Kontakt'],
      ['Um die Welt', 'Q beim Jonglieren', 'RS beim Jonglieren', 350],
      ['Volley / Fallrückzieher', 'K beim Jonglieren', 'B beim Jonglieren', '150 / 400'],
    ];
    const html = rows.map((r) => `<tr><td>${r[0]}</td><td><kbd>${r[1]}</kbd></td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    $$('.trickTable tbody').forEach((t) => { t.innerHTML = html; });
  };

  // ---------------- HUD ----------------
  UI.matchStart = function (m) {
    const [a, b] = m.teams;
    $('#sb0').style.setProperty('--c', a.color); $('#sb1').style.setProperty('--c', b.color);
    setText($('#sbn0'), 'n0', a.crew.short); setText($('#sbn1'), 'n1', b.crew.short);
    $('#meter0').style.setProperty('--c', a.color); $('#meter1').style.setProperty('--c', b.color);
    $('#meter1').hidden = m.cfg.mode === 'training';
    $('#sb1').style.visibility = m.cfg.mode === 'training' ? 'hidden' : '';
    $('#trainPanel').hidden = m.cfg.mode !== 'training';
    $('#scoreboard').classList.toggle('trickmode', m.cfg.mode === 'trick');
    $('#modeTag').textContent = m.mode.name;
    for (const k in cache) delete cache[k];
  };

  const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const fmtNum = (n) => n >= 10000 ? (n / 1000).toFixed(1).replace('.', ',') + 'k' : String(n);

  UI.hud = function (m) {
    const [a, b] = m.teams;
    const trick = m.cfg.mode === 'trick';
    setText($('#sc0'), 'sc0', trick ? fmtNum(a.style) : String(a.score));
    setText($('#sc1'), 'sc1', trick ? fmtNum(b.style) : String(b.score));
    setText($('#clock'), 'clock', m.cfg.mode === 'training' ? 'FREI' : (m.golden ? 'GOLDEN GOAL' : fmtTime(m.clock)));
    $('#clock').classList.toggle('hurry', m.mode.clock && m.clock < 20 && !m.golden);
    m.teams.forEach((T, i) => {
      const el = $('#meter' + i);
      const max = SF.METER_MAX;
      const fill = Math.min(1, T.meter / max), pot = Math.min(1 - fill, T.pot / max);
      const f = el.querySelector('.m-fill'), p = el.querySelector('.m-pot');
      const fs = (fill * 100).toFixed(1) + '%', ps = (pot * 100).toFixed(1) + '%';
      if (cache['mf' + i] !== fs) { cache['mf' + i] = fs; f.style.width = fs; }
      if (cache['mp' + i] !== ps) { cache['mp' + i] = ps; p.style.left = fs; p.style.width = ps; }
      el.classList.toggle('fever', T.fever > 0);
      setText(el.querySelector('.m-combo'), 'mc' + i, T.fever > 0 ? `FEVER ${Math.ceil(T.fever)}s` : (T.pot > 0 ? `Pot ${T.pot}${T.combo > 1 ? '  ·  Combo ×' + T.combo : ''}` : ''));
    });
    const c = m.teams[0].ctrl;
    setText($('#ctrlName'), 'cn', c ? `#${c.def.num} ${c.def.name} „${c.name}“` : '');
    const ch = $('#charge');
    const chv = c && c.charge >= 0 ? c.charge : -1;
    ch.classList.toggle('on', chv >= 0);
    if (chv >= 0) ch.firstElementChild.style.width = (chv * 100).toFixed(0) + '%';
    // Kontext-Hinweis
    const own = c && m.ball.owner === c;
    let hint;
    const pad = SF.Input.state.device === 'pad';
    if (own && c.jug) hint = pad ? 'RS Um die Welt · B Volley · A Pass · Y Ball runter' : 'Q Um die Welt · K Volley/Fallrückzieher · J Pass · E Ball runter';
    else if (own) hint = pad ? 'A Pass · B Schuss (halten) · X Lupfer · RS Tricks · Y Ball hoch' : 'J Pass · K Schuss (halten) · L Lupfer/Heber · Q Trick (+Richtung) · E Ball hoch';
    else if (m.ball.owner && m.ball.owner.team === m.teams[0]) hint = pad ? 'A Ball fordern' : 'J Ball fordern';
    else hint = pad ? 'A Spieler wechseln · B Tackling (+RB Grätsche)' : 'J Spieler wechseln · K Tackling (+Shift = Grätsche)';
    setText($('#hint'), 'hint', hint);
    if (document.body.classList.contains('touchy')) touchLabels(m, c, own);
  };

  // Touch-Knöpfe beschriften sich je nach Spielsituation um
  const tbs = {};
  function tb(name, label, sub, off) {
    const b = tbs[name] || (tbs[name] = $(`#touch [data-tb=${name}]`)); if (!b) return;
    const html = sub ? `${label}<small>${sub}</small>` : label;
    if (cache['tb' + name] !== html) { cache['tb' + name] = html; b.firstElementChild.innerHTML = html; }
    if (cache['tbo' + name] !== off) { cache['tbo' + name] = off; b.classList.toggle('off', off); }
  }
  function touchLabels(m, c, own) {
    const mate = !own && m.ball.owner && m.ball.owner.team === m.teams[0];
    if (own && c.jug) {
      tb('pass', 'Pass'); tb('shoot', 'Volley', 'halten'); tb('trick', 'Welt'); tb('flick', 'Runter'); tb('lob', 'Lupfer', '', true); tb('sprint', 'Sprint');
    } else if (own) {
      tb('pass', 'Pass'); tb('shoot', 'Schuss', 'halten'); tb('trick', 'Trick', 'wischen'); tb('flick', 'Hoch');
      tb('lob', m.inChipRange && m.inChipRange(c) ? 'Heber' : 'Lupfer', '', false); tb('sprint', 'Sprint');
    } else if (mate) {
      tb('pass', 'Fordern'); tb('shoot', 'Schuss', '', true); tb('trick', 'Trick', '', true); tb('flick', 'Hoch', '', true); tb('lob', 'Lupfer', '', true); tb('sprint', 'Sprint');
    } else {
      tb('pass', 'Wechsel'); tb('shoot', 'Tackling', '+Sprint: Grätsche'); tb('trick', 'Trick', '', true); tb('flick', 'Hoch', '', true); tb('lob', 'Lupfer', '', true); tb('sprint', 'Sprint');
    }
  }

  // ---------------- Banner / Floats / Toasts ----------------
  let bannerT = null;
  UI.banner = function (title, sub, dur = 1.2, cls = '') {
    const b = $('#banner');
    b.className = ''; void b.offsetWidth;
    b.className = 'show ' + cls;
    b.querySelector('.b-title').textContent = title;
    b.querySelector('.b-sub').textContent = sub || '';
    clearTimeout(bannerT);
    bannerT = setTimeout(() => { b.className = ''; }, dur * 1000);
  };

  const v3 = new THREE.Vector3();
  UI.float = function (text, pos, cls = '') {
    if (!app || !app.camera) return;
    v3.set(pos.x, (pos.y || 0) + 2.3, pos.z).project(app.camera);
    if (v3.z > 1) return;
    const x = (v3.x * 0.5 + 0.5) * innerWidth, y = (-v3.y * 0.5 + 0.5) * innerHeight;
    const el = document.createElement('div');
    el.className = 'float ' + cls; el.textContent = text;
    el.style.left = U_clamp(x, 70, innerWidth - 70) + 'px'; el.style.top = U_clamp(y, 60, innerHeight - 40) + 'px';
    $('#floats').appendChild(el);
    setTimeout(() => el.remove(), 1400);
  };
  const U_clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  UI.toast = function (text, cls = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + cls; el.textContent = text;
    const box = $('#toasts'); box.prepend(el);
    while (box.children.length > 3) box.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 2200);
    setTimeout(() => el.remove(), 2700);
  };

  UI.replay = function (on) { $('#replayTag').hidden = !on; document.body.classList.toggle('replay', on); };

  UI.results = function (res) {
    const [a, b] = res.teams;
    const trick = res.mode === 'trick';
    const winTxt = res.winner ? (res.winner.human ? 'SIEG!' : 'NIEDERLAGE') : 'UNENTSCHIEDEN';
    $('#resTitle').textContent = winTxt;
    $('#resTitle').className = res.winner ? (res.winner.human ? 'win' : 'lose') : '';
    $('#resScore').innerHTML = `<span style="--c:${a.color}">${esc(a.name)}</span><b>${trick ? a.style : a.score} : ${trick ? b.style : b.score}</b><span style="--c:${b.color}">${esc(b.name)}</span>`;
    const row = (l, x, y) => `<tr><td>${x}</td><th>${l}</th><td>${y}</td></tr>`;
    const tot = a.stats.poss + b.stats.poss || 1;
    $('#resStats').innerHTML = [
      row('Tore', a.stats.goals, b.stats.goals),
      row('Style-Punkte', a.style, b.style),
      row('Schüsse (aufs Tor)', `${a.stats.shots} (${a.stats.onTarget})`, `${b.stats.shots} (${b.stats.onTarget})`),
      row('Tricks', a.stats.tricks, b.stats.tricks),
      row('Pannas', a.stats.pannas, b.stats.pannas),
      row('Tacklings', a.stats.tackles, b.stats.tackles),
      row('Pässe', a.stats.passes, b.stats.passes),
      row('Ballbesitz', Math.round(a.stats.poss / tot * 100) + '%', Math.round(b.stats.poss / tot * 100) + '%'),
    ].join('');
    $('#resTop').innerHTML = res.top.length ? 'Torschützen: ' + res.top.join(' · ') : '';
    UI.show('scr-results');
  };
})(window.SF);
