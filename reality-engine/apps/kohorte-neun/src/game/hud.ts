/**
 * DOM HUD with write-through caches: an element is only touched when the
 * displayed value actually changes, so the HUD costs next to nothing per frame.
 */

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`HUD element #${id} missing`);
  return el as T;
};

export interface MarkerSpec {
  x: number;
  y: number;
  color: string;
  label: string;
}

export interface SquadHudEntry {
  name: string;
  id: string;
  stripe: string;
}

export class Hud {
  readonly root = byId('hud');
  private readonly text = new Map<HTMLElement, string>();
  private readonly styles = new Map<string, string>();
  private readonly el = {
    mission: byId('mis'),
    objective: byId('otx'),
    progress: byId('opw'),
    progressBar: byId('opb'),
    compass: byId('cmp'),
    compassArrow: byId('carr'),
    compassDistance: byId('cdist'),
    order: byId('ord'),
    shield: byId('bsh'),
    health: byId('bhp'),
    ammo: byId('amm'),
    grenades: byId('gre'),
    squad: byId('sqd'),
    markers: byId('mks'),
    hitMarker: byId('hm'),
    message: byId('msg'),
    hint: byId('hint'),
    damage: byId('dmg'),
  };
  private squadRows: Array<{ name: HTMLElement; shield: HTMLElement; health: HTMLElement }> = [];
  private readonly markerEls: HTMLElement[] = [];
  private messageTime = 0;

  constructor() {
    for (let i = 0; i < 6; i++) {
      const el = document.createElement('div');
      el.className = 'mk';
      this.el.markers.append(el);
      this.markerEls.push(el);
    }
  }

  private setText(el: HTMLElement, value: string): void {
    if (this.text.get(el) === value) return;
    this.text.set(el, value);
    el.textContent = value;
  }

  private setStyle(el: HTMLElement, key: string, prop: 'width' | 'display' | 'opacity' | 'color' | 'transform' | 'left' | 'top', value: string): void {
    const k = `${key}:${prop}`;
    if (this.styles.get(k) === value) return;
    this.styles.set(k, value);
    el.style[prop] = value;
  }

  private bar(el: HTMLElement, key: string, fraction: number): void {
    const v = Math.round(Math.max(0, Math.min(1, fraction)) * 200) / 2;
    this.setStyle(el, key, 'width', `${v}%`);
  }

  setMission(label: string): void {
    this.setText(this.el.mission, label);
  }

  buildSquad(entries: readonly SquadHudEntry[]): void {
    this.el.squad.replaceChildren();
    this.squadRows = entries.map((entry) => {
      const box = document.createElement('div');
      box.className = 'sq';
      box.style.borderColor = entry.stripe;
      const head = document.createElement('div');
      const name = document.createElement('span');
      const id = document.createElement('span');
      id.className = 'lab';
      id.textContent = ` ${entry.id}`;
      head.append(name, id);
      const bars = document.createElement('div');
      bars.className = 'bars';
      bars.style.marginTop = '.35em';
      const shield = document.createElement('i');
      const health = document.createElement('i');
      bars.append(shield, health);
      box.append(head, bars);
      this.el.squad.append(box);
      return { name, shield, health };
    });
    this.styles.clear();
    this.text.clear();
  }

  objective(text: string, progress: number | null): void {
    this.setText(this.el.objective, text);
    this.setStyle(this.el.progress, 'opw', 'display', progress === null ? 'none' : '');
    if (progress !== null) this.bar(this.el.progressBar, 'opb', progress);
  }

  order(text: string, hold: boolean): void {
    this.setText(this.el.order, text);
    this.setStyle(this.el.order, 'ord', 'color', hold ? '#5ab8ff' : '#ece6d6');
  }

  player(shield: number, health: number, ammo: string, grenades: number): void {
    this.bar(this.el.shield, 'bsh', shield);
    this.bar(this.el.health, 'bhp', health);
    this.setText(this.el.ammo, ammo);
    this.setText(this.el.grenades, '●'.repeat(Math.max(0, grenades)));
  }

  squadMember(index: number, label: string, down: boolean, shield: number, healthOrRevive: number): void {
    const row = this.squadRows[index];
    if (!row) return;
    this.setText(row.name, label);
    this.setStyle(row.name, `sn${index}`, 'color', down ? '#ff5a2a' : '#ece6d6');
    this.bar(row.shield, `ss${index}`, shield);
    this.bar(row.health, `sh${index}`, healthOrRevive);
  }

  /** Relative angle (radians, 0 = straight ahead) and distance, or null to hide. */
  compass(relative: number | null, distance: number): void {
    this.setStyle(this.el.compass, 'cmp', 'display', relative === null ? 'none' : '');
    if (relative === null) return;
    this.setStyle(this.el.compassArrow, 'carr', 'transform', `rotate(${relative.toFixed(2)}rad)`);
    this.setText(this.el.compassDistance, `${Math.round(distance)} m`);
  }

  markers(list: readonly MarkerSpec[]): void {
    this.markerEls.forEach((el, i) => {
      const m = list[i];
      const key = `mk${i}`;
      if (!m) {
        this.setStyle(el, key, 'display', 'none');
        return;
      }
      this.setStyle(el, key, 'display', 'block');
      this.setStyle(el, key, 'left', `${m.x.toFixed(0)}px`);
      this.setStyle(el, key, 'top', `${m.y.toFixed(0)}px`);
      this.setStyle(el, key, 'color', m.color);
      if (el.dataset['label'] !== m.label) {
        el.dataset['label'] = m.label;
        el.replaceChildren(m.label, document.createElement('b'));
      }
    });
  }

  message(text: string): void {
    this.el.message.textContent = text;
    this.messageTime = 3.4;
  }

  /** Per-frame fades. */
  tick(dt: number, damage: number, hitMarker: boolean, showHint: boolean): void {
    this.messageTime -= dt;
    this.setStyle(this.el.message, 'msg', 'opacity', String(+Math.max(0, Math.min(1, this.messageTime)).toFixed(2)));
    this.setStyle(this.el.damage, 'dmg', 'opacity', String(+damage.toFixed(2)));
    this.setStyle(this.el.hitMarker, 'hm', 'opacity', hitMarker ? '1' : '0');
    this.setStyle(this.el.hint, 'hint', 'display', showHint ? 'block' : 'none');
  }

  show(visible: boolean): void {
    this.root.hidden = !visible;
  }
}
