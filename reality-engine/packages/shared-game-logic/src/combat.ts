import { defineComponent } from '@reality/engine-core';

/**
 * Health with a regenerating shield, as used by shooters:
 * damage drains the shield first, then hit points. At 0 hit points a
 * character is "down" (can be revived) instead of removed.
 */
export interface Health {
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  /** Seconds since the last damage. */
  sinceHit: number;
  down: boolean;
  /** Revive progress in seconds while down. */
  revive: number;
}

export interface RegenRules {
  /** Seconds without damage before the shield recharges. */
  shieldDelay: number;
  /** Shield points per second. */
  shieldRate: number;
  /** Seconds without damage before hit points slowly recover. */
  healDelay: number;
  healRate: number;
  /** Hit points never recover above this fraction of maxHp. */
  healCap: number;
}

export const DEFAULT_REGEN: Readonly<RegenRules> = Object.freeze({
  shieldDelay: 3,
  shieldRate: 28,
  healDelay: 6,
  healRate: 4,
  healCap: 0.5,
});

export const HealthC = defineComponent<Health>('Health');

export const createHealth = (maxHp: number, maxShield = 0): Health => ({
  hp: maxHp,
  maxHp,
  shield: maxShield,
  maxShield,
  sinceHit: Number.POSITIVE_INFINITY,
  down: false,
  revive: 0,
});

export interface DamageResult {
  /** Damage absorbed by the shield. */
  absorbed: number;
  /** Damage taken from hit points. */
  taken: number;
  /** True if this hit took the character down. */
  downed: boolean;
}

/** Apply damage. Characters that are already down take no further damage. */
export function applyDamage(health: Health, amount: number): DamageResult {
  if (health.down || amount <= 0) return { absorbed: 0, taken: 0, downed: false };
  health.sinceHit = 0;
  const absorbed = Math.min(health.shield, amount);
  health.shield -= absorbed;
  const taken = Math.min(health.hp, amount - absorbed);
  health.hp -= taken;
  const downed = health.hp <= 0;
  if (downed) {
    health.hp = 0;
    health.down = true;
    health.revive = 0;
  }
  return { absorbed, taken, downed };
}

/** Advance regeneration by `dt` seconds. Down characters do not regenerate. */
export function regenerate(health: Health, dt: number, rules: Readonly<RegenRules> = DEFAULT_REGEN): void {
  health.sinceHit += dt;
  if (health.down) return;
  if (health.sinceHit > rules.shieldDelay && health.shield < health.maxShield) {
    health.shield = Math.min(health.maxShield, health.shield + rules.shieldRate * dt);
  }
  const cap = health.maxHp * rules.healCap;
  if (health.sinceHit > rules.healDelay && health.hp < cap) {
    health.hp = Math.min(cap, health.hp + rules.healRate * dt);
  }
}

/**
 * Add revive progress to a downed character. Returns true when the revive
 * completes (the character stands up with `hpAfter` hit points and no shield).
 */
export function progressRevive(health: Health, dt: number, required: number, hpAfter: number): boolean {
  if (!health.down) return false;
  health.revive += dt;
  if (health.revive < required) return false;
  health.down = false;
  health.revive = 0;
  health.hp = Math.min(health.maxHp, hpAfter);
  health.shield = 0;
  health.sinceHit = 0;
  return true;
}
