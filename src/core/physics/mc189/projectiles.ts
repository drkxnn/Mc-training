import { AxisAlignedBB, distanceSquared, FACE_NORMAL, type BlockFace, type Vec3 } from './aabb';
import { applyDamage, knockBack } from './combat';
import {
  ARROW, BOW, ENDER_PEARL, EXPLOSION, FIREBALL, HITBOX, SNOWBALL, THROWABLE, W_TAP,
} from './constants';
import type { LivingEntityState } from './entities';
import { atan2, cos, heading, sin } from './math';
import { getRotationVector, traceSegment, type BlockHit } from './raycast';
import type { Mc189Simulation } from './simulation';
import type { BlockState, VoxelWorld } from './world';

const f = Math.fround;
const length = (x: number, y: number, z: number) => f(Math.sqrt(x * x + y * y + z * z));
const degrees = (y: number, x: number) => f(atan2(y, x) * 180 / f(Math.PI));
const position = (p: ProjectileState): Vec3 => ({ x: p.posX, y: p.posY, z: p.posZ });

export type ProjectileType = 'snowball' | 'ender_pearl' | 'arrow' | 'fireball';
type Target = LivingEntityState | ProjectileState;
export type ProjectileEvent = { projectile: ProjectileState } & (
  | { type: 'projectileSpawned'; position: Vec3 }
  | { type: 'projectileHitBlock'; blockPos: Vec3; hitVec: Vec3; face: BlockFace }
  | { type: 'projectileHitEntity'; target: Target; hitVec: Vec3 }
  | { type: 'enderPearlTeleport'; target: LivingEntityState; position: Vec3 }
  | { type: 'fireballDeflected'; previousOwnerId: number; ownerId: number }
  | { type: 'fireballExploded'; position: Vec3; radius: number }
);

export interface EnderPearlTrajectoryImpact {
  pos: Vec3;
  blockPos: Vec3;
  face: BlockFace;
  /** Null if the impact is in a gap with no room for the player. */
  teleportPos: Vec3 | null;
  ticks: number;
}

export interface EnderPearlTrajectory {
  points: Vec3[];
  impact: EnderPearlTrajectoryImpact | null;
}

export class ProjectileState {
  posX: number;
  posY: number;
  posZ: number;
  prevPosX: number;
  prevPosY: number;
  prevPosZ: number;
  motionX = 0;
  motionY = 0;
  motionZ = 0;
  powerX = 0;
  powerY = 0;
  powerZ = 0;
  yaw = 0;
  pitch = 0;
  prevYaw = 0;
  prevPitch = 0;
  ticksExisted = 0;
  ticksInAir = 0;
  inGround = false;
  groundTicks = 0;
  shake = 0;
  stuck?: { pos: Vec3; block: BlockState };
  isCritical = false;
  readonly width: number;
  readonly height: number;

  constructor(readonly id: number, readonly type: ProjectileType, public owner: LivingEntityState,
    x: number, y: number, z: number) {
    this.posX = this.prevPosX = x;
    this.posY = this.prevPosY = y;
    this.posZ = this.prevPosZ = z;
    this.width = this.physics.hitboxWidth;
    this.height = this.physics.hitboxHeight;
  }

  get physics() {
    return this.type === 'arrow' ? ARROW : this.type === 'fireball' ? FIREBALL : THROWABLE;
  }

  get ownerId() { return this.owner.id; }
  get boundingBox() {
    return AxisAlignedBB.fromEntityPos(this.posX, this.posY, this.posZ, this.width, this.height);
  }
}

export function bowCharge(ticks: number) {
  const t = f(ticks / BOW.fullChargeTicks);
  const charge = f(f(f(t * t) + f(t * BOW.chargeLinearWeight)) / BOW.chargeDivisor);
  return Math.min(charge, BOW.maxChargeClamp);
}

