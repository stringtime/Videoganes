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
  | (ObjectiveBase & { kind: 'rescue'; x: number; z: number; r: number })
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

export type Theme = 'jungle' | 'metal' | 'camp';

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

type Wave = readonly [EnemyKind, number, number];
const waves = (...list: Array<[EnemyKind, number, number]>): Wave[] => list.map(([k, x, z]) => at(k, x, z));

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

export const MISSION_2: MissionDef = {
  id: 'kessel-3',
  name: 'Bunker Kessel-3',
  theme: 'metal',
  width: m(2200),
  depth: m(1600),
  spawn: { x: m(150), z: m(800) },
  walls: [
    wall(700, 0, 60, 650), wall(700, 950, 60, 650), wall(700, 650, 60, 300, 'd1'), wall(300, 300, 120, 120),
    wall(300, 1150, 120, 120), wall(1100, 300, 500, 60), wall(1100, 1240, 500, 60), wall(1250, 600, 60, 400),
    wall(1600, 0, 60, 500), wall(1600, 800, 60, 800), wall(1600, 500, 60, 300, 'd2'), wall(1850, 250, 80, 80),
    wall(1850, 1100, 80, 80),
  ],
  enemies: [
    at('trooper', 420, 240), at('trooper', 440, 1360), at('trooper', 560, 560), at('charger', 600, 1100),
    at('trooper', 900, 420), at('trooper', 900, 1180), at('trooper', 1020, 800), at('trooper', 1380, 460),
    at('trooper', 1400, 1120), at('turret', 1460, 800), at('charger', 1150, 1000), at('turret', 2060, 800),
    at('trooper', 1800, 700), at('trooper', 1900, 960), at('brute', 2020, 420),
  ],
  objectives: [
    { kind: 'reach', x: m(610), z: m(800), r: m(70), text: 'Zur Türkonsole', done: 'Funke knackt die Tür. Haltet die Stellung!' },
    {
      kind: 'hold', x: m(610), z: m(800), r: m(150), seconds: 20, every: 4.5, open: 'd1', text: 'Deckt Funke an der Tür', done: 'Tür offen.',
      waves: waves(['trooper', 220, 90], ['charger', 220, 1510], ['trooper', 100, 1510], ['trooper', 620, 90], ['trooper', 620, 1510]),
    },
    {
      kind: 'hold', x: m(1510), z: m(650), r: m(130), seconds: 16, every: 4, open: 'd2', text: 'Sicherheitsschott hacken', done: 'Schott offen. Datenkern voraus.',
      waves: waves(['trooper', 1000, 100], ['trooper', 1000, 1500], ['charger', 900, 800], ['trooper', 1400, 1450]),
    },
    { kind: 'clear', text: 'Säubert den Kernraum', done: 'Kern gesichert.' },
    {
      kind: 'hold', x: m(2000), z: m(800), r: m(120), seconds: 10, every: 3.5, text: 'Gefangenendaten laden', done: 'Daten: Nadel lebt. Lager Morrow.',
      waves: waves(['trooper', 1700, 650], ['charger', 1700, 700], ['trooper', 1700, 560]),
    },
  ],
};

