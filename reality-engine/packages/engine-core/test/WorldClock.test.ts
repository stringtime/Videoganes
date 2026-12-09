import { describe, expect, it } from 'vitest';
import { WorldClock } from '../src/time/WorldClock.js';

describe('WorldClock', () => {
  it('starts at the given hour and advances one game hour per real minute by default', () => {
    const clock = new WorldClock({ startHours: 6 });
    expect(clock.hours).toBe(6);
    expect(clock.format()).toBe('06:00');
    clock.advance(60);
    expect(clock.hours).toBeCloseTo(7, 12);
    clock.advance(30);
    expect(clock.format()).toBe('07:30');
  });

  it('wraps at midnight and counts days', () => {
    const clock = new WorldClock({ startHours: 23, dayLengthSeconds: 240 }); // 10 s per hour
    clock.advance(20);
    expect(clock.hours).toBeCloseTo(1, 12);
    expect(clock.day).toBe(1);
    clock.setHours(12);
    expect(clock.hours).toBe(12);
    expect(clock.day).toBe(1);
  });

  it('time scale fast-forwards and pauses; negative or NaN steps are ignored', () => {
    const clock = new WorldClock({ startHours: 0 });
    clock.timeScale = 60;
    clock.advance(60); // one real minute = one game hour × 60
    expect(clock.hours).toBeCloseTo(12, 9);
    expect(clock.day).toBe(2);
    clock.timeScale = 0;
    clock.advance(1000);
    expect(clock.hours).toBeCloseTo(12, 9);
    clock.timeScale = 1;
    clock.advance(-5);
    clock.advance(Number.NaN);
    expect(clock.hours).toBeCloseTo(12, 9);
  });

  it('is deterministic for a sequence of fixed steps', () => {
    const a = new WorldClock({ startHours: 5.5 });
    const b = new WorldClock({ startHours: 5.5 });
    for (let i = 0; i < 3600; i++) a.advance(1 / 60);
    b.advance(60);
    expect(a.hours).toBeCloseTo(b.hours, 9);
    expect(() => new WorldClock({ dayLengthSeconds: 0 })).toThrow(RangeError);
    expect(new WorldClock({ startHours: -2 }).hours).toBe(22);
  });
});
