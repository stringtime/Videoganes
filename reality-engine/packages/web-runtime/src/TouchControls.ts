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
  /** Show the jump button. Default true (games without jumping pass false). */
  jump?: boolean;
}

export interface TouchActionButtonOptions {
  /** Extra CSS class, e.g. for a bigger fire button. */
  className?: string;
  /** Dragging a finger that started on the button also turns the view (fire and aim at once). */
  look?: boolean;
}

/** Finger movement in CSS pixels since the last event (+x right, +y down). */
export type TouchLookListener = (dx: number, dy: number) => void;

/**
 * On-screen controls for touch devices: a virtual movement stick (bottom left)
 * and a jump button (bottom right, optional). They are DOM elements above the
 * canvas, so camera swipes on the rest of the screen keep working. Games add
 * hold buttons (`addActionButton`, e.g. fire, reload) and, for first-person
 * aiming, a drag surface (`onLook`).
 * Visible on devices with a coarse pointer, or after the first touch.
 */
export class TouchControls {
  readonly root: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly jump: HTMLButtonElement | null;
  private tools: HTMLElement | null = null;
  private actionsBox: HTMLElement | null = null;
  private lookLayer: HTMLElement | null = null;
  private readonly lookListeners = new Set<TouchLookListener>();
  /** Last position of every finger that currently turns the view. */
  private readonly lookPointers = new Map<number, { x: number; y: number }>();
  private readonly heldButtons = new Map<number, () => void>();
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
    this.root.append(this.base);
    if (options.jump ?? true) {
      this.jump = document.createElement('button');
      this.jump.className = 'reality-touch-jump';
      this.jump.type = 'button';
      this.jump.textContent = 'Sprung';
      this.root.append(this.jump);
    } else this.jump = null;
    parent.append(this.root);

    const signal = this.controller.signal;
    this.base.addEventListener('pointerdown', (e) => this.onStickDown(e), { signal });
    this.base.addEventListener('pointermove', (e) => this.onStickMove(e), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.base.addEventListener(type, (e) => this.onStickUp(e), { signal });
    }
    const jump = this.jump;
    if (jump) {
      jump.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          this.actions.press(this.jumpControl);
        },
        { signal },
      );
      for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
        jump.addEventListener(type, () => this.actions.release(this.jumpControl), { signal });
      }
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

  /**
   * Adds a round on-screen button (bottom right cluster) that holds an
   * ActionMap control pressed while a finger rests on it, e.g. fire or
   * reload. With `look`, sliding that finger also turns the view.
   */
  addActionButton(label: string, control: string, options: TouchActionButtonOptions = {}): HTMLButtonElement {
    if (!this.actionsBox) {
      this.actionsBox = document.createElement('div');
      this.actionsBox.className = 'reality-touch-actions';
      this.root.append(this.actionsBox);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `reality-touch-action${options.className ? ` ${options.className}` : ''}`;
    button.textContent = label;
    button.dataset['control'] = control;
    const signal = this.controller.signal;
    button.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        if (this.heldButtons.has(e.pointerId)) return;
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointers cannot be captured; release still arrives on the button.
        }
        this.actions.press(control);
        button.classList.add('held');
        this.heldButtons.set(e.pointerId, () => {
          this.actions.release(control);
          button.classList.remove('held');
        });
        if (options.look) this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      },
      { signal },
    );
    if (options.look) button.addEventListener('pointermove', (e) => this.onLookMove(e), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(type, (e) => this.endPointer(e.pointerId), { signal });
    }
    this.actionsBox.append(button);
    return button;
  }

  /**
   * Turn the view by dragging: a full-screen surface behind the stick and the
   * buttons reports finger movement (CSS pixels). Several fingers may drag at
   * once; each reports its own movement.
   */
  onLook(listener: TouchLookListener): () => void {
    this.lookListeners.add(listener);
    if (!this.lookLayer) {
      const layer = document.createElement('div');
      layer.className = 'reality-touch-look';
      this.root.prepend(layer);
      this.lookLayer = layer;
      const signal = this.controller.signal;
      layer.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          try {
            layer.setPointerCapture(e.pointerId);
          } catch {
            // see addActionButton
          }
          this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        },
        { signal },
      );
      layer.addEventListener('pointermove', (e) => this.onLookMove(e), { signal });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        layer.addEventListener(type, (e) => this.endPointer(e.pointerId), { signal });
      }
    }
    return () => this.lookListeners.delete(listener);
  }

  /** Forget every finger (e.g. when the game pauses): stick centered, buttons released. */
  reset(): void {
    if (this.stickPointer !== null) {
      this.stickPointer = null;
      this.actions.setAnalog(this.axisX, 0);
      this.actions.setAnalog(this.axisY, 0);
      this.actions.release(this.runControl);
      this.knob.style.transform = '';
    }
    for (const id of [...this.heldButtons.keys()]) this.endPointer(id);
    this.lookPointers.clear();
  }

  private onLookMove(event: PointerEvent): void {
    const last = this.lookPointers.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    last.x = event.clientX;
    last.y = event.clientY;
    if (dx === 0 && dy === 0) return;
    for (const listener of this.lookListeners) listener(dx, dy);
  }

  private endPointer(pointerId: number): void {
    this.lookPointers.delete(pointerId);
    const release = this.heldButtons.get(pointerId);
    if (!release) return;
    this.heldButtons.delete(pointerId);
    release();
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
