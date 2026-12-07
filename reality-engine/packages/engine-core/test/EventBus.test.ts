import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/index.js';

type Events = { hit: { damage: number }; reset: undefined };

describe('EventBus', () => {
  it('delivers payloads and supports unsubscribe', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();
    const off = bus.on('hit', handler);
    bus.emit('hit', { damage: 3 });
    off();
    bus.emit('hit', { damage: 4 });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ damage: 3 });
    expect(bus.listenerCount('hit')).toBe(0);
  });

  it('once() fires a single time', () => {
    const bus = new EventBus<Events>();
    const handler = vi.fn();
    bus.once('reset', handler);
    bus.emit('reset', undefined);
    bus.emit('reset', undefined);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('tolerates unsubscribing during dispatch', () => {
    const bus = new EventBus<Events>();
    const calls: string[] = [];
    const offA = bus.on('reset', () => {
      calls.push('a');
      offA();
    });
    bus.on('reset', () => calls.push('b'));
    bus.emit('reset', undefined);
    bus.emit('reset', undefined);
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});
