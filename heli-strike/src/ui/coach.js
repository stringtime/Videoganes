// Flight school: one short, device-aware hint at a time. Each step waits
// until the player has actually done it (lifted off, flown forward …), so a
// beginner is led from engine start to the first target and back to landing.
const K = (k) => `<kbd>${k}</kbd>`;

const PAD = {
  xbox: { RT: 'RT', LT: 'LT', RB: 'RB', LB: 'LB', A: 'A', L: 'Steuerkreuz ←', U: 'Steuerkreuz ↑/↓', Y: 'Y' },
  playstation: { RT: 'R2', LT: 'L2', RB: 'R1', LB: 'L1', A: '✕', L: 'Steuerkreuz ←', U: 'Steuerkreuz ↑/↓', Y: '△' },
};

const STEPS = [
  {
    id: 'engines',
    done: (g) => g.sim.phys.engines.every((e) => e.running && e.lever === 'FLY'),
    text: (d) => ({
      kbm: `Triebwerke anlassen: ${K('I')} drücken. Die Startautomatik braucht etwa eine halbe Minute – warte, bis NR 100 % zeigt.`,
      pad: `Triebwerke anlassen: Taste ${K('I')} auf der Tastatur. Warte, bis NR 100 % zeigt.`,
      touch: `Tippe ${K('START')} oben rechts. Warte, bis NR 100 % zeigt.`,
    }[d]),
  },
  {
    id: 'radio',
    done: (g) => g.mission.clearance || !g.sim.phys.out.weightOnWheels,
    text: (d, p) => ({
      kbm: `Abflug beim Tower anfordern: ${K('R')} öffnet den Funk, dann ${K('1')} »Abflug anfordern«.`,
      pad: `Abflug anfordern: ${K(p.L)} öffnet den Funk, mit ${K(p.U)} auswählen, ${K(p.A)} senden.`,
      touch: `Abflug anfordern: Tippe ${K('FUNK')} und dann auf »Abflug anfordern«.`,
    }[d]),
  },
  {
    id: 'liftoff',
    one: `Abheben: ${K('▲')} rechts halten, bis du etwa 15 m hoch bist. Loslassen – die Höhe hält sich dann von selbst.`,
    done: (g) => !g.sim.phys.out.weightOnWheels && g.sim.phys.out.agl > 8,
    text: (d) => ({
      kbm: `Abheben: ${K('Leertaste')} halten, bis du etwa 10 m hoch bist. ${K('X')} lässt dich sinken.`,
      pad: 'Abheben: linken Stick nach oben drücken, bis du etwa 10 m hoch bist.',
      touch: 'Abheben: linken Stick nach oben schieben, bis du etwa 10 m hoch bist.',
    }[d]),
  },
  {
    id: 'hover', minTime: 4,
    done: (g, s) => s.t > 4 && !g.sim.phys.out.weightOnWheels,
    text: (d, p, g) => g.sim.assist.level <= 2
      ? 'Jetzt alles loslassen: Die Flughilfe hält Höhe und Position – so schwebst du.'
      : 'Schweben: Du fliegst mit wenig Flughilfe. Kleine Korrekturen, nicht dagegen ankämpfen. Taste L schaltet mehr Hilfe zu.',
  },
  {
    id: 'forward',
    one: 'Vorwärts fliegen: linken Stick nach vorn schieben. Zurückziehen bremst. Über Hügel steigt der Apache von allein.',
    done: (g) => g.sim.phys.out.ias > 12,
    text: (d) => ({
      kbm: `Vorwärts fliegen: ${K('W')} oder ${K('↑')} halten – je länger, desto schneller. ${K('S')} bremst.`,
      pad: 'Vorwärts fliegen: rechten Stick nach vorn. Zurückziehen bremst.',
      touch: 'Vorwärts fliegen: rechten Stick nach vorn schieben. Zurückziehen bremst.',
    }[d]),
  },
  {
    id: 'turn',
    one: 'Kurve fliegen: linken Stick zur Seite schieben.',
    done: (g, s) => s.turn > 45,
    text: (d, p, g, layout) => ({
      kbm: `Kurve fliegen: ${K('A')}/${K('D')} legt den Hubschrauber in die Kurve, ${K('Q')}/${K('E')} dreht die Nase.`,
      pad: 'Kurve fliegen: rechten Stick zur Seite neigt, linken Stick zur Seite dreht die Nase.',
      touch: layout === 'pro' ? 'Kurve fliegen: rechter Stick seitlich neigt, linker Stick seitlich dreht die Nase.' : 'Kurve fliegen: rechten Stick zur Seite schieben. Der linke Stick seitlich lässt dich seitwärts gleiten.',
    }[d]),
  },
  {
    id: 'nav',
    done: (g, s) => s.t > 25 || g.mission.objectives.find((o) => o.id === 'wp1')?.done,
    text: (d) => 'Navigation: Fliege zur Raute ◇ im Helmvisier – das ist dein Wegpunkt. Oben links steht dein aktueller Auftrag. ' + ({
      kbm: `Mit der Maus schaust du dich um, ${K('V')} wechselt zur Außenkamera.`,
      pad: 'Freier Blick: rechten Stick drücken und halten. Y wechselt zur Außenkamera.',
      touch: `Umsehen: auf freier Fläche über den Bildschirm wischen. ${K('ANSICHT')} wechselt zur Außenkamera.`,
    }[d]),
  },
  {
    id: 'hoist',
    when: (g) => g.mission.activeObjective?.id === 'pick',
    done: (g) => (g.mission.localPax?.() || 0) > 0 || g.mission.activeObjective?.id !== 'pick',
    text: () => 'Bergung: Fliege zur Raute ◇ und zum farbigen Rauch. Darüber tief (unter 25 m) und langsam schweben – die Winde holt die Personen nacheinander an Bord.',
  },
  {
    id: 'weapons',
    one: `Kampf: ${K('FEUER')} halten – das nächste Ziel wird automatisch erfasst und getroffen. ${K('ZIEL')} springt zum nächsten Ziel, ein roter Pfeil zeigt, wo es liegt. ${K('WAFFE')} wechselt, ${K('FLARE')} bei Raketenwarnung.`,
    when: (g) => ['pass', 'convoy', 'compound'].includes(g.mission.activeObjective?.id) || !!g.mission.activeObjective?.combat,
    done: (g, s) => s.t > 30 || g.stats.kills > 0,
    text: (d, p, g) => ({
      kbm: `Kampf: Die Kanone zielt dorthin, wohin du schaust. ${K('Linksklick')} feuert, ${K('F')} wechselt Kanone / Raketen / Hellfire, ${K('Rechtsklick')} erfasst ein Ziel für die Hellfire. Raketenwarnung: ${K('C')} Täuschkörper.`,
      pad: `Kampf: ${K(p.RT)} feuert, ${K(p.RB)} wechselt die Waffe, ${K(p.LT)} erfasst ein Ziel, ${K(p.LB)} wirft Täuschkörper.`,
      touch: `Kampf: ${K('FEUER')} halten. Die Kanone zielt dorthin, wohin du schaust (wischen). ${K('WAFFE')} wechselt, ${K('ZIEL')} erfasst ein Ziel für die Hellfire, ${K('FLARE')} bei Raketenwarnung.`,
    }[d]) + (g.input.helpers.autoArm ? ' Die Waffen werden beim ersten Feuern automatisch scharf geschaltet.' : ` Vorher Master Arm (${K('M')}) einschalten.`),
  },
  {
    id: 'land',
    one: `Landen: Über dem H anhalten (Stick zurück), dann ${K('▼')} halten. Die Landungshilfe fängt dich kurz vor dem Boden ab.`,
    when: (g) => g.mission.activeObjective?.id === 'rtb' || (!!g.mission.activeObjective?.rtb && (g.mission.localPax?.() || 0) > 0),
    done: (g) => !!g.mission.result,
    text: (d) => ({
      kbm: `Landen: Über dem H anhalten (${K('S')} bremst), dann mit ${K('X')} langsam sinken. Die Landungshilfe fängt dich kurz vor dem Boden ab.`,
      pad: 'Landen: Über dem H anhalten (rechten Stick zurück), dann linken Stick sanft nach unten.',
      touch: 'Landen: Über dem H anhalten (rechten Stick zurück), dann linken Stick sanft nach unten.',
    }[d]),
  },
];

