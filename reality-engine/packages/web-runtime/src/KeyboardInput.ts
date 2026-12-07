import type { ActionMap } from '@reality/engine-core';

/**
 * Binds DOM keyboard events to an ActionMap. Uses KeyboardEvent.code (physical
 * key position) so WASD works on QWERTZ/AZERTY layouts as well.
 */
export class KeyboardInput {
  private readonly controller = new AbortController();

  constructor(
    private readonly actions: ActionMap<string>,
    target: Window = window,
    /** Codes whose browser default (scrolling etc.) is suppressed. */
    private readonly capturedCodes: ReadonlySet<string> = new Set([
      'Space',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]),
  ) {
    const signal = this.controller.signal;
    target.addEventListener('keydown', (e) => this.onKeyDown(e), { signal });
    target.addEventListener('keyup', (e) => this.actions.release(e.code), { signal });
    // Avoid stuck keys when focus leaves the page mid-press.
    target.addEventListener('blur', () => this.actions.releaseAll(), { signal });
    target.document.addEventListener(
      'visibilitychange',
      () => {
        if (target.document.hidden) this.actions.releaseAll();
      },
      { signal },
    );
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (isTypingTarget(event.target)) return;
    if (this.capturedCodes.has(event.code)) event.preventDefault();
    this.actions.press(event.code);
  }

  dispose(): void {
    this.controller.abort();
    this.actions.releaseAll();
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
