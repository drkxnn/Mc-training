import { distanceSquared } from './aabb';
import { COMBAT as C, VANILLA_189_PROFILE, W_TAP, type ServerPhysicsProfile } from './constants';
import type { LivingEntityState } from './entities';
import { cos, heading, sin } from './math';
import { isOnLadder, waterCheckBox } from './movement';
import { eyePosition, getMouseOver, traceSegment } from './raycast';
import type { Mc189Simulation } from './simulation';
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
  return e.fallDistance > 0 && !e.onGround && !e.isClimbing && !e.inWater && !e.blind && !e.riding
    && (!world || (!isOnLadder(e, world) && !world.touchesWater(waterCheckBox(e))));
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
  target.pendingKnockback = true;
  if (level > 0) addAttackVelocity(attacker.yaw, target, level, profile);
}

// PlayerEntity.attack adds this after damage() returns true, even for an
// accepted damage difference that skipped LivingEntity's base knockback.
function addAttackVelocity(yawDegrees: number, target: LivingEntityState, level: number, profile: ServerPhysicsProfile) {
  const yaw = heading(yawDegrees);
  const horizontal = target.onGround ? 1 : profile.airHorizontalMultiplier;
  const vertical = target.onGround ? 1 : profile.airVerticalMultiplier;
  target.motionX -= f(f(sin(yaw) * level) * profile.knockbackExtraHorizontal) * horizontal;
  target.motionZ += f(f(cos(yaw) * level) * profile.knockbackExtraHorizontal) * horizontal;
  target.motionY += profile.knockbackExtraVertical * vertical;
  target.pendingKnockback = true;
}

export type AttackResult =
  | { type: 'attackMiss'; reason: 'INVULNERABLE' | 'SERVER_REACH' | 'MISS' | 'BLOCK' | 'COOLDOWN' }
  | { type: 'attackHit'; target: LivingEntityState; damage: number; critical: boolean;
      sprintBonus: boolean; knockbackLevel: number; fullHit: boolean;
      rawDamage?: number; swordBlocked?: boolean };

/** Attack packet contents. Sampled on the client before the local hit slowdown. */
export interface AttackSnapshot {
  yaw: number;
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
    yaw: a.yaw, sprint, critical, amount,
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

// Scripted opponents also call attackEntity directly. Keep their targeting context
// tied to the player, including entities added after the simulation was created.
const arenas = new WeakMap<LivingEntityState, Mc189Simulation>();
export function registerCombatArena(sim: Mc189Simulation) {
  arenas.set(sim.player, sim);
}

export function attackEntity(
  a: LivingEntityState, target: LivingEntityState, world: VoxelWorld,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(), sim = arenas.get(target),
): AttackResult & { hitDistance?: number } {
  let hitDistance: number | undefined;
  if (sim && a !== target) {
    if (!a.alive || !target.alive || a.isDrawingBow || (a.leftClickCounter ?? 0) > 0)
      return { type: 'attackMiss', reason: 'COOLDOWN' };
    const hit = getMouseOver(world, a, [sim.player, ...sim.entities], false, profile, 1, sim.projectiles);
    if (hit.type !== 'ENTITY' || hit.entity !== target || hit.distance > C.entityReachSurvival) {
      // Do not click through cover, another entity, or outside survival reach.
      if (hit.type !== 'MISS' || Math.hypot(a.posX - target.posX, a.posZ - target.posZ) > C.entityReachSurvival)
        return { type: 'attackMiss', reason: hit.type === 'BLOCK' ? 'BLOCK' : 'SERVER_REACH' };
      a.leftClickCounter = C.missPenaltyTicks;
    } else hitDistance = hit.distance;

    sim.swingBotArm(a);
    if (hitDistance === undefined) return { type: 'attackMiss', reason: 'MISS' };
  }
  const snapshot = snapshotAttack(a, profile, world);
  if (!snapshot.hasDamage) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  if (profile.clientSideAttackSlowdownDuringHurtTime) applyAttackerHitSlowdown(a, profile);
  const result = resolveAttack(a, snapshot, target, world, profile, random);
  if (!profile.clientSideAttackSlowdownDuringHurtTime && result.type === 'attackHit') {
    applyAttackerHitSlowdown(a, profile);
  }
  if (result.type === 'attackHit') sim?.recordBotHit(target);
  return hitDistance === undefined ? result : { ...result, hitDistance };
}

/** Server-side part of an attack: reach check, damage, i-frames and knockback. */
export function resolveAttack(
  a: LivingEntityState,
  { yaw, sprint, critical, amount, knockbackEnchantLevel, hasDamage }: AttackSnapshot,
  target: LivingEntityState, world: VoxelWorld,
  profile: ServerPhysicsProfile = VANILLA_189_PROFILE, random = replayRandom(),
): AttackResult {
  if (hasDamage === false) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  const visible = !traceSegment(world, eyePosition(a), eyePosition(target));
  const limit = visible ? C.serverMaxAttackDistSqVisible : C.serverMaxAttackDistSqObstructed;
  const distanceSq = distanceSquared({ x: a.posX, y: a.posY, z: a.posZ },
    { x: target.posX, y: target.posY, z: target.posZ });
  if (distanceSq >= limit) return { type: 'attackMiss', reason: 'SERVER_REACH' };

  const hit = applyDamage(target, amount, profile, false, a);
  if (!hit) return { type: 'attackMiss', reason: 'INVULNERABLE' };
  const { fullHit, damage, rawDamage, swordBlocked } = hit;
  const kbEnchant = knockbackEnchantLevel ?? a.knockbackEnchantLevel;
  const level = kbEnchant + (sprint ? W_TAP.sprintBonusLevel : 0);
  if (fullHit) knockBack(a, target, 0, profile, random);
  if (level > 0) {
    addAttackVelocity(yaw, target, level, profile);
    a.serverSprintState = false;
  }
  return {
    type: 'attackHit', target, damage, critical,
    sprintBonus: sprint, knockbackLevel: level, fullHit, rawDamage, swordBlocked,
  };
}

/** Damage acceptance and i-frames are shared. Each source applies its own impulses. */
export function applyDamage(target: LivingEntityState, amount: number, profile: ServerPhysicsProfile,
  bypassArmor = false, source?: LivingEntityState) {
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
  if (target.mitigateDamage) damage = f(target.mitigateDamage(damage, bypassArmor, source));
  target.damageTaken = f(target.damageTaken + damage);
  if (fullHit) {
    target.hurtResistantTime = target.maxHurtResistantTime;
    target.hurtTime = C.hurtAnimationTicks;
  }
  return { fullHit, damage, rawDamage, swordBlocked };
}
