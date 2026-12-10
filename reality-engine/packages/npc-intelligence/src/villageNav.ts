import type { Facing, VillagePlan } from '@reality/world-engine';
import { NavGraph } from './navGraph.js';

/** A place an NPC can be at: a spot on the ground, reached through a graph node. */
export interface NpcPlace {
  readonly id: string;
  /** German description of the place, for labels ("am Brunnen"). */
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Graph node the spot is reached from (straight, obstacle-free hop). */
  readonly node: number;
  /** Indoors: an NPC that arrives goes inside and is not visible. */
  readonly indoor: boolean;
  /** NPCs spread over a disc of this radius around the spot (each its own fixed spot). */
  readonly spread: number;
  /** Point an idle NPC turns toward. */
  readonly face: { x: number; z: number } | null;
  /** Circle NPC spots must stay out of (e.g. the well). */
  readonly keepOut: { x: number; z: number; r: number } | null;
}

export type StreetArm = 'north' | 'east' | 'south' | 'west';

export interface VillageNav {
  readonly graph: NavGraph;
  readonly places: ReadonlyMap<string, NpcPlace>;
  /** Place id of the front door (`home:i`) per house index of the plan. */
  readonly homes: readonly string[];
}

const FACING: Readonly<Record<Facing, { x: number; z: number }>> = {
  north: { x: 0, z: 1 },
  east: { x: 1, z: 0 },
  south: { x: 0, z: -1 },
  west: { x: -1, z: 0 },
};

const ARMS: readonly { name: StreetArm; dx: number; dz: number }[] = [
  { name: 'north', dx: 0, dz: 1 },
  { name: 'east', dx: 1, dz: 0 },
  { name: 'south', dx: 0, dz: -1 },
  { name: 'west', dx: -1, dz: 0 },
];

/** Distance of a street node from the street's center line, toward the house it serves (m). */
const LANE_OFFSET = 1;

/**
 * Places and the waypoint graph of a planned village. Edges run on the
 * streets and the plaza only (houses stand beside the streets, the well in
 * the middle of the plaza is passed around its corners), so walking straight
 * along any edge never hits a house or the well.
 *
 * Places: `home:i` (inside house i, through its door), `front:i` (in front of
 * house i, e.g. a workshop), `well`, `market`, `plaza`, `end:<arm>` (end of a
 * street at the edge of the village).
 */
