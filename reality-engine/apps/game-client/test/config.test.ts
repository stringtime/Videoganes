import { describe, expect, it } from 'vitest';
import { readClientConfig } from '../src/config.js';

describe('readClientConfig', () => {
  it('uses defaults', () => {
    expect(readClientConfig('')).toEqual({
      backend: 'auto',
      quality: 'auto',
      seed: 'reality-test-world',
      showStats: true,
    });
  });

  it('reads valid values', () => {
    expect(readClientConfig('?renderer=webgl2&quality=low&seed=abc&stats=0')).toEqual({
      backend: 'webgl2',
      quality: 'low',
      seed: 'abc',
      showStats: false,
    });
  });

  it('rejects invalid values', () => {
    const c = readClientConfig(`?renderer=webgl1&quality=insane&seed=${'x'.repeat(100)}`);
    expect(c.backend).toBe('auto');
    expect(c.quality).toBe('auto');
    expect(c.seed).toBe('reality-test-world');
  });
});
