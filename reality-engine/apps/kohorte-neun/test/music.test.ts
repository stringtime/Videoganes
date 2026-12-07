import { describe, expect, it } from 'vitest';
import { SCORES, chordNotes, combatTarget, noteFreq, stepIntensity } from '../src/game/musicMath.js';

describe('musicMath', () => {
  it('converts MIDI notes to frequencies', () => {
    expect(noteFreq(69)).toBeCloseTo(440);
    expect(noteFreq(57)).toBeCloseTo(220);
    expect(noteFreq(60)).toBeCloseTo(261.63, 1);
  });

  it('builds minor, major and suspended triads', () => {
    expect(chordNotes(50, 'm')).toEqual([50, 53, 57]);
    expect(chordNotes(50, 'M')).toEqual([50, 54, 57]);
    expect(chordNotes(50, 's')).toEqual([50, 52, 57]);
  });

  it('has a playable score for every theme', () => {
    for (const score of Object.values(SCORES)) {
      expect(score.tempo).toBeGreaterThan(40);
      expect(score.chords.length).toBeGreaterThan(1);
    }
    expect(SCORES.menu.combat).toBe(false);
    expect(SCORES.jungle.combat).toBe(true);
  });

  it('rises with combat and stays within 0..1', () => {
    expect(combatTarget({ awareNear: 0, holdActive: false, recentDamage: false })).toBe(0);
    const skirmish = combatTarget({ awareNear: 2, holdActive: false, recentDamage: false });
    expect(skirmish).toBeGreaterThan(0.3);
    expect(combatTarget({ awareNear: 2, holdActive: true, recentDamage: false })).toBeGreaterThan(skirmish);
    expect(combatTarget({ awareNear: 20, holdActive: true, recentDamage: true })).toBe(1);
  });

  it('kicks in fast and calms down slowly', () => {
    const up = stepIntensity(0, 1, 0.5);
    const down = stepIntensity(1, 0, 0.5);
    expect(up).toBeGreaterThan(0.5);
    expect(down).toBeGreaterThan(0.9);
    expect(stepIntensity(0.5, 0.5, 1)).toBe(0.5);
  });
});