export function buildVillageNav(plan: VillagePlan): VillageNav {
  const graph = new NavGraph();
  const places = new Map<string, NpcPlace>();
  const c = plan.center;
  const half = plan.plazaSize / 2;
  const inset = half - 1.5;

  // Plaza: a ring through its four corners (around the well).
  const corner = (sx: number, sz: number): number => graph.addNode(c.x + sx * inset, c.z + sz * inset);
  const ne = corner(1, 1);
  const se = corner(1, -1);
  const sw = corner(-1, -1);
  const nw = corner(-1, 1);
  graph.connect(ne, se);
  graph.connect(se, sw);
  graph.connect(sw, nw);
  graph.connect(nw, ne);
  const cornersOf: Record<StreetArm, [number, number]> = { north: [nw, ne], east: [ne, se], south: [se, sw], west: [sw, nw] };

  // Streets: one node per house (in front of its lot), chained from the plaza to the end of the arm.
  const homes: string[] = [];
  const armNodes = new Map<StreetArm, { along: number; node: number }[]>();
  for (const arm of ARMS) armNodes.set(arm.name, []);
  plan.houses.forEach((house, i) => {
    const n = FACING[house.facing];
    const door = { x: house.x + n.x * (house.depth / 2), z: house.z + n.z * (house.depth / 2) };
    // The arm the door faces: the house's direction from the center, along a street.
    const rel = { x: house.x - c.x, z: house.z - c.z };
    const arm = ARMS.reduce((best, a) => (rel.x * a.dx + rel.z * a.dz > rel.x * best.dx + rel.z * best.dz ? a : best));
    const along = (door.x - c.x) * arm.dx + (door.z - c.z) * arm.dz;
    // The house side of the street is opposite to the door's outward normal.
    const lane = { x: c.x + arm.dx * along - n.x * LANE_OFFSET, z: c.z + arm.dz * along - n.z * LANE_OFFSET };
    const street = graph.addNode(lane.x, lane.z);
    armNodes.get(arm.name)!.push({ along, node: street });
    const doorNode = graph.addNode(door.x + n.x * 0.6, door.z + n.z * 0.6);
    graph.connect(doorNode, street);
    const home = `home:${i}`;
    homes.push(home);
    places.set(home, {
      id: home,
      label: 'zu Hause',
      x: door.x + n.x * 0.6,
      z: door.z + n.z * 0.6,
      node: doorNode,
      indoor: true,
      spread: 0,
      face: { x: door.x, z: door.z },
      keepOut: null,
    });
    // In front of the house, a little to the side of the door.
    const side = { x: -n.z, z: n.x };
    places.set(`front:${i}`, {
      id: `front:${i}`,
      label: 'vor dem Haus',
      x: door.x + n.x * 2.2 + side.x * 1.6,
      z: door.z + n.z * 2.2 + side.z * 1.6,
      node: doorNode,
      indoor: false,
      spread: 0.6,
      face: { x: door.x + side.x * 1.6, z: door.z + side.z * 1.6 },
      keepOut: null,
    });
  });

  for (const arm of ARMS) {
    const entry = graph.addNode(c.x + arm.dx * half, c.z + arm.dz * half);
    for (const k of cornersOf[arm.name]) graph.connect(entry, k);
    const nodes = armNodes.get(arm.name)!.sort((a, b) => a.along - b.along);
    let previous = entry;
    for (const { node } of nodes) {
      graph.connect(previous, node);
      previous = node;
    }
    const endAlong = plan.radius - 1;
    const end = graph.addNode(c.x + arm.dx * endAlong, c.z + arm.dz * endAlong);
    graph.connect(previous, end);
    places.set(`end:${arm.name}`, {
      id: `end:${arm.name}`,
      label: `am ${({ north: 'nördlichen', east: 'östlichen', south: 'südlichen', west: 'westlichen' } as const)[arm.name]} Dorfrand`,
      x: c.x + arm.dx * endAlong,
      z: c.z + arm.dz * endAlong,
      node: end,
      indoor: false,
      spread: 1.5,
      face: { x: c.x + arm.dx * (endAlong + 10), z: c.z + arm.dz * (endAlong + 10) },
      keepOut: null,
    });
  }

  // Plaza places: the well (spots around it), the market corner, the plaza itself.
  const w = plan.well;
  const wellSpot = w.radius + 0.9;
  places.set('well', {
    id: 'well',
    label: 'am Brunnen',
    x: w.x + wellSpot * Math.SQRT1_2,
    z: w.z + wellSpot * Math.SQRT1_2,
    node: ne,
    indoor: false,
    spread: 1.4,
    face: { x: w.x, z: w.z },
    keepOut: { x: w.x, z: w.z, r: w.radius + 0.5 },
  });
  places.set('market', {
    id: 'market',
    label: 'am Markt',
    x: c.x - inset + 0.8,
    z: c.z - inset + 0.8,
    node: sw,
    indoor: false,
    spread: 1,
    face: { x: c.x, z: c.z },
    keepOut: { x: w.x, z: w.z, r: w.radius + 0.5 },
  });
  places.set('plaza', {
    id: 'plaza',
    label: 'auf dem Dorfplatz',
    x: c.x - inset + 0.8,
    z: c.z + inset - 0.8,
    node: nw,
    indoor: false,
    spread: 1.5,
    face: { x: c.x, z: c.z },
    keepOut: { x: w.x, z: w.z, r: w.radius + 0.5 },
  });

  return { graph, places, homes };
}
