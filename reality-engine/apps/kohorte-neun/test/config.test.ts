import { describe, expect, it } from 'vitest';
import { fallbackApplies, readConfig } from '../src/config.js';

describe('WebGL 2 fallback memory', () => {
  it('applies to the Babylon version that failed and to the old tab flag', () => {
    expect(fallbackApplies('9.38.1', '9.38.1')).toBe(true);
    expect(fallbackApplies('1', '9.38.1')).toBe(true);
  });

  it('retries WebGPU after a Babylon update or without a stored failure', () => {
    expect(fallbackApplies('9.38.1', '9.40.0')).toBe(false);
    expect(fallbackApplies(null, '9.38.1')).toBe(false);
  });

  it('lets an explicit renderer parameter win over the fallback', () => {
    expect(readConfig('', true).backend).toBe('webgl2');
    expect(readConfig('?renderer=webgpu', true).backend).toBe('webgpu');
    expect(readConfig('', false).backend).toBe('auto');
  });
});