function rotate(p: ProjectileState, initial = false) {
  const { motionX: x, motionY: y, motionZ: z } = p;
  const horizontal = f(Math.sqrt(x * x + z * z));
  const fire = p.type === 'fireball';
  const yaw = fire ? f(degrees(z, x) + 90) : degrees(x, z);
  const pitch = fire ? f(degrees(horizontal, y) - 90) : degrees(y, horizontal);
  if (initial) {
    p.prevYaw = p.yaw = yaw;
    p.prevPitch = p.pitch = pitch;
    return;
  }
  while (f(pitch - p.prevPitch) < -180) p.prevPitch = f(p.prevPitch - 360);
  while (f(pitch - p.prevPitch) >= 180) p.prevPitch = f(p.prevPitch + 360);
  while (f(yaw - p.prevYaw) < -180) p.prevYaw = f(p.prevYaw - 360);
  while (f(yaw - p.prevYaw) >= 180) p.prevYaw = f(p.prevYaw + 360);
  const factor = p.physics.rotationSmoothingFactor;
  p.pitch = f(p.prevPitch + f(f(pitch - p.prevPitch) * factor));
  p.yaw = f(p.prevYaw + f(f(yaw - p.prevYaw) * factor));
}

function integrate(p: ProjectileState, water: boolean) {
  p.posX += p.motionX;
  p.posY += p.motionY;
  p.posZ += p.motionZ;
  rotate(p);
  const drag = water ? p.physics.waterDrag : p.physics.airDrag;
  p.motionX = (p.motionX + p.powerX) * drag;
  p.motionY = (p.motionY + p.powerY) * drag - p.physics.gravityPerTick;
  p.motionZ = (p.motionZ + p.powerZ) * drag;
}

function sweep(world: VoxelWorld, p: ProjectileState, candidates: Target[]) {
  const start = position(p);
  const end = { x: start.x + p.motionX, y: start.y + p.motionY, z: start.z + p.motionZ };
  // Training pearls require physical support, even for selectable non-solid cells.
  const block = traceSegment(world, start, end, p.type === 'arrow' || p.type === 'ender_pearl');
  const search = p.boundingBox.stretch(p.motionX, p.motionY, p.motionZ).expand(p.physics.entitySearchBoxExpand);
  let nearest: { target: Target; hitVec: Vec3 } | undefined;
  let best = 0;
  for (const target of candidates) {
    // EnderPearlEntity ignores its owner even after the throwable grace period.
    // Exclude it before nearest-hit selection so it cannot hide a real wall.
    if (target === p || (target === p.owner &&
      (p.type === 'ender_pearl' || p.ticksInAir < p.physics.selfHitGraceTicks))) continue;
    if ('alive' in target && !target.alive) continue;
    const box = target.boundingBox;
    if (!search.intersectsWith(box)) continue;
    const hit = box.expand(p.physics.entityCollisionHitboxExpand).calculateIntercept(start, block?.hitVec ?? end);
    if (!hit) continue;
    const dist = distanceSquared(start, hit.hitVec);
    if (!best || dist < best) {
      nearest = { target, hitVec: hit.hitVec };
      best = dist;
    }
  }
  return nearest ?? block;
}