export const MISSION_3: MissionDef = {
  id: 'morrow',
  name: 'Lager Morrow',
  theme: 'camp',
  width: m(2600),
  depth: m(1600),
  spawn: { x: m(200), z: m(1400) },
  walls: [
    wall(500, 1000, 200, 100), wall(600, 480, 100, 250), wall(900, 1200, 250, 80), wall(1000, 700, 120, 120),
    wall(1300, 300, 80, 400), wall(1300, 1000, 80, 350), wall(1600, 1250, 300, 70), wall(1550, 700, 180, 90),
    wall(1900, 300, 400, 40), wall(1900, 300, 40, 500), wall(2260, 300, 40, 500), wall(1900, 760, 150, 40),
    wall(2150, 760, 150, 40), wall(2050, 760, 100, 40, 'd1'), wall(300, 300, 160, 90),
  ],
  enemies: [
    at('trooper', 700, 1250), at('trooper', 820, 600), at('trooper', 1150, 1000), at('charger', 1050, 450),
    at('trooper', 1450, 900), at('trooper', 1480, 500), at('brute', 1700, 1000), at('turret', 1720, 200),
    at('trooper', 1800, 600), at('trooper', 2050, 950), at('trooper', 2200, 1000), at('turret', 2420, 1080),
    at('charger', 2300, 1400), at('brute', 2120, 1250), at('trooper', 2420, 600),
  ],
  objectives: [
    { kind: 'reach', x: m(2100), z: m(880), r: m(80), text: 'Zum Zellenblock', done: 'Funke schneidet das Schloss. Haltet sie fern!' },
    {
      kind: 'hold', x: m(2100), z: m(880), r: m(160), seconds: 15, every: 4, open: 'd1', text: 'Deckt Funke am Schloss', done: 'Zelle offen.',
      waves: waves(['trooper', 2500, 1500], ['charger', 1600, 1500], ['trooper', 2500, 700], ['brute', 1700, 1500], ['trooper', 1450, 1100]),
    },
    { kind: 'rescue', x: m(2100), z: m(530), r: m(55), text: 'Holt Nadel raus', done: '»Hat ja nur drei Jahre gedauert.« Nadel ist dabei.' },
    { kind: 'reach', x: m(250), z: m(200), r: m(95), text: 'Zur Extraktion', done: 'Shuttle landet in 20 Sekunden. Haltet durch!' },
    {
      kind: 'hold', x: m(250), z: m(200), r: m(170), seconds: 20, every: 3.2, text: 'Haltet die Landezone', done: 'Shuttle ist da!',
      waves: waves(['trooper', 900, 200], ['charger', 800, 700], ['trooper', 300, 900], ['brute', 1100, 400], ['trooper', 1000, 900], ['charger', 600, 1100]),
    },
  ],
};

export const MISSIONS: readonly MissionDef[] = [MISSION_1, MISSION_2, MISSION_3];

export interface Briefing {
  kicker: string;
  title: string;
  text: readonly string[];
}

export const BRIEFING = {
  kicker: 'Teil 2 · Einsatzbefehl',
  title: 'Verlorenes Signal',
  text: [
    'Vor drei Jahren endete der Feldzug auf Veyra mit einem überstürzten Rückzug. Kohorte Neun ließ KN-40 »Nadel« im Dschungel zurück. Status: vermisst.',
    'Heute fängt ein stillgelegter Kommandokanal ein Notsignal auf. Es sendet seinen Code.',
  ],
  /** Shown between missions: index i is the briefing for mission i (0 has none). */
  between: [
    null,
    {
      kicker: 'Mission 2 · Bunker Kessel-3',
      title: 'Ein Relais im Dreck',
      text: [
        'Das Signal kam nicht von Nadel, sondern von einem Relais. Jemand hat es dort versteckt, damit es gefunden wird. Die Spur führt in einen stillgelegten Bunker der eigenen Armee.',
        'Funke: »Wenn da drin Akten liegen, dann wussten sie es die ganze Zeit.«',
      ],
    },
    {
      kicker: 'Mission 3 · Lager Morrow',
      title: 'Er lebt',
      text: [
        'Die Daten sind eindeutig: KN-40 wurde lebend geborgen, umprogrammiert, abgeschrieben und an ein Gefangenenlager »verliehen«. Das Oberkommando hat ihn aufgegeben.',
        'Kessel: »Dann holen wir ihn uns eben selbst.«',
      ],
    },
  ] as ReadonlyArray<Briefing | null>,
  ending: {
    kicker: 'Ende von Teil 2',
    title: 'Protokoll Null',
    text: [
      'Nadel sitzt im Shuttle, abgemagert, grinsend. Dann flackert ein Befehl über jedes Helmdisplay: PROTOKOLL NULL – Einheit KN-40 als Deserteur eliminieren. Bestätigen.',
      'Wrack zieht den Kommandochip aus dem Helm und zerdrückt ihn. Einer nach dem anderen tun es ihm die anderen gleich. Kohorte Neun fliegt nicht nach Hause.',
    ],
  } as Briefing,
};
