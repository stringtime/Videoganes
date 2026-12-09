import { describe, expect, it } from 'vitest';
import { ActionMap } from '../src/index.js';

const bindings = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS'],
  jump: ['Space'],
} as const;

describe('ActionMap', () => {
  it('maps multiple controls to one action', () => {
    const input = new ActionMap(bindings);
    input.press('ArrowUp');
    expect(input.isActive('forward')).toBe(true);
    input.release('ArrowUp');
    expect(input.isActive('forward')).toBe(false);
  });

  it('computes axes from opposing actions', () => {
    const input = new ActionMap(bindings);
    input.press('KeyW');
    expect(input.axis('back', 'forward')).toBe(1);
    input.press('KeyS');
    expect(input.axis('back', 'forward')).toBe(0);
    input.release('KeyW');
    expect(input.axis('back', 'forward')).toBe(-1);
  });

  it('reports a press edge exactly once until endFrame', () => {
    const input = new ActionMap(bindings);
    input.press('Space');
    input.press('Space'); // key repeat must not re-trigger
    expect(input.wasTriggered('jump')).toBe(true);
    input.endFrame();
    expect(input.wasTriggered('jump')).toBe(false);
    expect(input.isActive('jump')).toBe(true);
  });

  it('releaseAll clears stuck keys', () => {
    const input = new ActionMap(bindings);
    input.press('KeyW');
    input.releaseAll();
    expect(input.isActive('forward')).toBe(false);
  });

  it('combines digital and analog input on one axis', () => {
    const input = new ActionMap(bindings);
    input.setAnalog('stickY', 0.4);
    expect(input.axis('back', 'forward', 'stickY')).toBeCloseTo(0.4);
    input.press('KeyW');
    expect(input.axis('back', 'forward', 'stickY')).toBe(1); // clamped
    input.setAnalog('stickY', -7);
    expect(input.analog('stickY')).toBe(-1);
    input.setAnalog('stickY', Number.NaN);
    expect(input.analog('stickY')).toBe(0);
    input.setAnalog('stickY', 0.5);
    input.releaseAll();
    expect(input.analog('stickY')).toBe(0);
  });
});
