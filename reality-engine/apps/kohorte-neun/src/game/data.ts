/**
 * Game data for Kohorte Neun II. Pure data, no Babylon imports, so the same
 * definitions can later drive an authoritative server.
 *
 * World convention (REALITY ENGINE): Y is up, the ground is the XZ plane,
 * yaw 0 faces +Z and positive yaw turns toward +X.
 */

export type EnemyKind = 'trooper' | 'charger' | 'turret' | 'brute';
export type SquadKey = 'kessel' | 'funke' | 'nadel';

export interface EnemyDef {
  radius: number;
  hp: number;
  /** Movement speed in m/s (0 = stationary). */
  speed: number;
  /** Firing range in m (0 = melee). */
  range: number;
  cooldown: number;
  damage: number;
  /** Aim spread (radians-ish, applied per axis). */
  spread: number;
  pellets: number;
  melee: boolean;
  /** Height of the hit sphere center and its radius. */
  aimHeight: number;
  hitRadius: number;
}

export const ENEMIES: Readonly<Record<EnemyKind, EnemyDef>> = Object.freeze({
  trooper: { radius: 0.5, hp: 55, speed: 3.2, range: 24, cooldown: 1, damage: 8, spread: 0.05, pellets: 1, melee: false, aimHeight: 1.25, hitRadius: 0.55 },
  charger: { radius: 0.7, hp: 85, speed: 8.5, range: 0, cooldown: 0.7, damage: 16, spread: 0, pellets: 0, melee: true, aimHeight: 0.8, hitRadius: 0.85 },
  turret: { radius: 0.9, hp: 280, speed: 0, range: 28, cooldown: 0.22, damage: 4, spread: 0.04, pellets: 1, melee: false, aimHeight: 1.3, hitRadius: 1 },
  brute: { radius: 0.9, hp: 240, speed: 2.3, range: 18, cooldown: 1.5, damage: 7, spread: 0.12, pellets: 6, melee: false, aimHeight: 1.5, hitRadius: 1 },
});

export interface SoldierLook {
  name: string;
  id: string;
  armor: string;
  stripe: string;
  visor: string;
}

export interface SquadDef extends SoldierLook {
  damage: number;
  cooldown: number;
  range: number;
  spread: number;
  /** Formation slot behind the leader: [back (negative = behind), side]. */
  offset: readonly [number, number];
}

export const PLAYER_LOOK: SoldierLook = { name: 'Wrack', id: 'KN-01', armor: '#e8e2d0', stripe: '#ff5a2a', visor: '#ffc0a0' };

export const SQUAD: Readonly<Record<SquadKey, SquadDef>> = Object.freeze({
  kessel: { name: 'Kessel', id: 'KN-07', armor: '#d9cbb0', stripe: '#e8a32a', visor: '#ffd890', damage: 10, cooldown: 0.22, range: 24, spread: 0.05, offset: [-2.6, -2] },
  funke: { name: 'Funke', id: 'KN-22', armor: '#d6d8d2', stripe: '#3fa8d8', visor: '#a8e4ff', damage: 8, cooldown: 0.16, range: 25, spread: 0.04, offset: [-2.6, 2] },
  nadel: { name: 'Nadel', id: 'KN-40', armor: '#cfd3c4', stripe: '#8fc04a', visor: '#c8ff9a', damage: 55, cooldown: 1.1, range: 42, spread: 0.006, offset: [-4.6, 0] },
});

export interface WallDef {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Door id: removed when an objective with `open` equal to it completes. */
  door?: string;
}

interface ObjectiveBase {
  text: string;
  done: string;
}
export type ObjectiveDef =
  | (ObjectiveBase & { kind: 'reach'; x: number; z: number; r: number })
  | (ObjectiveBase & { kind: 'clear' })
  | (ObjectiveBase & {
      kind: 'hold';
      x: number;
      z: number;
      r: number;
      seconds: number;
      every: number;
      open?: string;
      waves: ReadonlyArray<readonly [EnemyKind, number, number]>;
    });

export type Theme = 'jungle';

export interface MissionDef {
  id: string;
  name: string;
  theme: Theme;
  /** Playable area: x ∈ [0, width], z ∈ [0, depth]. */
  width: number;
  depth: number;
  spawn: { x: number; z: number };
  walls: readonly WallDef[];
  enemies: ReadonlyArray<readonly [EnemyKind, number, number]>;
  objectives: readonly ObjectiveDef[];
}

/** The layouts were designed on a 20 px = 1 m grid. */
const m = (px: number): number => px / 20;
const wall = (x: number, z: number, w: number, d: number, door?: string): WallDef =>
  door ? { x: m(x), z: m(z), w: m(w), d: m(d), door } : { x: m(x), z: m(z), w: m(w), d: m(d) };
const at = (kind: EnemyKind, x: number, z: number): readonly [EnemyKind, number, number] => [kind, m(x), m(z)];

export const MISSION_1: MissionDef = {
  id: 'veyra',
  name: 'Landezone Veyra',
  theme: 'jungle',
  width: m(2400),
  depth: m(1400),
  spawn: { x: m(150), z: m(700) },
  walls: [
    wall(500, 200, 80, 380), wall(500, 820, 80, 380), wall(880, 560, 260, 90), wall(1300, 150, 90, 300),
    wall(1300, 900, 90, 350), wall(1650, 500, 300, 80), wall(1650, 820, 80, 300), wall(2000, 250, 80, 400),
    wall(1900, 1050, 300, 80), wall(750, 1150, 200, 70), wall(1020, 230, 170, 60),
  ],
  enemies: [
    at('trooper', 820, 380), at('trooper', 860, 920), at('trooper', 1100, 760), at('trooper', 1230, 520),
    at('trooper', 1520, 700), at('trooper', 1560, 300), at('trooper', 1520, 1120), at('trooper', 1820, 680),
    at('trooper', 1850, 330), at('trooper', 2160, 800), at('trooper', 2220, 1200), at('charger', 1020, 1120),
    at('charger', 1760, 1000), at('charger', 2120, 470),
  ],
  objectives: [
    { kind: 'reach', x: m(1110), z: m(420), r: m(90), text: 'Erreicht das Notsignal', done: 'Nur ein Relais. Es zeigt auf Bunker Kessel-3.' },
    { kind: 'clear', text: 'Säubert die Landezone', done: 'Zone sicher. Shuttle im Anflug.' },
    { kind: 'reach', x: m(2270), z: m(1270), r: m(90), text: 'Zum Shuttle', done: 'Abflug.' },
  ],
};

export const BRIEFING = {
  kicker: 'Teil 2 · Einsatzbefehl',
  title: 'Verlorenes Signal',
  text: [
    'Vor drei Jahren endete der Feldzug auf Veyra mit einem überstürzten Rückzug. Kohorte Neun ließ KN-40 »Nadel« im Dschungel zurück. Status: vermisst.',
    'Heute fängt ein stillgelegter Kommandokanal ein Notsignal auf. Es sendet seinen Code.',
  ],
  outro: {
    kicker: 'Mission 1 abgeschlossen',
    title: 'Ein Relais im Dreck',
    text: 'Das Signal kam nicht von Nadel, sondern von einem Relais. Jemand hat es dort versteckt, damit es gefunden wird. Die Spur führt in den Bunker Kessel-3 – Mission 2 folgt im nächsten Schritt der Portierung.',
  },
};
