import { describe, expect, it } from 'vitest';
import { readClientConfig, serverEndpoint } from '../src/config.js';

describe('readClientConfig', () => {
  it('uses defaults', () => {
    expect(readClientConfig('')).toEqual({
      backend: 'auto',
      quality: 'auto',
      seed: 'reality-test-world',
      showStats: true,
      startHours: 10,
      look: 0,
      server: null,
      room: null,
    });
  });

  it('reads valid values', () => {
    expect(readClientConfig('?renderer=webgl2&quality=low&seed=abc&stats=0&time=21.5&look=7')).toEqual({
      backend: 'webgl2',
      quality: 'low',
      seed: 'abc',
      showStats: false,
      startHours: 21.5,
      look: 7,
      server: null,
      room: null,
    });
    expect(readClientConfig('?time=24').startHours).toBe(0);
  });

  it('rejects invalid values', () => {
    const c = readClientConfig(`?renderer=webgl1&quality=insane&seed=${'x'.repeat(100)}`);
    expect(c.backend).toBe('auto');
    expect(c.quality).toBe('auto');
    expect(c.seed).toBe('reality-test-world');
    for (const time of ['-1', '25', 'noon', 'Infinity']) expect(readClientConfig(`?time=${time}`).startHours).toBe(10);
    for (const look of ['-1', '1.5', 'abc', '', '1000000']) expect(readClientConfig(`?look=${look}`).look).toBe(0);
  });

  it('reads the game server for multiplayer', () => {
    expect(readClientConfig('?server=auto', 'https://game.example').server).toBe('https://game.example');
    expect(serverEndpoint('ws://localhost:2567', '')).toBe('http://localhost:2567');
    expect(serverEndpoint('wss://play.example/reality/', '')).toBe('https://play.example/reality');
    expect(serverEndpoint('https://play.example', '')).toBe('https://play.example');
    expect(serverEndpoint('javascript:alert(1)', '')).toBeNull();
    expect(serverEndpoint('ws://user:pw@host', '')).toBeNull();
    expect(serverEndpoint('not a url', '')).toBeNull();
    expect(serverEndpoint(null, 'https://x')).toBeNull();
    expect(readClientConfig('?room=test-1').room).toBe('test-1');
    expect(readClientConfig('?room=Bad Name').room).toBeNull();
    expect(readClientConfig(`?room=${'x'.repeat(33)}`).room).toBeNull();
  });
});
