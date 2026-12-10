import { describe, expect, it } from 'vitest';
import { generateTerrain } from '@reality/terrain-engine';
import { houseBounds, planVillage, type VillagePlan } from '@reality/world-engine';
import {
  NavGraph,
  NpcBrain,
  buildVillageNav,
  defaultVillagers,
  scheduleIndexAt,
  validateSchedule,
  type NpcProfile,
  type VillageNav,
} from '../src/index.js';

const center = { x: 0, z: 70 };
const radius = 30;
const terrain = generateTerrain({ seed: 'npc-test', flatZones: [{ ...center, radius, blend: 14 }] });
const plan = (seed: string): VillagePlan => planVillage(terrain, { seed, center, radius });
const SEEDS = ['reality-test-world', 'a', 'b', 'c', 'npc-test'];

/** Distance from (x, z) to segment a–b on the XZ plane. */
function segmentPointDistance(a: { x: number; z: number }, b: { x: number; z: number }, x: number, z: number): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
}

/** Distance from a point to an axis-aligned box on the XZ plane (0 inside). */
function boxDistance(b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number): number {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  return Math.hypot(dx, dz);
}

/** Smallest clearance of segment a–b to box b (sampled, 5 cm steps). */
function segmentBoxClearance(a: { x: number; z: number }, b: { x: number; z: number }, box: Parameters<typeof boxDistance>[0]): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
  let min = Infinity;
  for (let i = 0; i <= n; i++) min = Math.min(min, boxDistance(box, a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n));
  return min;
}

/** Clearance an NPC (radius 0.35 m) needs from walls and the well. */
const CLEARANCE = 0.4;

describe('NavGraph', () => {
  it('finds the shortest path, the nearest node and reports unreachable goals', () => {
    const g = new NavGraph();
    const a = g.addNode(0, 0);
    const b = g.addNode(10, 0);
    const c = g.addNode(10, 10);
    const d = g.addNode(0, 10);
    const lone = g.addNode(50, 50);
    g.connect(a, b);
    g.connect(b, c);
    g.connect(a, d);
    g.connect(d, c);
    g.connect(a, c); // diagonal is shorter
    expect(g.path(a, c)).toEqual([a, c]);
    expect(g.path(b, d)).toHaveLength(3);
    expect(g.path(a, lone)).toBeNull();
    expect(g.nearest(9, 1)).toBe(b);
    expect(g.edgeCount).toBe(5);
  });
});

describe('village navigation', () => {
  it('connects every place with every other one', () => {
    for (const seed of SEEDS) {
      const nav = buildVillageNav(plan(seed));
      const ids = [...nav.places.values()].map((p) => p.node);
      for (const to of ids) expect(nav.graph.path(ids[0]!, to)).not.toBeNull();
      expect(nav.homes).toHaveLength(plan(seed).houses.length);
    }
  });

  it('keeps every edge and every place-to-node hop clear of houses and the well', () => {
    for (const seed of SEEDS) {
      const p = plan(seed);
      const nav = buildVillageNav(p);
      const boxes = p.houses.map(houseBounds);
      const segments: [{ x: number; z: number }, { x: number; z: number }][] = [];
      for (const n of nav.graph.nodes) for (const m of nav.graph.neighbors(n.id)) if (m > n.id) segments.push([n, nav.graph.node(m)]);
      for (const place of nav.places.values()) segments.push([place, nav.graph.node(place.node)]);
      for (const [a, b] of segments) {
        for (const box of boxes) expect(segmentBoxClearance(a, b, box)).toBeGreaterThan(CLEARANCE);
        expect(segmentPointDistance(a, b, p.well.x, p.well.z)).toBeGreaterThan(p.well.radius + CLEARANCE);
      }
    }
  });
});

describe('schedules', () => {
  const schedule = [
    { from: 6, place: 'a', activity: 'x' },
    { from: 12, place: 'b', activity: 'y' },
    { from: 22, place: 'c', activity: 'z' },
  ];
  it('picks the active entry, the last one carrying over midnight', () => {
    expect(scheduleIndexAt(schedule, 7)).toBe(0);
    expect(scheduleIndexAt(schedule, 12)).toBe(1);
    expect(scheduleIndexAt(schedule, 23.5)).toBe(2);
    expect(scheduleIndexAt(schedule, 3)).toBe(2);
    expect(scheduleIndexAt(schedule, 27)).toBe(2);
  });
  it('rejects empty, unsorted and out-of-range schedules', () => {
    expect(() => validateSchedule([])).toThrow();
    expect(() => validateSchedule([schedule[1]!, schedule[0]!])).toThrow();
    expect(() => validateSchedule([{ from: 24, place: 'a', activity: 'x' }])).toThrow();
    expect(() => validateSchedule(schedule)).not.toThrow();
  });
});

/** World clock: one game day = 24 real minutes. */
const HOURS_PER_SECOND = 24 / (24 * 60);
const WALK_SPEED = 1.5;

interface Trace {
  /** Per schedule change: hours until the NPC was at the place (inside or standing there). */
  arrivals: { entry: number; hours: number | null }[];
  minHouseClearance: number;
  minWellClearance: number;
  states: Set<string>;
  final: { x: number; z: number };
}

