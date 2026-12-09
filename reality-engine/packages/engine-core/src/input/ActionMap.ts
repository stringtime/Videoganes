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
  private readonly analogValues = new Map<string, number>();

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
    this.analogValues.clear();
  }

  /**
   * Report an analog control (virtual stick, gamepad axis) in [-1, 1].
   * Values are clamped; non-finite values count as 0.
   */
  setAnalog(control: string, value: number): void {
    const v = Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
    if (v === 0) this.analogValues.delete(control);
    else this.analogValues.set(control, v);
  }

  analog(control: string): number {
    return this.analogValues.get(control) ?? 0;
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

  /**
   * Axis value in [-1, 1]: digital actions (-1/0/1) plus an optional analog
   * control, clamped. Lets keyboard and touch stick drive the same axis.
   */
  axis(negative: A, positive: A, analogControl?: string): number {
    const digital = (this.isActive(positive) ? 1 : 0) - (this.isActive(negative) ? 1 : 0);
    const value = digital + (analogControl ? this.analog(analogControl) : 0);
    return Math.max(-1, Math.min(1, value));
  }
}
