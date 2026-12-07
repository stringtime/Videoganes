import { describe, expect, it } from 'vitest';
import { FixedStepClock } from '../src/index.js';

describe('FixedStepClock', () => {
  it('produces fixed steps independent of frame rate', () => {
    const at30 = new FixedStepClock({ stepSeconds: 1 / 60 });
    const at144 = new FixedStepClock({ stepSeconds: 1 / 60 });
    let steps30 = 0;
    let steps144 = 0;
    for (let i = 0; i < 30; i++) steps30 += at30.advance(1 / 30).steps;
    for (let i = 0; i < 144; i++) steps144 += at144.advance(1 / 144).steps;
    expect(steps30).toBe(60);
    expect(steps144).toBe(60);
    expect(at30.tick).toBe(60);
  });

  it('reports interpolation alpha in [0,1)', () => {
    const clock = new FixedStepClock({ stepSeconds: 0.1 });
    const r = clock.advance(0.25);
    expect(r.steps).toBe(2);
    expect(r.alpha).toBeCloseTo(0.5, 6);
  });

  it('caps steps and drops time after long stalls', () => {
    const clock = new FixedStepClock({ stepSeconds: 0.01, maxStepsPerAdvance: 5 });
    const r = clock.advance(1);
    expect(r.steps).toBe(5);
    expect(r.droppedSeconds).toBeCloseTo(0.95, 6);
    expect(clock.advance(0).steps).toBe(0);
  });

  it('ignores invalid deltas', () => {
    const clock = new FixedStepClock();
    expect(clock.advance(-1).steps).toBe(0);
    expect(clock.advance(Number.NaN).steps).toBe(0);
    expect(clock.advance(Number.POSITIVE_INFINITY).steps).toBe(0);
  });

  it('validates options', () => {
    expect(() => new FixedStepClock({ stepSeconds: 0 })).toThrow(RangeError);
    expect(() => new FixedStepClock({ maxStepsPerAdvance: 0 })).toThrow(RangeError);
  });
});
