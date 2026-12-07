/**
 * Pure music data and helpers (no WebAudio), unit-tested.
 */

export type MusicTheme = 'menu' | 'jungle' | 'metal' | 'camp' | 'ending';

/** MIDI note number to frequency (A4 = 69 = 440 Hz). */
export function noteFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Triad above a root: minor (0, 3, 7), major (0, 4, 7) or sus2 (0, 2, 7). */
export function chordNotes(root: number, quality: 'm' | 'M' | 's'): [number, number, number] {
  const third = quality === 'm' ? 3 : quality === 'M' ? 4 : 2;
  return [root, root + third, root + 7];
}

export interface Score {
  /** Beats per minute (a step is a sixteenth note). */
  tempo: number;
  /** Chord roots (MIDI, around octave 3) and qualities; each lasts two bars. */
  chords: ReadonlyArray<readonly [number, 'm' | 'M' | 's']>;
  /** Pad oscillator shape. */
  pad: OscillatorType;
  /** Base low-pass cutoff of the pad in Hz (opens up with intensity). */
  cutoff: number;
  /** Plays drums / arpeggio when the fight heats up. */
  combat: boolean;
}

export const SCORES: Readonly<Record<MusicTheme, Score>> = {
  // C minor, slow and wide: the briefing room.
  menu: { tempo: 72, chords: [[48, 'm'], [44, 'M'], [51, 'M'], [46, 'M']], pad: 'sawtooth', cutoff: 650, combat: false },
  // D minor, i – VI – III – VII: humid, searching.
  jungle: { tempo: 92, chords: [[50, 'm'], [46, 'M'], [53, 'M'], [48, 'M']], pad: 'sawtooth', cutoff: 800, combat: true },
  // E phrygian: cold, mechanical, the half step up to F is the menace.
  metal: { tempo: 100, chords: [[52, 'm'], [53, 'M'], [52, 'm'], [50, 'm']], pad: 'square', cutoff: 520, combat: true },
  // A minor with the major V (E) for tension at dusk.
  camp: { tempo: 88, chords: [[45, 'm'], [41, 'M'], [48, 'M'], [52, 'M']], pad: 'sawtooth', cutoff: 720, combat: true },
  // Ending: suspended, unresolved – they do not fly home.
  ending: { tempo: 64, chords: [[50, 's'], [46, 'M'], [43, 'M'], [45, 's']], pad: 'sawtooth', cutoff: 900, combat: false },
};

export interface CombatSignals {
  /** Enemies that know about the squad and are close. */
  awareNear: number;
  /** A hold objective (waves) is running. */
  holdActive: boolean;
  /** The player was hit recently. */
  recentDamage: boolean;
}

/** Target intensity 0..1 for the adaptive music layers. */
export function combatTarget(s: CombatSignals): number {
  let t = Math.min(0.75, s.awareNear * 0.18);
  if (s.holdActive) t = Math.max(t, 0.55) + 0.15;
  if (s.recentDamage) t += 0.15;
  return Math.max(0, Math.min(1, t));
}

/** Smooth toward the target: fights kick in fast, calm returns slowly. */
export function stepIntensity(current: number, target: number, dt: number, rise = 1.2, fall = 0.12): number {
  if (target > current) return Math.min(target, current + rise * dt);
  return Math.max(target, current - fall * dt);
}
