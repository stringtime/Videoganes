/** Full-screen menu / briefing / pause panel built from DOM nodes (no innerHTML). */

export interface OverlayButton {
  label: string;
  ghost?: boolean;
  id?: string;
  onClick: () => void;
}

export interface OverlayContent {
  kicker: string;
  title: string;
  paragraphs: readonly string[];
  keys?: string;
  buttons: readonly OverlayButton[];
}

export class Overlay {
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;

  constructor() {
    const root = document.getElementById('ov');
    const box = document.getElementById('ov-box');
    if (!root || !box) throw new Error('Overlay elements missing');
    this.root = root;
    this.box = box;
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(content: OverlayContent): void {
    const kicker = document.createElement('div');
    kicker.className = 'k';
    kicker.textContent = content.kicker;
    const title = document.createElement('h1');
    title.textContent = content.title;
    const nodes: HTMLElement[] = [kicker, title];
    for (const text of content.paragraphs) {
      const p = document.createElement('p');
      p.textContent = text;
      nodes.push(p);
    }
    if (content.keys) {
      const keys = document.createElement('p');
      keys.className = 'keys';
      keys.textContent = content.keys;
      nodes.push(keys);
    }
    const row = document.createElement('div');
    row.className = 'row';
    for (const b of content.buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = b.label;
      if (b.ghost) button.className = 'ghost';
      if (b.id) button.id = b.id;
      button.addEventListener('click', b.onClick);
      row.append(button);
    }
    nodes.push(row);
    this.box.replaceChildren(...nodes);
    this.root.hidden = false;
    row.querySelector('button')?.focus();
  }

  /** Gamepad / keyboard navigation: move focus between the panel's buttons. */
  moveFocus(step: number): void {
    const buttons = [...this.box.querySelectorAll('button')];
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = current < 0 ? 0 : (current + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  /** Press the focused button (or the first one). */
  activate(): void {
    const buttons = [...this.box.querySelectorAll('button')];
    const focused = buttons.find((b) => b === document.activeElement) ?? buttons[0];
    focused?.click();
  }

  hide(): void {
    this.root.hidden = true;
  }
}