/** Keep the 1.8.9 pre-move position wherever the player fits on the impact side. */
function pearlDestination(world: VoxelWorld, start: Vec3, hit?: BlockHit): Vec3 | null {
  const half = HITBOX.playerHalfWidth;
  const height = HITBOX.playerHeight;
  // Even just above a lip the feet must stay outside a struck side wall.
  const normal = hit && FACE_NORMAL[hit.face];
  const initial = { ...start };
  if (hit && normal) {
    const axis = normal.x ? 'x' : normal.z ? 'z' : 'y';
    const plane = hit.hitVec[axis];
    initial[axis] = normal[axis] < 0
      ? Math.min(start[axis], plane - (axis === 'y' ? height : half))
      : Math.max(start[axis], plane + (axis === 'y' ? 0 : half));
  }
  // At corners a neighbouring voxel may still overlap. Try its nearest free
  // faces, at most once per axis, and recheck the complete box at each step.
  let best: Vec3 | null = null;
  let bestDistance = Infinity;
  function resolve(p: Vec3, used: string) {
    const distance = distanceSquared(start, p);
    if (distance >= bestDistance) return;
    const [box] = world.getCollidingBoundingBoxes(AxisAlignedBB.fromEntityPos(p.x, p.y, p.z));
    if (!box) {
      best = p;
      bestDistance = distance;
      return;
    }
    const tryAxis = (axis: keyof Vec3, min: number, max: number) => {
      if (used.includes(axis)) return;
      // Never cross through a neighbour or back across the struck plane.
      if (start[axis] <= max && normal?.[axis] !== 1) {
        resolve({ ...p, [axis]: min - (axis === 'y' ? height : half) }, used + axis);
      }
      if (start[axis] >= min && normal?.[axis] !== -1) {
        resolve({ ...p, [axis]: max + (axis === 'y' ? 0 : half) }, used + axis);
      }
    };
    tryAxis('x', box.minX, box.maxX);
    tryAxis('z', box.minZ, box.maxZ);
    tryAxis('y', box.minY, box.maxY);
  }
  resolve(initial, '');
  return best;
}

function stick(world: VoxelWorld, p: ProjectileState, { hitVec, blockPos: pos }: BlockHit) {
  p.stuck = { pos, block: world.getBlock(pos.x, pos.y, pos.z)! };
  p.motionX = f(hitVec.x - p.posX);
  p.motionY = f(hitVec.y - p.posY);
  p.motionZ = f(hitVec.z - p.posZ);
  const norm = length(p.motionX, p.motionY, p.motionZ);
  if (norm > 0) {
    p.posX -= p.motionX / norm * ARROW.blockStickPullback;
    p.posY -= p.motionY / norm * ARROW.blockStickPullback;
    p.posZ -= p.motionZ / norm * ARROW.blockStickPullback;
  }
  p.inGround = true;
  p.shake = ARROW.blockStickShakeTicks;
  p.isCritical = false;
}

// World.method_3612 (§3.3) samples from the entity towards the explosion.
function exposure(world: VoxelWorld, box: AxisAlignedBB, center: Vec3) {
  const w = box.maxX - box.minX, h = box.maxY - box.minY, d = box.maxZ - box.minZ;
  const dx = 1 / (w * 2 + 1), dy = 1 / (h * 2 + 1), dz = 1 / (d * 2 + 1);
  const offsetX = (1 - Math.floor(1 / dx) * dx) / 2;
  const offsetZ = (1 - Math.floor(1 / dz) * dz) / 2;
  let clear = 0, total = 0;
  for (let x = 0; x <= 1; x = f(x + dx)) {
    for (let y = 0; y <= 1; y = f(y + dy)) {
      for (let z = 0; z <= 1; z = f(z + dz)) {
        const sample = { x: box.minX + w * x + offsetX, y: box.minY + h * y, z: box.minZ + d * z + offsetZ };
        if (!traceSegment(world, sample, center)) clear++;
        total++;
      }
    }
  }
  return f(clear / total);
}

