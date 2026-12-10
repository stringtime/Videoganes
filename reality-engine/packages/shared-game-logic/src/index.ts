export * from './components.js';
export {
  stepCharacter,
  intentToWorldDirection,
  resolveCircleBox,
  separateCharacters,
  type MovementEnvironment,
} from './movement.js';
export { createCharacterMovementSystem, type MovementEnvironmentConfig } from './systems.js';
export {
  HealthC,
  DEFAULT_REGEN,
  applyDamage,
  createHealth,
  progressRevive,
  regenerate,
  type DamageResult,
  type Health,
  type RegenRules,
} from './combat.js';
export { hasLineOfSight, pointInBox, rayBox, raySphere, segmentHitsBoxXZ } from './geometry.js';
