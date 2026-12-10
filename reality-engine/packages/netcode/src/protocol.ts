import type { MoveIntent } from '@reality/shared-game-logic';

/** Name of the room every player joins. */
export const WORLD_ROOM = 'world';
/** Simulation rate of server and client (Hz): one input command per step. */
export const TICK_RATE = 60;
/** How often the server sends state patches (ms). */
export const PATCH_INTERVAL_MS = 50;
/** Remote characters are drawn this far in the past (s): two patch intervals, so one late patch does not stall them. */
export const INTERPOLATION_DELAY = 0.1;
/** Most input commands one batch may carry (½ s at 60 Hz). */
export const MAX_INPUT_BATCH = 30;
/** Seconds a dropped client may take to reconnect to its character. */
export const RECONNECT_SECONDS = 30;

/** Client → server message types. */
export const ClientMessage = {
  /** `InputCommand[]` in ascending `seq`. */
  inputs: 'inputs',
  /** `number`: new time scale of the world clock (0 … MAX_TIME_SCALE). */
  timeScale: 'timeScale',
  /** `number`: new look (Character DNA seed number) of the sender's character. */
  look: 'look',
} as const;

/** The highest time scale a client may request (the client's fastest step: one game hour per 0.2 s). */
export const MAX_TIME_SCALE = 300;
/** Highest look number (as in the client's ?look=). */
export const MAX_LOOK = 999_999;

/** One fixed step of a player's input, numbered. Applied exactly once, in `seq` order. */
export interface InputCommand {
  /** 1, 2, 3, … per player; the server acknowledges the last one it applied. */
  seq: number;
  moveX: number;
  moveZ: number;
  run: boolean;
  jump: boolean;
  /** Camera yaw the move axes refer to. */
  yaw: number;
}

export function commandFromIntent(seq: number, intent: Readonly<MoveIntent>): InputCommand {
  return { seq, moveX: intent.moveX, moveZ: intent.moveZ, run: intent.run, jump: intent.jump, yaw: intent.referenceYaw };
}

export function intentFromCommand(command: Readonly<InputCommand>): MoveIntent {
  return { moveX: command.moveX, moveZ: command.moveZ, run: command.run, jump: command.jump, referenceYaw: command.yaw };
}

const clampUnit = (v: number): number => Math.min(1, Math.max(-1, v));

/**
 * A command from the network as the simulation may use it, or null if it
 * is malformed. Move axes are clamped to −1 … 1 (the movement rules
 * normalize longer vectors anyway); yaw is wrapped to (−π, π].
 */
export function sanitizeCommand(value: unknown): InputCommand | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const { seq, moveX, moveZ, run, jump, yaw } = v;
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) return null;
  if (typeof moveX !== 'number' || !Number.isFinite(moveX)) return null;
  if (typeof moveZ !== 'number' || !Number.isFinite(moveZ)) return null;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return null;
  if (typeof run !== 'boolean' || typeof jump !== 'boolean') return null;
  return { seq, moveX: clampUnit(moveX), moveZ: clampUnit(moveZ), run, jump, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) };
}

/**
 * The commands of an `inputs` message that are new: well-formed, with
 * `seq` above `lastSeq`, ascending, at most MAX_INPUT_BATCH. Anything else
 * in the batch is dropped.
 */
export function sanitizeBatch(value: unknown, lastSeq: number): InputCommand[] {
  if (!Array.isArray(value)) return [];
  const out: InputCommand[] = [];
  let last = lastSeq;
  for (const item of value.slice(0, MAX_INPUT_BATCH)) {
    const command = sanitizeCommand(item);
    if (!command || command.seq <= last) continue;
    out.push(command);
    last = command.seq;
  }
  return out;
}