export class Coach {
  constructor(game) {
    this.g = game;
    const el = this.el = document.createElement('div');
    el.id = 'coach'; el.className = 'ui-layer'; el.hidden = true;
    el.innerHTML = '<div class="chead"><span class="cstep"></span><span class="cbtns"><button data-c="skip">Weiter ›</button><button data-c="off" title="Flugschule ausschalten">✕</button></span></div><div class="ctext"></div>';
    document.body.appendChild(el);
    el.querySelector('[data-c="skip"]').addEventListener('click', () => this.next());
    el.querySelector('[data-c="off"]').addEventListener('click', () => { this.g.input.helpers.coach = false; this.g.input.persist(); this.el.hidden = true; this.g.hudMessage('FLUGSCHULE AUS (Einstellungen → Steuerung)', 2.5); });
    this.start();
  }

  start() { this.i = 0; this.s = { t: 0, turn: 0, hdg: null }; this.key = ''; }

  next() { this.i++; this.s = { t: 0, turn: 0, hdg: null }; this.key = ''; }

  update(dt, show) {
    const g = this.g;
    if (!show || !g.input.helpers.coach || !g.mission || this.i >= STEPS.length) { this.el.hidden = true; return; }
    let step = STEPS[this.i];
    // steps that are already satisfied (e.g. engines running at a hot start) are skipped silently
    while (step && !step.when && step.done(g, this.s) && !(step.minTime && this.s.t < step.minTime)) { this.next(); step = STEPS[this.i]; }
    if (!step) { this.el.hidden = true; return; }
    if (step.when && !step.when(g)) { this.el.hidden = true; return; }
    this.s.t += dt;
    const hdg = g.sim.phys.out.heading;
    if (this.s.hdg !== null) { let d = hdg - this.s.hdg; d = ((d + 540) % 360) - 180; this.s.turn += Math.abs(d); }
    this.s.hdg = hdg;
    if (step.done(g, this.s)) { g.audio.beep(1320, 0.07, 0.035); this.next(); this.el.hidden = true; return; }
    const dev = g.input.lastDevice === 'pad' ? 'pad' : g.input.lastDevice === 'touch' || g.input.touch?.enabled ? 'touch' : 'kbm';
    const p = PAD[g.input.padType] || PAD.xbox;
    const key = `${this.i}|${dev}|${g.sim.assist.level}|${g.input.helpers.touchLayout}`;
    if (key !== this.key) {
      this.key = key;
      this.el.querySelector('.cstep').textContent = `Flugschule ${this.i + 1}/${STEPS.length}`;
      const one = dev === 'touch' && g.input.touch?.layout === 'one' && step.one;
      this.el.querySelector('.ctext').innerHTML = one ? step.one + (step.id === 'weapons' && g.input.helpers.autoArm ? ' Die Waffen werden beim ersten Feuern automatisch scharf geschaltet.' : '') : step.text(dev, p, g, g.input.helpers.touchLayout);
    }
    this.el.hidden = false;
  }
}
