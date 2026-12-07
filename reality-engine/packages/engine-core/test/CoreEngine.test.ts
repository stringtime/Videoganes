import { describe, expect, it } from 'vitest';
import { CoreEngine, defineComponent } from '../src/index.js';

const Counter = defineComponent<{ value: number }>('Counter');

describe('CoreEngine', () => {
  it('runs fixed systems per step and frame systems per frame', () => {
    const core = new CoreEngine({ stepSeconds: 0.1 });
    const e = core.world.createEntity();
    core.world.add(e, Counter, { value: 0 });
    const frames: number[] = [];
    const ticks: number[] = [];

    core.addFixedSystem({
      name: 'count',
      update: ({ world, dt, tick }) => {
        ticks.push(tick);
        for (const [, c] of world.query(Counter)) c.value += dt;
      },
    });
    core.addFrameSystem({ name: 'observe', update: ({ alpha }) => frames.push(alpha) });

    expect(core.advance(0.25)).toBe(2);
    expect(core.advance(0.05)).toBe(1);
    expect(ticks).toEqual([1, 2, 3]);
    expect(frames).toHaveLength(2);
    expect(core.world.require(e, Counter).value).toBeCloseTo(0.3);
    expect(core.systemNames).toEqual({ fixed: ['count'], frame: ['observe'] });
  });

  it('emits an event when real time is dropped', () => {
    const core = new CoreEngine({ stepSeconds: 0.01, maxStepsPerAdvance: 2 });
    let dropped = 0;
    core.events.on('frame:dropped-time', ({ seconds }) => (dropped += seconds));
    core.advance(0.5);
    expect(dropped).toBeCloseTo(0.48);
  });
});
