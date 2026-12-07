/** Minimal DOM diagnostics panel. Updated at a low rate to stay cheap. */
export class PerformanceOverlay {
  readonly element: HTMLElement;
  private lastUpdate = 0;

  constructor(
    parent: HTMLElement,
    private readonly intervalMs = 250,
  ) {
    this.element = document.createElement('div');
    this.element.className = 'reality-perf-overlay';
    this.element.setAttribute('aria-live', 'off');
    parent.appendChild(this.element);
  }

  set visible(value: boolean) {
    this.element.hidden = !value;
  }

  get visible(): boolean {
    return !this.element.hidden;
  }

  /** Render key/value rows. Skips work unless the update interval has elapsed. */
  update(now: number, rows: Readonly<Record<string, string>>): void {
    if (this.element.hidden || now - this.lastUpdate < this.intervalMs) return;
    this.lastUpdate = now;
    const fragment = document.createDocumentFragment();
    for (const [key, value] of Object.entries(rows)) {
      const row = document.createElement('div');
      const k = document.createElement('span');
      k.textContent = key;
      const v = document.createElement('b');
      v.textContent = value;
      row.append(k, v);
      fragment.append(row);
    }
    this.element.replaceChildren(fragment);
  }

  dispose(): void {
    this.element.remove();
  }
}
