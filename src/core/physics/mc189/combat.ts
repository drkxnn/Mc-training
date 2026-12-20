import { distanceSquared } from './aabb';
import { COMBAT as C, VANILLA_189_PROFILE, W_TAP, type ServerPhysicsProfile } from './constants';
import type { LivingEntityState } from './entities';
import { cos, heading, sin } from './math';
import { eyePosition, traceSegment } from './raycast';
import type { VoxelWorld } from './world';

const f = Math.fround;
export type SprintPacket = 'START_SPRINTING' | 'STOP_SPRINTING';

/** §6.5. A hit changes serverSprintState but never the client's last sent bit. */
export function onUpdateWalkingPlayer(e: LivingEntityState): SprintPacket | null {
  if (e.lastSprinting === e.isSprinting) return null;
  e.lastSprinting = e.serverSprintState = e.isSprinting;
  return e.isSprinting ? 'START_SPRINTING' : 'STOP_SPRINTING';
}

export function isCriticalHit(e: LivingEntityState, world?: VoxelWorld) {
  // The target type is LivingEntityState. Sprint is allowed in 1.8.9 (§6.6).
  const waterBox = world
    ? e.boundingBox.expand(0, -f(0.4), 0).expand(-0.001, -0.001, -0.001)
    : null;
  return e.fallDistance > 0 && !e.onGround && !e.isClimbing && !e.inWater
    && !(waterBox && world!.touchesWater(waterBox)) && !e.blind && !e.riding;
}

// Deterministic entropy source for combat and projectile replays.
// xorshift32 is replay infrastructure, separate from the vanilla impulse.
export function replayRandom(seed = 1) {
  let state = seed | 0;
  if (!state) throw new RangeError('Expected nonzero replay seed');
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 32;
  };
}

export function knockBack(
  attacker: LivingEntityState, target: LivingEntityState, level: number,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(),
) {
  let x = attacker.posX - target.posX, z = attacker.posZ - target.posZ;
  while (x * x + z * z < C.knockbackMinDistSq) {
    x = (random() - random()) * 0.01;
    z = (random() - random()) * 0.01;
  }
  const norm = f(Math.sqrt(x * x + z * z));
  const horizontal = target.onGround ? 1 : profile.airHorizontalMultiplier;
  const vertical = target.onGround ? 1 : profile.airVerticalMultiplier;
  const divisor = profile.knockbackFriction;
  target.motionX = target.motionX / divisor - x / norm * profile.knockbackHorizontal * horizontal;
  target.motionZ = target.motionZ / divisor - z / norm * profile.knockbackHorizontal * horizontal;
  target.motionY = Math.min(target.motionY / divisor + profile.knockbackVertical * vertical,
    profile.knockbackVerticalLimit);
  if (level > 0) {
    const yaw = heading(attacker.yaw);
    target.motionX -= f(f(sin(yaw) * level) * profile.knockbackExtraHorizontal) * horizontal;
    target.motionZ += f(f(cos(yaw) * level) * profile.knockbackExtraHorizontal) * horizontal;
    target.motionY += profile.knockbackExtraVertical * vertical;
  }
  target.pendingKnockback = true;
}

export type AttackResult =
  | { type: 'attackMiss'; reason: 'INVULNERABLE' | 'SERVER_REACH' | 'MISS' | 'BLOCK' | 'COOLDOWN' }
  | { type: 'attackHit'; target: LivingEntityState; damage: number; critical: boolean;
      sprintBonus: boolean; knockbackLevel: number; fullHit: boolean;
      rawDamage?: number; swordBlocked?: boolean };

/** Attack packet contents. Sampled on the client before the local hit slowdown. */
export interface AttackSnapshot {
  sprint: boolean;
  critical: boolean;
  amount: number;
  knockbackEnchantLevel: number;
  fallDistance: number;
  hasDamage: boolean;
}

export interface SlowdownApplication {
  knockbackLevel: number;
  factor: number;
  motionX: number;
  motionZ: number;
}

export function snapshotAttack(
  a: LivingEntityState, profile: ServerPhysicsProfile = VANILLA_189_PROFILE, world?: VoxelWorld,
): AttackSnapshot {
  const sprint = profile.wTapRequiresServerSprintReset ? a.serverSprintState : a.isSprinting;
  const base = f(a.attackDamage), ench = f(a.enchantmentDamage);
  const hasDamage = base > 0 || ench > 0;
  const critical = hasDamage && isCriticalHit(a, world);
  const amount = hasDamage
    ? f((critical && base > 0 ? f(base * C.criticalHitMultiplier) : base) + ench)
    : 0;
  return {
    sprint, critical, amount,
    knockbackEnchantLevel: a.knockbackEnchantLevel,
    fallDistance: a.fallDistance,
    hasDamage,
  };
}

