/**
 * Pure gamepad helpers (no DOM), unit-tested.
 */

export interface Stick {
  x: number;
  y: number;
}

/**
 * Radial dead zone: ignores tiny stick drift and rescales the rest so the
 * output still reaches 1 at full deflection and starts at 0 right after the
 * dead zone (no jump). Magnitudes above 1 (square gates) are clamped.
 */
export function radialDeadzone(x: number, y: number, deadzone = 0.18): Stick {
  const magnitude = Math.hypot(x, y);
  if (magnitude <= deadzone || magnitude === 0) return { x: 0, y: 0 };
  const scaled = Math.min(1, (magnitude - deadzone) / (1 - deadzone));
  return { x: (x / magnitude) * scaled, y: (y / magnitude) * scaled };
}

/**
 * Response curve for camera sticks: fine aim near the centre, full speed at
 * the edge. `exponent` 1 is linear, 2 quadratic. Keeps the sign.
 */
export function lookCurve(value: number, exponent = 1.8): number {
  return Math.sign(value) * Math.abs(value) ** exponent;
}

/** Standard-mapping button indices (https://w3c.github.io/gamepad/#remapping). */
export const PAD_BUTTONS = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'Home',
] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];

/** Control code reported to an ActionMap, e.g. `Pad:A`. */
export const padControl = (button: PadButton): string => `Pad:${button}`;

/** Analog triggers count as pressed above this value (with hysteresis on release). */
export function triggerPressed(value: number, wasPressed: boolean, press = 0.35, release = 0.2): boolean {
  return wasPressed ? value > release : value > press;
}
