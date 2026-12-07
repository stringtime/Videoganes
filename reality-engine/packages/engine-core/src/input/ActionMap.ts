/**
 * Device-independent input actions.
 *
 * Platform adapters (keyboard, gamepad, touch) only report which physical
 * controls are pressed. Game code reads named actions, so bindings can change
 * without touching gameplay code.
 */

export type ActionBindings<A extends string> = Readonly<Record<A, readonly string[]>>;

export class ActionMap<A extends string> {
  private readonly pressed = new Set<string>();
  private readonly pressedThisFrame = new Set<string>();

  constructor(private readonly bindings: ActionBindings<A>) {}

  /** Report a physical control (e.g. KeyboardEvent.code) as pressed. */
  press(control: string): void {
    if (!this.pressed.has(control)) this.pressedThisFrame.add(control);
    this.pressed.add(control);
  }

  release(control: string): void {
    this.pressed.delete(control);
  }

  /** Release everything, e.g. when the window loses focus. */
  releaseAll(): void {
    this.pressed.clear();
    this.pressedThisFrame.clear();
  }

  /** Clear the "just pressed" edge state; call once per consumed simulation step. */
  endFrame(): void {
    this.pressedThisFrame.clear();
  }

  isActive(action: A): boolean {
    return this.bindings[action].some((control) => this.pressed.has(control));
  }

  /** True only in the frame the action went from released to pressed. */
  wasTriggered(action: A): boolean {
    return this.bindings[action].some((control) => this.pressedThisFrame.has(control));
  }

  /** -1, 0 or 1 from a pair of opposing actions. */
  axis(negative: A, positive: A): number {
    return (this.isActive(positive) ? 1 : 0) - (this.isActive(negative) ? 1 : 0);
  }
}