/** Runs one NPC through `days` game days with an ideal mover (no collisions), from `startHours`. */
function simulate(nav: VillageNav, p: VillagePlan, profile: NpcProfile, startHours: number, days = 1, dt = 0.1): Trace {
  const brain = new NpcBrain(profile, nav);
  const boxes = p.houses.map(houseBounds);
  let hours = startHours;
  let pos = brain.spawn(hours);
  const trace: Trace = { arrivals: [], minHouseClearance: Infinity, minWellClearance: Infinity, states: new Set(), final: pos };
  let pending: { entry: number; since: number } | null = null;
  const end = startHours + days * 24;
  while (hours < end) {
    const before = brain.entryIndex;
    const s = brain.update(hours, pos.x, pos.z, dt);
    if (brain.entryIndex !== before) {
      if (pending) trace.arrivals.push({ entry: pending.entry, hours: null });
      pending = { entry: brain.entryIndex, since: hours };
    }
    pos = { x: pos.x + s.moveX * WALK_SPEED * dt, z: pos.z + s.moveZ * WALK_SPEED * dt, visible: s.visible };
    trace.states.add(brain.state);
    if (pending && brain.state !== 'walking') {
      trace.arrivals.push({ entry: pending.entry, hours: hours - pending.since });
      pending = null;
    }
    if (s.visible) {
      for (const b of boxes) trace.minHouseClearance = Math.min(trace.minHouseClearance, boxDistance(b, pos.x, pos.z));
      trace.minWellClearance = Math.min(trace.minWellClearance, Math.hypot(pos.x - p.well.x, pos.z - p.well.z) - p.well.radius);
    }
    hours += dt * HOURS_PER_SECOND;
  }
  trace.final = pos;
  return trace;
}

describe('villagers', () => {
  it('are five with distinct homes, valid schedules and known places', () => {
    for (const seed of SEEDS) {
      const nav = buildVillageNav(plan(seed));
      const villagers = defaultVillagers(nav, seed);
      expect(villagers).toHaveLength(5);
      expect(new Set(villagers.map((v) => v.id)).size).toBe(5);
      const homes = villagers.map((v) => v.schedule[0]!.place);
      expect(new Set(homes).size).toBe(5);
      for (const v of villagers) expect(() => new NpcBrain(v, nav)).not.toThrow();
    }
  });

  it('walk their whole day: arrive in time, go inside indoors, never through a house or the well', () => {
    for (const seed of ['reality-test-world', 'a']) {
      const p = plan(seed);
      const nav = buildVillageNav(p);
      for (const v of defaultVillagers(nav, seed)) {
        const t = simulate(nav, p, v, 0, 1);
        expect(t.states).toEqual(new Set(['inside', 'walking', 'idle']));
        // Every place change of the day was reached, within 1.5 game hours (≈ 135 m of walking).
        const changes = v.schedule.filter((e, i) => i > 0 && e.place !== v.schedule[i - 1]!.place).length;
        const reached = t.arrivals.filter((a) => a.hours !== null);
        expect(reached.length).toBeGreaterThanOrEqual(changes);
        for (const a of reached) expect(a.hours!).toBeLessThan(1.5);
        expect(t.minHouseClearance).toBeGreaterThan(0.35);
        expect(t.minWellClearance).toBeGreaterThan(0.35);
      }
    }
  });

  it('is at its scheduled place after spawning at any hour, and deterministic', () => {
    const p = plan('reality-test-world');
    const nav = buildVillageNav(p);
    const [greta] = defaultVillagers(nav, 'reality-test-world');
    const brain = new NpcBrain(greta!, nav);
    expect(brain.spawn(3)).toMatchObject({ visible: false });
    expect(brain.state).toBe('inside');
    const atMarket = brain.spawn(9);
    expect(brain.state).toBe('idle');
    const market = nav.places.get('market')!;
    expect(Math.hypot(atMarket.x - market.x, atMarket.z - market.z)).toBeLessThanOrEqual(market.spread + 1e-9);
    const a = simulate(nav, p, greta!, 6.5, 0.25);
    const b = simulate(nav, p, greta!, 6.5, 0.25);
    expect(a.final).toEqual(b.final);
    expect(a.arrivals).toEqual(b.arrivals);
  });

  it('re-plans from where it is when the schedule changes mid-walk', () => {
    const p = plan('reality-test-world');
    const nav = buildVillageNav(p);
    const profile: NpcProfile = {
      id: 'test',
      name: 'Test',
      role: 'Testerin',
      dnaSeed: 'x',
      schedule: [
        { from: 0, place: 'end:north', activity: 'a' },
        { from: 10, place: 'end:south', activity: 'b' },
        { from: 10.05, place: 'end:north', activity: 'c' },
      ],
    };
    const brain = new NpcBrain(profile, nav);
    let pos = brain.spawn(9.99);
    let hours = 9.99;
    for (let i = 0; i < 3000; i++) {
      const s = brain.update(hours, pos.x, pos.z, 0.1);
      pos = { ...pos, x: pos.x + s.moveX * WALK_SPEED * 0.1, z: pos.z + s.moveZ * WALK_SPEED * 0.1 };
      hours += 0.1 * HOURS_PER_SECOND;
    }
    // Turned back after 3 game minutes (~4.5 m south) and is standing at the north end again.
    const north = nav.places.get('end:north')!;
    expect(brain.state).toBe('idle');
    expect(Math.hypot(pos.x - north.x, pos.z - north.z)).toBeLessThan(north.spread + 0.8);
  });
});
