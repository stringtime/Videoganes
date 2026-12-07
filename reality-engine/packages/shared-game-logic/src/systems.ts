import { TransformC, type System } from '@reality/engine-core';
import { CharacterBodyC, CharacterMotorC, MoveIntentC, StaticBoxC } from './components.js';
import { stepCharacter, type MovementEnvironment } from './movement.js';

export type MovementEnvironmentConfig = Omit<MovementEnvironment, 'obstacles'>;

/**
 * Moves every entity that has Transform + CharacterBody + CharacterMotor + MoveIntent.
 * Register after the transform snapshot system.
 */
export function createCharacterMovementSystem(config: MovementEnvironmentConfig): System {
  return {
    name: 'character-movement',
    update: ({ world, dt }) => {
      const obstacles = world.query(StaticBoxC).map(([, box]) => box);
      const env: MovementEnvironment = { ...config, obstacles };
      for (const [, transform, body, motor, intent] of world.query(
        TransformC,
        CharacterBodyC,
        CharacterMotorC,
        MoveIntentC,
      )) {
        stepCharacter(transform, body, motor, intent, env, dt);
        // A jump request is consumed by the step that saw it.
        intent.jump = false;
      }
    },
  };
}