function createShotProjectile(
  id: number,
  type: Exclude<ProjectileType, 'fireball'>,
  owner: LivingEntityState,
  charge: number,
  disableRandomSpread: boolean,
  random: () => number,
) {
  const arrow = type === 'arrow', config = arrow ? ARROW : THROWABLE;
  const radians = (angle: number) => f(f(f(angle) / 180) * f(Math.PI));
  const yaw = radians(owner.yaw), pitch = radians(owner.pitch);
  const p = new ProjectileState(id, type, owner,
    owner.posX - f(cos(yaw) * config.spawnLateralOffset),
    owner.posY + owner.eyeHeight + config.spawnVerticalOffset,
    owner.posZ - f(sin(yaw) * config.spawnLateralOffset));
  const scale = arrow ? 1 : THROWABLE.initialDirectionPreScale;
  const x = f(f(-sin(yaw) * cos(pitch)) * scale);
  const y = f(-sin(pitch) * scale);
  const z = f(f(cos(yaw) * cos(pitch)) * scale);
  const norm = length(x, y, z);
  const speed = arrow ? f(f(charge * BOW.arrowSpeedFactorFromBow) * ARROW.speedMultiplier) : THROWABLE.baseSpeed;
  const gaussian = () =>
    disableRandomSpread ? 0 : Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const velocity = (component: number) => {
    const noise = gaussian();
    const sign = arrow && !disableRandomSpread && random() < 0.5 ? -1 : 1;
    return (component / norm + noise * sign * config.gaussianSpreadFactor * config.defaultDivergence) * speed;
  };
  p.motionX = velocity(x);
  p.motionY = velocity(y);
  p.motionZ = velocity(z);
  p.isCritical = arrow && charge === BOW.maxChargeClamp;
  rotate(p, true);
  return p;
}

/**
 * Pure, deterministic 1.8.9 ender pearl trajectory prediction.
 * Uses the exact same spawn geometry, velocity, raytrace sweep and tick integration
 * as ProjectileSystem with disableRandomSpread: true against sim.world.
 */
export function predictEnderPearlTrajectory(
  sim: Pick<Mc189Simulation, 'world' | 'player'>,
  maxTicks = 120,
): EnderPearlTrajectory {
  const p = createShotProjectile(0, 'ender_pearl', sim.player, 0, true, () => 0.5);
  const points: Vec3[] = [position(p)];
  const limit = Math.max(0, Math.floor(maxTicks));

  for (let tick = 1; tick <= limit; tick++) {
    p.prevPosX = p.posX;
    p.prevPosY = p.posY;
    p.prevPosZ = p.posZ;
    p.prevYaw = p.yaw;
    p.prevPitch = p.pitch;
    p.ticksExisted++;
    p.ticksInAir++;

    const water = sim.world.touchesWater(p.boundingBox);
    const start = position(p);
    const hit = sweep(sim.world, p, []);
    if (hit && !('target' in hit)) {
      points.push({ ...hit.hitVec });
      return {
        points,
        impact: {
          pos: { ...hit.hitVec },
          blockPos: { ...hit.blockPos },
          face: hit.face,
          teleportPos: pearlDestination(sim.world, start, hit),
          ticks: tick,
        },
      };
    }
    integrate(p, water);
    points.push(position(p));
  }

  return { points, impact: null };
}

type Environment = Pick<Mc189Simulation, 'world' | 'player' | 'entities' | 'profile' | 'fireballProfile'
  | 'creative' | 'disableRandomSpread' | 'tickCount' | 'applyServerVelocity'>;
/** Receives the spawn callback when the server spawn is delayed by simulated ping. */
export type DeferSpawn = (spawn: () => void) => void;

export class ProjectileSystem {
  readonly active: ProjectileState[] = [];
  private nextId = -1;
  private readonly nextLaunch = new WeakMap<LivingEntityState, number>();

  constructor(private readonly sim: Environment, private readonly random: () => number,
    private readonly emit: (event: ProjectileEvent, time?: number) => void) {}

  cooldownRemaining(owner: LivingEntityState) {
    return Math.max(0, (this.nextLaunch.get(owner) ?? 0) - this.sim.tickCount);
  }

  remove(projectile: ProjectileState) {
    const index = this.active.indexOf(projectile);
    if (index < 0) return false;
    this.active.splice(index, 1);
    return true;
  }