/** Client-side part of an attack. It always acts immediately, even with simulated ping. */
export function applyAttackerHitSlowdown(
  a: LivingEntityState, profile: ServerPhysicsProfile = VANILLA_189_PROFILE,
): SlowdownApplication | null {
  if (f(a.attackDamage) <= 0 && f(a.enchantmentDamage) <= 0) return null;
  // OtherClientPlayerEntity.damage returns true even if the server rejects the hit.
  const level = a.knockbackEnchantLevel + (a.isSprinting ? W_TAP.sprintBonusLevel : 0);
  if (level <= 0) return null;
  a.motionX *= profile.attackerHitSlowdown;
  a.motionZ *= profile.attackerHitSlowdown;
  a.setSprinting(false);
  return { knockbackLevel: level, factor: profile.attackerHitSlowdown, motionX: a.motionX, motionZ: a.motionZ };
}

export function attackEntity(
  a: LivingEntityState, target: LivingEntityState, world: VoxelWorld,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(),
): AttackResult {
  const snapshot = snapshotAttack(a, profile, world);
  if (!snapshot.hasDamage) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  if (profile.clientSideAttackSlowdownDuringHurtTime) applyAttackerHitSlowdown(a, profile);
  const result = resolveAttack(a, snapshot, target, world, profile, random);
  if (!profile.clientSideAttackSlowdownDuringHurtTime && result.type === 'attackHit') {
    applyAttackerHitSlowdown(a, profile);
  }
  return result;
}

/** Server-side part of an attack: reach check, damage, i-frames and knockback. */
export function resolveAttack(
  a: LivingEntityState,
  { sprint, critical, amount, knockbackEnchantLevel, hasDamage }: AttackSnapshot,
  target: LivingEntityState, world: VoxelWorld,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(),
): AttackResult {
  if (hasDamage === false) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  const visible = !traceSegment(world, eyePosition(a), eyePosition(target));
  const limit = visible ? C.serverMaxAttackDistSqVisible : C.serverMaxAttackDistSqObstructed;
  const distanceSq = distanceSquared({ x: a.posX, y: a.posY, z: a.posZ },
    { x: target.posX, y: target.posY, z: target.posZ });
  if (distanceSq >= limit) return { type: 'attackMiss', reason: 'SERVER_REACH' };

  const hit = applyDamage(target, amount, profile);
  if (!hit) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  const { fullHit, damage, rawDamage, swordBlocked } = hit;
  const kbEnchant = knockbackEnchantLevel ?? a.knockbackEnchantLevel;
  const level = fullHit ? kbEnchant + (sprint ? W_TAP.sprintBonusLevel : 0) : 0;
  if (fullHit) {
    knockBack(a, target, level, profile, random);
    if (level > 0) a.serverSprintState = false;
  }
  return {
    type: 'attackHit', target, damage, critical,
    sprintBonus: fullHit && sprint, knockbackLevel: level, fullHit, rawDamage, swordBlocked,
  };
}

/** Damage acceptance and i-frames are shared. Each source applies its own impulses. */
export function applyDamage(target: LivingEntityState, amount: number, profile: ServerPhysicsProfile,
  bypassArmor = false) {
  if (!target.alive || target.invulnerable) return null;
  amount = f(amount);
  target.maxHurtResistantTime = profile.maxHurtResistantTime;
  const fullHit = target.hurtResistantTime <= target.maxHurtResistantTime / C.invulnerabilityThresholdDivisor;
  if (!fullHit && amount <= target.lastDamage) return null;

  const rawDamage = fullHit ? amount : f(amount - target.lastDamage);
  let damage = rawDamage;
  target.lastDamage = amount;
  const swordBlocked = !bypassArmor && target.isBlocking && rawDamage > 0;
  if (swordBlocked) {
    damage = f(f(C.swordBlockDamageOffset + rawDamage) * C.swordBlockDamageMultiplier);
  }
  target.damageTaken = f(target.damageTaken + damage);
  if (fullHit) {
    target.hurtResistantTime = target.maxHurtResistantTime;
    target.hurtTime = C.hurtAnimationTicks;
  }
  return { fullHit, damage, rawDamage, swordBlocked };
}
