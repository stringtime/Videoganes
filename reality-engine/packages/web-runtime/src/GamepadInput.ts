import type { ActionMap } from '@reality/engine-core';
import { PAD_BUTTONS, padControl, radialDeadzone, triggerPressed, type PadButton, type Stick } from './gamepadMath.js';

/**
 * Polls the Gamepad API (standard mapping) once per frame.
 *
 * Buttons are reported to an ActionMap as `Pad:A`, `Pad:RT`, … so games bind
 * them next to keyboard codes. Sticks are exposed as dead-zoned analog values,
 * because movement and aiming need more than on/off. Only the most recently
 * used pad is read, which makes hot-swapping controllers painless.
 */
export class GamepadInput {
  /** Left stick (x right, y forward = up on the stick). */
  readonly move: Stick = { x: 0, y: 0 };
  /** Right stick (x right, y up). */
  readonly look: Stick = { x: 0, y: 0 };
  leftTrigger = 0;
  rightTrigger = 0;
  connected = false;
  /** Pad id of the active controller, empty when none. */
  id = '';
  /** Set whenever the pad produced input this poll (to switch HUD hints / skip pointer lock). */
  usedThisFrame = false;

  private readonly down = new Set<PadButton>();
  private readonly edges = new Set<PadButton>();
  private activeIndex = -1;
  private pad: Gamepad | null = null;

  constructor(
    private readonly actions: ActionMap<string>,
    private readonly source: () => ReadonlyArray<Gamepad | null> = () =>
      typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [],
    private readonly deadzone = 0.18,
  ) {}

  /** Read the pad state; call once per rendered frame before game logic reads input. */
  poll(): void {
    this.edges.clear();
    this.usedThisFrame = false;
    const pads = this.source();
    // Switch to whichever pad has input; keep the current one otherwise.
    for (const pad of pads) {
      if (pad && pad.connected && pad.index !== this.activeIndex && hasInput(pad, this.deadzone)) this.activeIndex = pad.index;
    }
    const pad = pads.find((p) => p && p.connected && p.index === this.activeIndex) ?? pads.find((p) => p && p.connected) ?? null;
    this.pad = pad;
    this.connected = pad !== null;
    this.id = pad?.id ?? '';
    if (!pad) {
      this.releaseAll();
      this.move.x = this.move.y = this.look.x = this.look.y = 0;
      this.leftTrigger = this.rightTrigger = 0;
      return;
    }
    this.activeIndex = pad.index;
    const axis = (i: number): number => pad.axes[i] ?? 0;
    const left = radialDeadzone(axis(0), axis(1), this.deadzone);
    const right = radialDeadzone(axis(2), axis(3), this.deadzone);
    this.move.x = left.x;
    this.move.y = -left.y;
    this.look.x = right.x;
    this.look.y = -right.y;
    this.leftTrigger = pad.buttons[6]?.value ?? 0;
    this.rightTrigger = pad.buttons[7]?.value ?? 0;
    if (left.x || left.y || right.x || right.y) this.usedThisFrame = true;

    PAD_BUTTONS.forEach((name, i) => {
      const button = pad.buttons[i];
      const was = this.down.has(name);
      const now = button ? (name === 'LT' || name === 'RT' ? triggerPressed(button.value, was) : button.pressed) : false;
      if (now && !was) {
        this.down.add(name);
        this.edges.add(name);
        this.actions.press(padControl(name));
        this.usedThisFrame = true;
      } else if (!now && was) {
        this.down.delete(name);
        this.actions.release(padControl(name));
      }
    });
  }

  isDown(button: PadButton): boolean {
    return this.down.has(button);
  }

  /** True only in the poll the button went down. */
  justPressed(button: PadButton): boolean {
    return this.edges.has(button);
  }

  /** Short rumble if the browser and pad support it; silently ignored otherwise. */
  vibrate(strong: number, weak: number, durationMs: number): void {
    const actuator = (this.pad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    if (!actuator?.playEffect) return;
    actuator
      .playEffect('dual-rumble', {
        duration: durationMs,
        strongMagnitude: Math.max(0, Math.min(1, strong)),
        weakMagnitude: Math.max(0, Math.min(1, weak)),
      })
      .catch(() => undefined);
  }

  releaseAll(): void {
    for (const name of this.down) this.actions.release(padControl(name));
    this.down.clear();
  }

  dispose(): void {
    this.releaseAll();
  }
}

function hasInput(pad: Gamepad, deadzone: number): boolean {
  if (pad.buttons.some((b) => b.pressed)) return true;
  return pad.axes.some((a) => Math.abs(a) > deadzone * 1.5);
}