  private gaussian() {
    if (this.sim.disableRandomSpread) return 0;
    return Math.sqrt(-2 * Math.log(this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  private spawn(projectile: ProjectileState, time?: number, defer?: DeferSpawn) {
    const run = () => {
      this.active.push(projectile);
      this.emit({ type: 'projectileSpawned', projectile, position: position(projectile) }, time);
    };
    if (defer) defer(run);
    else run();
    return projectile;
  }

  shoot(type: Exclude<ProjectileType, 'fireball'>, owner: LivingEntityState, charge = 0, time?: number,
    defer?: DeferSpawn) {
    const p = createShotProjectile(
      this.nextId--,
      type,
      owner,
      charge,
      this.sim.disableRandomSpread,
      this.random,
    );
    return this.spawn(p, time, defer);
  }

  launch(owner: LivingEntityState, time?: number, defer?: DeferSpawn) {
    const { fireballProfile: profile, tickCount } = this.sim;
    if (tickCount < (this.nextLaunch.get(owner) ?? 0)) return null;
    this.nextLaunch.set(owner, tickCount + profile.cooldownTicks);
    const p = new ProjectileState(this.nextId--, 'fireball', owner,
      owner.posX, owner.posY + (profile.throwFromItem ? owner.eyeHeight : 0), owner.posZ);
    p.prevYaw = p.yaw = f(owner.yaw);
    p.prevPitch = p.pitch = f(owner.pitch);
    const look = getRotationVector(owner.yaw, owner.pitch);
    const scatter = () => profile.throwFromItem ? 0 : this.gaussian() * FIREBALL.livingSpawnGaussianSpread;
    const x = look.x + scatter(), y = look.y + scatter(), z = look.z + scatter();
    const norm = length(x, y, z);
    p.motionX = x / norm * profile.launchSpeed;
    p.motionY = y / norm * profile.launchSpeed;
    p.motionZ = z / norm * profile.launchSpeed;
    p.powerX = x / norm * FIREBALL.accelerationMagnitude;
    p.powerY = y / norm * FIREBALL.accelerationMagnitude;
    p.powerZ = z / norm * FIREBALL.accelerationMagnitude;
    return this.spawn(p, time, defer);
  }

  deflect(p: ProjectileState, attacker: LivingEntityState, melee: boolean, time?: number) {
    const previousOwnerId = p.ownerId;
    p.owner = attacker;
    const look = getRotationVector(attacker.yaw, attacker.pitch);
    p.motionX = look.x * FIREBALL.deflectVelocityScale;
    p.motionY = look.y * FIREBALL.deflectVelocityScale;
    p.motionZ = look.z * FIREBALL.deflectVelocityScale;
    p.powerX = p.motionX * FIREBALL.accelerationMagnitude;
    p.powerY = p.motionY * FIREBALL.accelerationMagnitude;
    p.powerZ = p.motionZ * FIREBALL.accelerationMagnitude;
    const { profile } = this.sim;
    const sprint = profile.wTapRequiresServerSprintReset ? attacker.serverSprintState : attacker.isSprinting;
    const level = attacker.knockbackEnchantLevel + (sprint ? W_TAP.sprintBonusLevel : 0);
    if (melee && level > 0) {
      const angle = heading(attacker.yaw);
      p.motionX -= f(f(sin(angle) * level) * profile.knockbackExtraHorizontal);
      p.motionZ += f(f(cos(angle) * level) * profile.knockbackExtraHorizontal);
      p.motionY += profile.knockbackExtraVertical;
      attacker.motionX *= profile.attackerHitSlowdown;
      attacker.motionZ *= profile.attackerHitSlowdown;
      attacker.setSprinting(false);
      attacker.serverSprintState = false;
    }
    this.emit({ type: 'fireballDeflected', projectile: p, previousOwnerId, ownerId: attacker.id }, time);
  }

  private teleport(p: ProjectileState, hit?: BlockHit) {
    const owner = p.owner;
    const destination = pearlDestination(this.sim.world, position(p), hit);
    if (!destination) return;
    owner.prevPosX = owner.posX = destination.x;
    owner.prevPosY = owner.posY = destination.y;
    owner.prevPosZ = owner.posZ = destination.z;
    owner.prevYaw = owner.yaw;
    owner.prevPitch = owner.pitch;
    owner.fallDistance = ENDER_PEARL.fallDistanceReset;
    if (owner.isPlayer) {
      owner.riding = owner.onGround = false;
      owner.motionX = owner.motionY = owner.motionZ = 0;
      if (!(owner === this.sim.player && this.sim.creative)) {
        applyDamage(owner, ENDER_PEARL.selfTeleportDamage, this.sim.profile, true);
      }
    }
    this.emit({ type: 'enderPearlTeleport', projectile: p, target: owner, position: destination });
  }

  private explode(p: ProjectileState) {
    const { world, player, entities, profile, fireballProfile: blast } = this.sim;
    const center = position(p), radius = blast.blastRadius;
    for (const target of [player, ...entities]) {
      if (!target.alive || radius === 0) continue;
      const x = target.posX - p.posX, z = target.posZ - p.posZ;
      const distance = length(x, target.posY - p.posY, z);
      const ratio = distance / radius;
      if (ratio > 1) continue;
      const y = target.posY + target.eyeHeight - p.posY;
      const norm = length(x, y, z);
      if (!norm) continue;
      const impact = (1 - ratio) * exposure(world, target.boundingBox, center);
      let damage = Math.floor((impact * impact + impact) / 2 * EXPLOSION.damageMultiplier * radius
        + EXPLOSION.damageBaseOffset);
      if (target === p.owner && blast.selfDamage !== null) damage = Math.min(damage, blast.selfDamage);
      const local = target === player;
      const invulnerable = target.invulnerable || (local && this.sim.creative);
      if (damage > 0 && !invulnerable) applyDamage(target, damage, profile);
      // Local player receives the float packet instead of a second server impulse.
      if (local && (invulnerable || distance * distance >= EXPLOSION.packetSyncMaxDistSq)) continue;
      const strength = local ? impact : impact - Math.floor(impact *
        f(target.blastProtectionLevel * EXPLOSION.blastProtectionKnockbackFactorPerLevel));
      const impulse = (component: number, force: number) => {
        const value = component / norm * strength * force;
        return local ? f(value) : value;
      };
      this.sim.applyServerVelocity(target, 'add', () => {
        target.motionX += impulse(x, blast.horizontalForce);
        target.motionY += impulse(y, blast.verticalForce);
        target.motionZ += impulse(z, blast.horizontalForce);
      });
    }
    if (blast.breakPlacedBlocks) world.removePlacedWithin(center, radius);
    this.emit({ type: 'fireballExploded', projectile: p, position: center, radius });
  }

  private hitLiving(p: ProjectileState, target: LivingEntityState) {
    const { profile } = this.sim;
    if (target === this.sim.player && this.sim.creative) return false;
    let amount = SNOWBALL.damageDefault;
    if (p.type === 'arrow') {
      const power = profile.powerLevel;
      const base = ARROW.baseDamage + (power > 0 ? power * BOW.powerDamagePerLevel + BOW.powerDamageFlatBonus : 0);
      amount = Math.ceil(length(p.motionX, p.motionY, p.motionZ) * base);
      if (p.isCritical) {
        const bound = Math.floor(amount / ARROW.critRandomHalfDivisor) + ARROW.critRandomBoundOffset;
        amount += Math.floor(this.random() * bound);
      }
    } else if (p.type === 'fireball') amount = FIREBALL.directHitDamage;
    else if (p.type === 'ender_pearl') amount = ENDER_PEARL.entityImpactDamage;
    if (amount === 0 && target.isPlayer && !(p.type === 'snowball' && profile.snowballPlayerKnockback)) return false;
    const hit = applyDamage(target, amount, profile);
    if (!hit) return false;
    this.sim.applyServerVelocity(target, 'set', () => {
      if (hit.fullHit) knockBack(p.owner, target, 0, profile, this.random);
      if (p.type === 'arrow' && profile.punchLevel > 0) {
        const horizontal = f(Math.sqrt(p.motionX * p.motionX + p.motionZ * p.motionZ));
        if (horizontal > 0) {
          target.motionX += p.motionX * profile.punchLevel * ARROW.punchHorizontalPerLevel / horizontal;
          target.motionY += ARROW.punchVerticalBonus;
          target.motionZ += p.motionZ * profile.punchLevel * ARROW.punchHorizontalPerLevel / horizontal;
        }
      }
    });
    return true;
  }

  /** Return true when the projectile survives the impact. Callbacks see the pre-move position. */
  private collide(p: ProjectileState, hit: NonNullable<ReturnType<typeof sweep>>) {
    if ('target' in hit) {
      const { target, hitVec } = hit;
      if (p.type === 'arrow' && !(target instanceof ProjectileState)
        && (target.invulnerable || (target === this.sim.player && this.sim.creative))) return true;
      this.emit({ type: 'projectileHitEntity', projectile: p, target, hitVec });
      if (target instanceof ProjectileState) this.deflect(target, p.owner, false);
      else if (!this.hitLiving(p, target) && p.type === 'arrow') {
        p.motionX *= ARROW.bounceVelocityMultiplier;
        p.motionY *= ARROW.bounceVelocityMultiplier;
        p.motionZ *= ARROW.bounceVelocityMultiplier;
        p.yaw = f(p.yaw + 180);
        p.prevYaw = f(p.prevYaw + 180);
        p.ticksInAir = 0;
        return true;
      }
    } else {
      this.emit({ type: 'projectileHitBlock', projectile: p, blockPos: hit.blockPos, hitVec: hit.hitVec, face: hit.face });
      if (p.type === 'arrow') {
        stick(this.sim.world, p, hit);
        return true;
      }
    }
    if (p.type === 'ender_pearl') this.teleport(p, 'target' in hit ? undefined : hit);
    if (p.type === 'fireball') this.explode(p);
    return false;
  }

  private step(p: ProjectileState, candidates: Target[]) {
    const { world } = this.sim;
    if (p.type === 'ender_pearl' && !p.owner.alive) return false;
    if (p.type === 'fireball' && !candidates.includes(p.owner)) return false;
    p.prevPosX = p.posX;
    p.prevPosY = p.posY;
    p.prevPosZ = p.posZ;
    p.prevYaw = p.yaw;
    p.prevPitch = p.pitch;
    p.ticksExisted++;
    if (p.type === 'arrow' && p.prevPitch === 0 && p.prevYaw === 0) rotate(p, true);
    if (p.shake > 0) p.shake--;
    if (p.inGround && p.stuck) {
      const { pos, block } = p.stuck;
      if (world.getBlock(pos.x, pos.y, pos.z) === block) return ++p.groundTicks < p.physics.inGroundDespawnTicks;
      p.stuck = undefined;
      p.inGround = false;
      const loosen = () => f(f(this.random()) * f(0.2));
      p.motionX *= loosen();
      p.motionY *= loosen();
      p.motionZ *= loosen();
      p.groundTicks = p.ticksInAir = 0;
      return true;
    }
    p.ticksInAir++;
    const water = world.touchesWater(p.boundingBox);
    const hit = sweep(world, p, candidates);
    const survives = !hit || this.collide(p, hit);
    integrate(p, water);
    return survives;
  }

  tick() {
    if (!this.active.length) return;
    const candidates: Target[] = [this.sim.player, ...this.sim.entities, ...this.active.filter(p => p.type === 'fireball')];
    for (const p of [...this.active]) {
      if (this.step(p, candidates)) continue;
      this.active.splice(this.active.indexOf(p), 1);
      if (p.type === 'fireball') candidates.splice(candidates.indexOf(p), 1);
    }
  }
}
