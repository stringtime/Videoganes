import { Random } from '@reality/engine-core';
import { scheduleIndexAt, validateSchedule, type Schedule, type ScheduleEntry } from './schedule.js';
import type { NpcPlace, VillageNav } from './villageNav.js';

export interface NpcProfile {
  readonly id: string;
  readonly name: string;
  /** Occupation, German ("Bäckerin"). */
  readonly role: string;
  /** Seed of the Character DNA (look). */
  readonly dnaSeed: string;
  readonly schedule: Schedule;
}

/** inside: in a house (not visible); walking: on the way to the current place; idle: at the place. */
export type NpcState = 'inside' | 'walking' | 'idle';

/** What the brain wants this step; the movement rules do the rest (collisions, ground, turning). */
export interface NpcSteering {
  /** Desired direction on the XZ plane, length 0 … 1 (shorter = slower). */
  moveX: number;
  moveZ: number;
  /** Heading to turn to while standing (engine yaw: 0 = +Z, positive toward +X), or null. */
  faceYaw: number | null;
  visible: boolean;
}

interface Point {
  x: number;
  z: number;
}

/** Waypoint reached within this distance (m); the last one of a route more precisely. */
const WAYPOINT_RADIUS = 0.35;
const ARRIVE_RADIUS = 0.15;
/** Slow down within this distance of the final spot (m). */
const SLOW_RADIUS = 0.8;
/** Skip a waypoint that has not come closer for this long (s): someone stands in the way. */
const STUCK_TIME = 5;
/** Idle NPCs shift their weight to a nearby point now and then, within this radius (m), at this fraction of the walk speed. */
const WANDER_RADIUS = 0.7;
const WANDER_SPEED = 0.5;

/**
 * Daily routine of one NPC as a small state machine: the schedule says
 * where to be at the current hour; on a change the brain plans a path
 * through the waypoint graph and walks it, goes inside at an indoor place,
 * and otherwise stands at its own spot of the place, turning to the place's
 * focus and stepping about a little. Deterministic for a profile; no AI
 * calls (runs in the fixed simulation step).
 */
export class NpcBrain {
  state: NpcState = 'idle';
  /** Index of the active schedule entry. */
  entryIndex = -1;
  /** Place the NPC is at or walking to. */
  place: NpcPlace;
  private readonly rng: Random;
  private route: Point[] = [];
  private routeNodes: number[] = [];
  private routeIndex = 0;
  private bestDistance = Infinity;
  private stuckTime = 0;
  private idleTimer = 0;
  private wanderTarget: Point | null = null;

  constructor(
    readonly profile: NpcProfile,
    private readonly nav: VillageNav,
  ) {
    validateSchedule(profile.schedule);
    for (const e of profile.schedule) {
      if (!nav.places.has(e.place)) throw new RangeError(`${profile.name}: unknown place ${e.place}`);
    }
    this.rng = new Random(`npc:${profile.id}`);
    this.place = nav.places.get(profile.schedule[0]!.place)!;
  }

  get entry(): ScheduleEntry {
    return this.profile.schedule[Math.max(0, this.entryIndex)]!;
  }

  get visible(): boolean {
    return this.state !== 'inside';
  }

  /** Remaining waypoints of the current walk (for tests and debugging). */
  get remainingRoute(): readonly Point[] {
    return this.state === 'walking' ? this.route.slice(this.routeIndex) : [];
  }

  /** This NPC's own spot at a place: spread around the place's spot, out of its keep-out circle. Fixed per NPC and place. */
  spotAt(place: NpcPlace): Point {
    const rng = new Random(`npc:${this.profile.id}:${place.id}`);
    const angle = rng.range(0, Math.PI * 2);
    const r = place.spread * Math.sqrt(rng.next());
    return keepOut({ x: place.x + Math.cos(angle) * r, z: place.z + Math.sin(angle) * r }, place);
  }

  /** Puts the NPC where its schedule says at `hours`, without walking (start, time jumps). Returns the position. */
  spawn(hours: number): Point & { visible: boolean } {
    this.entryIndex = scheduleIndexAt(this.profile.schedule, hours);
    this.place = this.nav.places.get(this.entry.place)!;
    this.state = this.place.indoor ? 'inside' : 'idle';
    this.route = [];
    this.routeNodes = [];
    this.wanderTarget = null;
    this.idleTimer = this.rng.range(1, 4);
    const spot = this.place.indoor ? { x: this.place.x, z: this.place.z } : this.spotAt(this.place);
    return { ...spot, visible: this.visible };
  }

