import { WorldClock, createTransform, vec3, type Transform } from '@reality/engine-core';
import { DEFAULT_MOTOR, stepCharacter, type CharacterBody } from '@reality/shared-game-logic';
import { buildVillageNav, defaultVillagers } from '@reality/npc-intelligence';
import { CommandQueue, InputGate, intentFromCommand, type InputCommand } from '@reality/netcode';
import { PLAYER_RADIUS, VillagerSim, planTestWorld, separateAll, type TestWorldLayout } from '@reality/test-world';

export interface SimPlayer {
  readonly id: string;
  look: number;
  readonly transform: Transform;
  readonly body: CharacterBody;
  readonly queue: CommandQueue<InputCommand>;
  readonly gate: InputGate;
}

/** Players spawn on a small ring around the world origin, so two arrivals do not stand in each other. */
const SPAWN_RADIUS = 2;

/**
 * The authoritative world without networking: the same layout, movement
 * rules, villagers and clock as the single-player client. Every step it
 * applies each player's next commands (rate-limited), moves the villagers,
 * advances the clock and pushes overlapping characters apart.
 */
export class WorldSimulation {
  readonly layout: TestWorldLayout;
  readonly clock: WorldClock;
  readonly villagers: VillagerSim;
  readonly players = new Map<string, SimPlayer>();
  tick = 0;
  private spawnCount = 0;

  constructor(
    readonly seed: string,
    startHours: number,
    readonly dt: number,
  ) {
    this.layout = planTestWorld(seed);
    this.clock = new WorldClock({ startHours });
    const nav = buildVillageNav(this.layout.village);
    this.villagers = new VillagerSim(nav, defaultVillagers(nav, seed), this.clock.hours, this.layout.movement.groundHeight);
  }

  addPlayer(id: string, look: number): SimPlayer {
    const angle = this.spawnCount++ * 2.4; // golden-angle steps: arrivals spread around the ring
    const x = Math.sin(angle) * SPAWN_RADIUS;
    const z = Math.cos(angle) * SPAWN_RADIUS;
    const player: SimPlayer = {
      id,
      look,
      transform: createTransform(x, this.layout.movement.groundHeight(x, z), z, 0),
      body: { velocity: vec3(), radius: PLAYER_RADIUS, grounded: true },
      queue: new CommandQueue<InputCommand>(),
      gate: new InputGate(),
    };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: string): void {
    this.players.delete(id);
  }

  /** Queue a player's sanitized commands (see `sanitizeBatch`). */
  queueInputs(id: string, commands: readonly InputCommand[]): void {
    this.players.get(id)?.queue.push(commands);
  }

  step(): void {
    const { dt } = this;
    const env = this.layout.movement;
    this.tick++;
    this.clock.advance(dt);
    this.villagers.step(this.clock.hours, env, dt);
    for (const player of this.players.values()) {
      player.gate.tick();
      while (player.queue.length > 0 && player.gate.take()) {
        const command = player.queue.next()!;
        stepCharacter(player.transform, player.body, DEFAULT_MOTOR, intentFromCommand(command), env, dt);
      }
    }
    separateAll([
      ...[...this.players.values()].map((p) => ({ p: p.transform.position, r: p.body.radius })),
      ...this.villagers.bodies(),
    ]);
  }
}
