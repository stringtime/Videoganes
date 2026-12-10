import { schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Replicated state of the world room. Colyseus sends only the fields that
 * changed, binary-encoded, at the patch rate; clients decode it without
 * these definitions (reflection).
 *
 * Players use float64: the owner re-applies its unacknowledged inputs on
 * top of exactly these values (reconciliation), so rounding would show up
 * as tiny corrections. Villagers only need to look right: float32.
 */
export const PlayerState = schema(
  {
    x: t.float64(),
    y: t.float64(),
    z: t.float64(),
    yaw: t.float64(),
    vx: t.float64(),
    vy: t.float64(),
    vz: t.float64(),
    grounded: t.boolean(),
    /** Seq of the owner's last applied input command. */
    ack: t.uint32(),
    look: t.uint32(),
    /** False while the owner's connection is dropped and the seat is held for a reconnect. */
    connected: t.boolean(),
  },
  'PlayerState',
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const NpcState = schema(
  {
    id: t.string(),
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    yaw: t.float32(),
    /** Horizontal and vertical speed and ground contact drive the walk animation. */
    speed: t.float32(),
    vy: t.float32(),
    grounded: t.boolean(),
    visible: t.boolean(),
    /** inside | walking | idle */
    state: t.string(),
    activity: t.string(),
    place: t.string(),
  },
  'NpcState',
);
export type NpcState = SchemaType<typeof NpcState>;

export const WorldState = schema(
  {
    /** World seed: clients build the same layout from it. */
    seed: t.string(),
    /** Simulation step counter; server time = tick / TICK_RATE. */
    tick: t.uint32(),
    hours: t.float64(),
    timeScale: t.float32(),
    players: t.map(PlayerState),
    npcs: t.array(NpcState),
  },
  'WorldState',
);
export type WorldState = SchemaType<typeof WorldState>;
