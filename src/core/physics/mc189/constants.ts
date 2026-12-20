import source from '../../../../docs/mc189-physics/mc189_constants.json';
import projectiles from '../../../../docs/mc189-physics/mc189_projectiles_constants.json';
import extended from '../../../../docs/mc189-physics/mc189_extended_constants.json';

type Entry = { value: number; javaType: string; source: string };

// Widen Java floats only after rounding, including constants later used in doubles.
function bind<T extends Record<string, Entry>>(entries: T) {
  const values = {} as Record<keyof T, number>;
  for (const key in entries) {
    const { value, javaType, source } = entries[key];
    if (!source || !Number.isFinite(value) || !['float', 'double', 'int'].includes(javaType)
      || (javaType === 'int' && !Number.isInteger(value))) {
      throw new TypeError('Invalid MC 1.8.9 constant: ' + key);
    }
    values[key] = javaType === 'float' ? Math.fround(value) : value;
  }
  return Object.freeze(values);
}

export const TICK = bind(source.tick);
export const TICK_MS = 1000 / TICK.ticksPerSecond;
export const HITBOX = bind(source.hitbox);
export const CAMERA = bind(source.camera);
export const MOVEMENT = bind(source.movement);
export const EDGE = bind(source.sneakEdge);
export const PLACEMENT = bind(source.placement);
export const COMBAT = bind(source.combat);
export const W_TAP = bind(source.wTap);
export const THROWABLE = bind(projectiles.throwables);
export const SNOWBALL = bind(projectiles.snowball);
export const ENDER_PEARL = bind(projectiles.enderPearl);
export const BOW = bind(projectiles.bow);
export const ARROW = bind(projectiles.arrow);
export const FIREBALL = bind(projectiles.fireball);
export const EXPLOSION = bind(projectiles.explosion);
export const MINING = bind(extended.mining);
export const BLOCKS = bind(extended.blocks);
export const TOOLS = bind(extended.tools);
export const BED = bind(extended.bed);
export const TNT = bind(extended.tnt);
export const LADDER = bind(extended.ladder);
export const WATER_PHYSICS = bind(extended.water);

export interface FireballProfile {
  throwFromItem: boolean;
  launchSpeed: number;
  cooldownTicks: number;
  blastRadius: number;
  horizontalForce: number;
  verticalForce: number;
  /** null uses vanilla explosion damage, a number caps owner damage. */
  selfDamage: number | null;
  breakPlacedBlocks: boolean;
}

export const VANILLA_FIREBALL_PROFILE: Readonly<FireballProfile> = Object.freeze({
  throwFromItem: false, launchSpeed: 0, cooldownTicks: 0,
  blastRadius: FIREBALL.defaultExplosionPower * EXPLOSION.entityRadiusMultiplier,
  horizontalForce: 1, verticalForce: 1, selfDamage: null, breakPlacedBlocks: false,
});

// Training settings only. Vanilla has no throwable fire charge (§4).
export const BEDWARS_FIREBALL_PROFILE: Readonly<FireballProfile> = Object.freeze({
  throwFromItem: true, launchSpeed: 1, cooldownTicks: 10, blastRadius: 4,
  horizontalForce: 1.8, verticalForce: 1.3, selfDamage: 2, breakPlacedBlocks: true,
});

export interface ServerPhysicsProfile {
  punchLevel: number;
  powerLevel: number;
  snowballPlayerKnockback: boolean;
  knockbackFriction: number;
  knockbackHorizontal: number;
  knockbackVertical: number;
  knockbackVerticalLimit: number;
  knockbackExtraHorizontal: number;
  knockbackExtraVertical: number;
  airHorizontalMultiplier: number;
  airVerticalMultiplier: number;
  attackerHitSlowdown: number;
  maxHurtResistantTime: number;
  wTapRequiresServerSprintReset: boolean;
  entityReachSurvival: number;
  missPenaltyTicks: number;
  /**
   * 1.8.9 multiplayer client parity: OtherClientPlayerEntity.damage() returns true even during
   * the target's hurtResistantTime window, applying attacker hit slowdown locally on every click.
   */
  clientSideAttackSlowdownDuringHurtTime: boolean;
  /** Maximum left-clicks processed per 50 ms tick (0 = unlimited for drag/butterfly clicking). */
  maxAttackClicksPerTick: number;
  /**
   * Simulated round-trip time in ms (0..150, default 0). Not a vanilla setting.
   * See pingDelayTicks for the exact tick conversion.
   */
  simulatedPingMs: number;
}

export const MAX_SIMULATED_PING_MS = 150;

/**
 * Exact conversion of the simulated round-trip time into 50 ms ticks:
 * - oneWayTicks = Math.round((simulatedPingMs / 2) / 50): server -> client packets,
 *   e.g. velocity packets of received knockback and explosions.
 * - rttTicks = Math.round(simulatedPingMs / 50): client -> server -> client echo,
 *   e.g. the result of an own attack on a dummy or an own projectile spawn.
 * 0 ms = 0/0, 30 ms = 0/1, 100 ms = 1/2, 110 ms = 1/2, 150 ms = 2/3 ticks.
 */
export function pingDelayTicks(simulatedPingMs: number) {
  return {
    oneWayTicks: Math.round((simulatedPingMs / 2) / TICK_MS),
    rttTicks: Math.round(simulatedPingMs / TICK_MS),
  };
}

// §7 uses absolute strengths and a divisor, only the air factors are multipliers.
export const VANILLA_189_PROFILE: Readonly<ServerPhysicsProfile> = Object.freeze({
  punchLevel: 0, powerLevel: 0, snowballPlayerKnockback: false,
  knockbackFriction: COMBAT.knockbackVelocityHalvingDivisor,
  knockbackHorizontal: COMBAT.knockbackBaseStrength,
  knockbackVertical: COMBAT.knockbackBaseStrength,
  knockbackVerticalLimit: COMBAT.knockbackVerticalCap,
  knockbackExtraHorizontal: COMBAT.sprintKnockbackHorizontalPerLevel,
  knockbackExtraVertical: COMBAT.sprintKnockbackVerticalBonus,
  airHorizontalMultiplier: 1,
  airVerticalMultiplier: 1,
  attackerHitSlowdown: COMBAT.attackerHitSlowdownFactor,
  maxHurtResistantTime: COMBAT.maxHurtResistantTime,
  wTapRequiresServerSprintReset: true,
  entityReachSurvival: COMBAT.entityReachSurvival,
  missPenaltyTicks: COMBAT.missPenaltyTicks,
  clientSideAttackSlowdownDuringHurtTime: true,
  maxAttackClicksPerTick: 0,
  simulatedPingMs: 0,
});
