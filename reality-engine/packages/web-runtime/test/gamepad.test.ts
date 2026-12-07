import { ActionMap } from '@reality/engine-core';
import { describe, expect, it } from 'vitest';
import { GamepadInput } from '../src/GamepadInput.js';
import { lookCurve, radialDeadzone, triggerPressed } from '../src/gamepadMath.js';

function fakePad(axes: number[], pressed: number[] = [], values: Record<number, number> = {}): Gamepad {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: values[i] ?? (pressed.includes(i) ? 1 : 0) }));
  return { id: 'test pad', index: 0, connected: true, mapping: 'standard', axes, buttons, timestamp: 0 } as unknown as Gamepad;
}

describe('gamepadMath', () => {
  it('ignores drift inside the dead zone', () => {
    expect(radialDeadzone(0.1, -0.1, 0.18)).toEqual({ x: 0, y: 0 });
  });

  it('starts at zero right after the dead zone and reaches one at full tilt', () => {
    const edge = radialDeadzone(0.19, 0, 0.18);
    expect(edge.x).toBeGreaterThan(0);
    expect(edge.x).toBeLessThan(0.02);
    expect(radialDeadzone(1, 0).x).toBeCloseTo(1);
    const diagonal = radialDeadzone(1, 1);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
  });

  it('keeps the direction and sign', () => {
    const s = radialDeadzone(-0.6, 0.6);
    expect(s.x).toBeLessThan(0);
    expect(s.y).toBeGreaterThan(0);
    expect(Math.abs(s.x)).toBeCloseTo(Math.abs(s.y));
  });

  it('look curve is fine near the centre and keeps the sign', () => {
    expect(lookCurve(0.5)).toBeLessThan(0.5);
    expect(lookCurve(-1)).toBe(-1);
    expect(lookCurve(0)).toBe(0);
  });

  it('triggers use hysteresis', () => {
    expect(triggerPressed(0.3, false)).toBe(false);
    expect(triggerPressed(0.4, false)).toBe(true);
    expect(triggerPressed(0.25, true)).toBe(true);
    expect(triggerPressed(0.1, true)).toBe(false);
  });
});

describe('GamepadInput', () => {
  const bindings = { fire: ['Pad:RT'], jump: ['Space', 'Pad:A'] } as const;

  it('reports buttons to the action map with press edges', () => {
    const actions = new ActionMap(bindings);
    let pads: Gamepad[] = [fakePad([0, 0, 0, 0], [0])];
    const input = new GamepadInput(actions, () => pads);
    input.poll();
    expect(actions.isActive('jump')).toBe(true);
    expect(actions.wasTriggered('jump')).toBe(true);
    expect(input.justPressed('A')).toBe(true);
    actions.endFrame();
    input.poll();
    expect(input.justPressed('A')).toBe(false);
    expect(actions.wasTriggered('jump')).toBe(false);
    pads = [fakePad([0, 0, 0, 0])];
    input.poll();
    expect(actions.isActive('jump')).toBe(false);
  });

  it('maps analog triggers to buttons and sticks to forward-positive axes', () => {
    const actions = new ActionMap(bindings);
    const input = new GamepadInput(actions, () => [fakePad([0, -1, 0.5, 0], [], { 7: 0.8 })]);
    input.poll();
    expect(actions.isActive('fire')).toBe(true);
    expect(input.move.y).toBeCloseTo(1);
    expect(input.look.x).toBeGreaterThan(0.3);
    expect(input.usedThisFrame).toBe(true);
  });

  it('releases everything when the pad disconnects', () => {
    const actions = new ActionMap(bindings);
    let pads: Array<Gamepad | null> = [fakePad([0, 0, 0, 0], [0])];
    const input = new GamepadInput(actions, () => pads);
    input.poll();
    pads = [null];
    input.poll();
    expect(input.connected).toBe(false);
    expect(actions.isActive('jump')).toBe(false);
  });
});
