import type { ActionMap } from '@reality/engine-core';
import { stickVector } from './touchMath.js';

export interface TouchControlsOptions {
  /** Analog control names written to the ActionMap. */
  axisX?: string;
  axisY?: string;
  /** Digital control pressed while the jump button is held. */
  jumpControl?: string;
  /** Digital control pressed while the stick is pushed beyond `runThreshold`. */
  runControl?: string;
  runThreshold?: number;
  /** Stick radius in CSS pixels. */
  radius?: number;
}

/**
 * On-screen controls for touch devices: a virtual movement stick (bottom left)
 * and a jump button (bottom right). They are DOM elements above the canvas, so
 * camera swipes on the rest of the screen keep working.
 * Visible on devices with a coarse pointer, or after the first touch.
 */
export class TouchControls {
  readonly root: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly jump: HTMLButtonElement;
  private tools: HTMLElement | null = null;
  private readonly controller = new AbortController();
  private stickPointer: number | null = null;
  private readonly radius: number;
  private readonly axisX: string;
  private readonly axisY: string;
  private readonly jumpControl: string;
  private readonly runControl: string;
  private readonly runThreshold: number;

  constructor(
    private readonly actions: ActionMap<string>,
    parent: HTMLElement = document.body,
    options: TouchControlsOptions = {},
  ) {
    this.radius = options.radius ?? 56;
    this.axisX = options.axisX ?? 'TouchStickX';
    this.axisY = options.axisY ?? 'TouchStickY';
    this.jumpControl = options.jumpControl ?? 'TouchJump';
    this.runControl = options.runControl ?? 'TouchRun';
    this.runThreshold = options.runThreshold ?? 0.9;

    this.root = document.createElement('div');
    this.root.className = 'reality-touch';
    this.root.hidden = true;
    this.base = document.createElement('div');
    this.base.className = 'reality-touch-stick';
    this.base.setAttribute('aria-label', 'Bewegung');
    this.knob = document.createElement('div');
    this.knob.className = 'reality-touch-knob';
    this.base.append(this.knob);
    this.jump = document.createElement('button');
    this.jump.className = 'reality-touch-jump';
    this.jump.type = 'button';
    this.jump.textContent = 'Sprung';
    this.root.append(this.base, this.jump);
    parent.append(this.root);

    const signal = this.controller.signal;
    this.base.addEventListener('pointerdown', (e) => this.onStickDown(e), { signal });
    this.base.addEventListener('pointermove', (e) => this.onStickMove(e), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.base.addEventListener(type, (e) => this.onStickUp(e), { signal });
    }
    this.jump.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        this.actions.press(this.jumpControl);
      },
      { signal },
    );
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      this.jump.addEventListener(type, () => this.actions.release(this.jumpControl), { signal });
    }

    if (globalThis.matchMedia?.('(any-pointer: coarse)').matches) this.root.hidden = false;
    window.addEventListener('touchstart', () => (this.root.hidden = false), { signal, passive: true, once: true });
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /**
   * Adds a small button to the toolbar (top right), e.g. for actions that have
   * a keyboard shortcut on desktop. Shown and hidden together with the stick.
   */
  addButton(label: string, onPress: () => void): HTMLButtonElement {
    if (!this.tools) {
      this.tools = document.createElement('div');
      this.tools.className = 'reality-touch-tools';
      this.root.append(this.tools);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reality-touch-tool';
    button.textContent = label;
    button.addEventListener('click', () => onPress(), { signal: this.controller.signal });
    this.tools.append(button);
    return button;
  }

  private onStickDown(event: PointerEvent): void {
    if (this.stickPointer !== null) return;
    event.preventDefault();
    this.stickPointer = event.pointerId;
    try {
      this.base.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic or already-ended pointers cannot be captured; tracking still works.
    }
    this.onStickMove(event);
  }

  private onStickMove(event: PointerEvent): void {
    if (event.pointerId !== this.stickPointer) return;
    const rect = this.base.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const v = stickVector(dx, dy, this.radius);
    this.actions.setAnalog(this.axisX, v.x);
    this.actions.setAnalog(this.axisY, v.y);
    if (v.magnitude >= this.runThreshold) this.actions.press(this.runControl);
    else this.actions.release(this.runControl);
    const distance = Math.hypot(dx, dy);
    const k = distance > this.radius ? this.radius / distance : 1;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }

  private onStickUp(event: PointerEvent): void {
    if (event.pointerId !== this.stickPointer) return;
    this.stickPointer = null;
    this.actions.setAnalog(this.axisX, 0);
    this.actions.setAnalog(this.axisY, 0);
    this.actions.release(this.runControl);
    this.knob.style.transform = '';
  }

  dispose(): void {
    this.controller.abort();
    this.root.remove();
  }
}
