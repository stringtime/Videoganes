import { ActionMap, type Entity, type System } from '@reality/engine-core';
import { MoveIntentC } from '@reality/shared-game-logic';

export const PLAYER_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight', 'TouchRun'],
  jump: ['Space', 'TouchJump'],
} as const;

export type PlayerAction = keyof typeof PLAYER_BINDINGS;

/** Analog controls written by the on-screen touch stick. */
export const TOUCH_STICK_X = 'TouchStickX';
export const TOUCH_STICK_Y = 'TouchStickY';

export const createPlayerActions = (): ActionMap<PlayerAction> => new ActionMap(PLAYER_BINDINGS);

/**
 * Fixed system: translates the local player's input into a MoveIntent.
 * In multiplayer this intent is what gets sent to the authoritative server.
 */
export function createPlayerInputSystem(
  actions: ActionMap<PlayerAction>,
  player: Entity,
  cameraYaw: () => number,
): System {
  return {
    name: 'player-input',
    update: ({ world }) => {
      const intent = world.get(player, MoveIntentC);
      if (!intent) return;
      intent.moveX = actions.axis('left', 'right', TOUCH_STICK_X);
      intent.moveZ = actions.axis('back', 'forward', TOUCH_STICK_Y);
      intent.run = actions.isActive('run');
      if (actions.wasTriggered('jump')) intent.jump = true;
      intent.referenceYaw = cameraYaw();
      actions.endFrame();
    },
  };
}