  /** One simulation step at world time `hours`, standing at (x, z). */
  update(hours: number, x: number, z: number, dt: number): NpcSteering {
    const index = scheduleIndexAt(this.profile.schedule, hours);
    if (index !== this.entryIndex) {
      this.entryIndex = index;
      this.goTo(this.nav.places.get(this.entry.place)!);
    }
    switch (this.state) {
      case 'inside':
        return { moveX: 0, moveZ: 0, faceYaw: null, visible: false };
      case 'walking':
        return this.walk(x, z, dt);
      case 'idle':
        return this.idle(x, z, dt);
    }
  }

  private goTo(target: NpcPlace): void {
    if (target.id === this.place.id && this.state !== 'walking') return;
    // Start from the node the NPC is at or heading to.
    const start =
      this.state === 'walking' && this.routeIndex < this.routeNodes.length ? this.routeNodes[this.routeIndex]! : this.place.node;
    const nodes = this.nav.graph.path(start, target.node);
    if (!nodes) return; // unreachable: stay where it is
    this.place = target;
    this.routeNodes = nodes;
    const final = target.indoor ? { x: target.x, z: target.z } : this.spotAt(target);
    this.route = [...nodes.map((id) => this.nav.graph.node(id)), final].map((p) => ({ x: p.x, z: p.z }));
    this.routeIndex = 0;
    this.bestDistance = Infinity;
    this.stuckTime = 0;
    this.wanderTarget = null;
    this.state = 'walking';
  }

  private walk(x: number, z: number, dt: number): NpcSteering {
    for (;;) {
      const target = this.route[this.routeIndex];
      if (!target) return this.arrive();
      const last = this.routeIndex === this.route.length - 1;
      const d = Math.hypot(target.x - x, target.z - z);
      if (d < (last ? ARRIVE_RADIUS : WAYPOINT_RADIUS)) {
        this.nextWaypoint();
        continue;
      }
      if (d < this.bestDistance - 0.05) {
        this.bestDistance = d;
        this.stuckTime = 0;
      } else if ((this.stuckTime += dt) > STUCK_TIME) {
        this.nextWaypoint();
        continue;
      }
      const speed = last ? Math.min(1, Math.max(0.3, d / SLOW_RADIUS)) : 1;
      return { moveX: ((target.x - x) / d) * speed, moveZ: ((target.z - z) / d) * speed, faceYaw: null, visible: true };
    }
  }

  private nextWaypoint(): void {
    this.routeIndex++;
    this.bestDistance = Infinity;
    this.stuckTime = 0;
  }

  private arrive(): NpcSteering {
    this.route = [];
    this.routeNodes = [];
    if (this.place.indoor) {
      this.state = 'inside';
      return { moveX: 0, moveZ: 0, faceYaw: null, visible: false };
    }
    this.state = 'idle';
    this.idleTimer = this.rng.range(3, 8);
    return { moveX: 0, moveZ: 0, faceYaw: null, visible: true };
  }

  private idle(x: number, z: number, dt: number): NpcSteering {
    if (this.wanderTarget) {
      const d = Math.hypot(this.wanderTarget.x - x, this.wanderTarget.z - z);
      if (d > ARRIVE_RADIUS && (this.idleTimer -= dt) > 0) {
        const s = WANDER_SPEED * Math.min(1, Math.max(0.4, d / SLOW_RADIUS));
        return { moveX: ((this.wanderTarget.x - x) / d) * s, moveZ: ((this.wanderTarget.z - z) / d) * s, faceYaw: null, visible: true };
      }
      this.wanderTarget = null;
      this.idleTimer = this.rng.range(4, 10);
    } else if ((this.idleTimer -= dt) <= 0) {
      if (this.rng.chance(0.6)) {
        const spot = this.spotAt(this.place);
        const angle = this.rng.range(0, Math.PI * 2);
        const r = WANDER_RADIUS * Math.sqrt(this.rng.next());
        this.wanderTarget = keepOut({ x: spot.x + Math.cos(angle) * r, z: spot.z + Math.sin(angle) * r }, this.place);
        this.idleTimer = 4; // give up after this long
      } else {
        this.idleTimer = this.rng.range(4, 10);
      }
    }
    const face = this.place.face;
    return { moveX: 0, moveZ: 0, faceYaw: face ? Math.atan2(face.x - x, face.z - z) : null, visible: true };
  }
}

function keepOut(p: Point, place: NpcPlace): Point {
  const k = place.keepOut;
  if (!k) return p;
  const dx = p.x - k.x;
  const dz = p.z - k.z;
  const d = Math.hypot(dx, dz);
  if (d >= k.r) return p;
  if (d < 1e-6) return { x: k.x + k.r, z: k.z };
  return { x: k.x + (dx / d) * k.r, z: k.z + (dz / d) * k.r };
}
