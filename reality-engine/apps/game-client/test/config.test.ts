import { describe, expect, it } from 'vitest';
import { readClientConfig } from '../src/config.js';

describe('readClientConfig', () => {
  it('uses defaults', () => {
    expect(readClientConfig('')).toEqual({
      backend: 'auto',
      quality: 'auto',
      seed: 'reality-test-world',
      showStats: true,
      startHours: 10,
    });
  });

  it('reads valid values', () => {
    expect(readClientConfig('?renderer=webgl2&quality=low&seed=abc&stats=0&time=21.5')).toEqual({
      backend: 'webgl2',
      quality: 'low',
      seed: 'abc',
      showStats: false,
      startHours: 21.5,
    });
    expect(readClientConfig('?time=24').startHours).toBe(0);
  });

  it('rejects invalid values', () => {
    const c = readClientConfig(`?renderer=webgl1&quality=insane&seed=${'x'.repeat(100)}`);
    expect(c.backend).toBe('auto');
    expect(c.quality).toBe('auto');
    expect(c.seed).toBe('reality-test-world');
    for (const time of ['-1', '25', 'noon', 'Infinity']) expect(readClientConfig(`?time=${time}`).startHours).toBe(10);
  });
});
