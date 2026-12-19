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

export function isCriticalHit(e: LivingEntityState) {
  // The target type is LivingEntityState. Sprint is allowed in 1.8.9 (§6.6).
  return e.fallDistance > 0 && !e.onGround && !e.isClimbing && !e.inWater && !e.blind && !e.riding;
}

// Deterministic entropy source for the Math.random() calls in §6.4 only.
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
}

export type AttackResult =
  | { type: 'attackMiss'; reason: 'INVULNERABLE' | 'SERVER_REACH' | 'MISS' | 'BLOCK' | 'COOLDOWN' }
  | { type: 'attackHit'; target: LivingEntityState; damage: number; critical: boolean;
      sprintBonus: boolean; knockbackLevel: number; fullHit: boolean };

export function attackEntity(
  a: LivingEntityState, target: LivingEntityState, world: VoxelWorld,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(),
): AttackResult {
  const sprint = profile.wTapRequiresServerSprintReset ? a.serverSprintState : a.isSprinting;
  const critical = isCriticalHit(a);
  const base = f(a.attackDamage);
  const amount = f((critical && base > 0 ? f(base * C.criticalHitMultiplier) : base) + f(a.enchantmentDamage));

  // OtherClientPlayerEntity.damage returns true even if the server rejects the hit.
  if (a.isSprinting || a.knockbackLevel > 0) {
    a.motionX *= profile.attackerHitSlowdown;
    a.motionZ *= profile.attackerHitSlowdown;
    a.setSprinting(false);
  }

  const visible = !traceSegment(world, eyePosition(a), eyePosition(target));
  const limit = visible ? C.serverMaxAttackDistSqVisible : C.serverMaxAttackDistSqObstructed;
  const distanceSq = distanceSquared({ x: a.posX, y: a.posY, z: a.posZ },
    { x: target.posX, y: target.posY, z: target.posZ });
  if (distanceSq >= limit) return { type: 'attackMiss', reason: 'SERVER_REACH' };

  target.maxHurtResistantTime = profile.maxHurtResistantTime;
  const fullHit = target.hurtResistantTime <= target.maxHurtResistantTime / C.invulnerabilityThresholdDivisor;
  if (!fullHit && amount <= target.lastDamage) return { type: 'attackMiss', reason: 'INVULNERABLE' };

  let damage = fullHit ? amount : f(amount - target.lastDamage);
  target.lastDamage = amount;
  if (target.isBlocking && damage > 0) damage = f(f(C.swordBlockDamageOffset + damage) * C.swordBlockDamageMultiplier);
  target.damageTaken = f(target.damageTaken + damage);
  const level = fullHit ? a.knockbackLevel + (sprint ? W_TAP.sprintBonusLevel : 0) : 0;
  if (fullHit) {
    target.hurtResistantTime = target.maxHurtResistantTime;
    target.hurtTime = C.hurtAnimationTicks;
    knockBack(a, target, level, profile, random);
    if (level > 0) a.serverSprintState = false;
  }
  return { type: 'attackHit', target, damage, critical, sprintBonus: fullHit && sprint, knockbackLevel: level, fullHit };
}
