import { AxisAlignedBB } from './aabb';
import {
  BOW, COMBAT, EDGE, HITBOX, MOVEMENT as M, VANILLA_189_PROFILE, type ServerPhysicsProfile,
} from './constants';
import { cos, DEG_TO_RAD, floorDouble, heading, sin } from './math';
import type { VoxelWorld } from './world';

const f = Math.fround;

export interface MovementInput {
  /** W minus S, A minus D. */
  moveForward?: number;
  moveStrafe?: number;
  sneak?: boolean;
  sprint?: boolean;
  jump?: boolean;
  useItem?: boolean;
}

export class LivingEntityState {
  id = 0;
  isPlayer = false;
  alive = true;
  invulnerable = false;
  blastProtectionLevel = 0;
  isDrawingBow = false;
  bowChargeTicks = 0;
  posX: number;
  posY: number;
  posZ: number;
  prevPosX: number;
  prevPosY: number;
  prevPosZ: number;
  motionX = 0;
  motionY = 0;
  motionZ = 0;
  yaw = 0;
  pitch = 0;
  prevYaw = 0;
  prevPitch = 0;
  onGround: boolean;
  isCollidedHorizontally = false;
  isCollidedVertically = false;
  isSneaking = false;
  isSprinting = false;
  isUsingItem = false;
  isBlocking = false;
  useTicks = 0;
  isClimbing = false;
  inWater = false;
  blind = false;
  riding = false;
  allowFlying = false;
  foodLevel?: number;
  jumpBoostAmplifier?: number;
  fallDistance = 0;
  jumpTicks = 0;
  jumpMovementFactor = M.airAccelerationBase;
  stepHeight = HITBOX.stepHeight;
  sprintToggleTimer = 0;
  sprintTicksLeft = 0;
  previousForward = 0;
  lastSprinting = false;
  serverSprintState = false;
  resetPending = false;
  hurtResistantTime = 0;
  maxHurtResistantTime = COMBAT.maxHurtResistantTime;
  hurtTime = 0;
  lastDamage = 0;
  damageTaken = 0;
  attackDamage = COMBAT.basePlayerAttackDamage;
  enchantmentDamage = 0;
  knockbackLevel = 0;
  fovModifier = 1;
  prevFovModifier = 1;
  private box: AxisAlignedBB;

  constructor(x: number, y: number, z: number, onGround = false) {
    this.posX = this.prevPosX = x;
    this.posY = this.prevPosY = y;
    this.posZ = this.prevPosZ = z;
    this.onGround = onGround;
    // A settled spawn already carries the post-collision gravity of §3.3.
    if (onGround) this.motionY = -M.gravityPerTick * M.verticalDrag;
    this.box = AxisAlignedBB.fromEntityPos(x, y, z);
  }

  get eyeHeight() {
    return f(HITBOX.eyeHeightStanding + (this.isSneaking ? HITBOX.eyeHeightSneakOffset : 0));
  }

  get boundingBox() {
    const b = this.box;
    if ((b.minX + b.maxX) / 2 !== this.posX || b.minY !== this.posY || (b.minZ + b.maxZ) / 2 !== this.posZ) {
      this.box = AxisAlignedBB.fromEntityPos(this.posX, this.posY, this.posZ);
    }
    return this.box;
  }

  setBoundingBox(b: AxisAlignedBB) {
    this.box = b;
    this.posX = (b.minX + b.maxX) / 2;
    this.posY = b.minY;
    this.posZ = (b.minZ + b.maxZ) / 2;
  }

  setSprinting(active: boolean) {
    this.isSprinting = active;
    this.sprintTicksLeft = active ? M.sprintMaxDurationTicks : 0;
  }

  get movementSpeed() {
    return M.baseMovementSpeed * (this.isSprinting ? 1 + M.sprintSpeedModifierAmount : 1);
  }
}

function updateSprint(e: LivingEntityState, forward: number, sprintKey: boolean) {
  const threshold = M.sprintForwardThreshold;
  const fed = e.foodLevel === undefined || e.foodLevel > M.sprintMinHungerExclusive || e.allowFlying;
  if (!e.isSprinting && forward >= threshold && fed && !e.isUsingItem && !e.blind) {
    if (e.onGround && !e.isSneaking && e.previousForward < threshold) {
      if (e.sprintToggleTimer <= 0 && !sprintKey) e.sprintToggleTimer = M.sprintDoubleTapWindowTicks;
      else e.setSprinting(true);
    }
    if (!e.isSprinting && sprintKey) e.setSprinting(true);
  }
  if (e.isSprinting && (forward < threshold || e.isCollidedHorizontally || !fed)) e.setSprinting(false);
  e.previousForward = forward;
}

export function moveFlying(e: LivingEntityState, strafe: number, forward: number, acceleration: number) {
  let x = f(strafe), z = f(forward);
  const lengthSq = f(f(x * x) + f(z * z));
  if (lengthSq < M.updateVelocityMinLengthSquared) return;
  const scale = f(f(acceleration) / Math.max(1, f(Math.sqrt(lengthSq))));
  x = f(x * scale);
  z = f(z * scale);
  const angle = heading(e.yaw), s = sin(angle), c = cos(angle);
  e.motionX += f(f(x * c) - f(z * s));
  e.motionZ += f(f(z * c) + f(x * s));
}

function shorten(delta: number) {
  if (delta < EDGE.stepSize && delta >= -EDGE.stepSize) return 0;
  return delta > 0 ? delta - EDGE.stepSize : delta + EDGE.stepSize;
}

function resolvePath(
  boxes: AxisAlignedBB[], start: AxisAlignedBB, x: number, y: number, z: number, sweepY = false,
) {
  const probe = sweepY ? start.stretch(x, 0, z) : start;
  for (const obstacle of boxes) y = obstacle.calculateYOffset(probe, y);
  let box = start.offset(0, y, 0);
  for (const obstacle of boxes) x = obstacle.calculateXOffset(box, x);
  box = box.offset(x, 0, 0);
  for (const obstacle of boxes) z = obstacle.calculateZOffset(box, z);
  return { x, y, z, box: box.offset(0, 0, z), horizontalSq: x * x + z * z };
}

/** §4.1–4.2. Clipped sneak deltas become the comparison baseline, preserving inertia. */
export function moveEntity(e: LivingEntityState, world: VoxelWorld) {
  const start = e.boundingBox;
  let x = e.motionX, z = e.motionZ;
  const y = e.motionY;
  if (e.onGround && e.isSneaking) {
    const unsupported = (dx: number, dz: number) =>
      world.getCollidingBoundingBoxes(start.offset(dx, EDGE.groundCheckYOffset, dz)).length === 0;
    while (x !== 0 && unsupported(x, 0)) x = shorten(x);
    while (z !== 0 && unsupported(0, z)) z = shorten(z);
    while (x !== 0 && z !== 0 && unsupported(x, z)) {
      x = shorten(x);
      z = shorten(z);
    }
  }
  const edgeClamp = x !== e.motionX || z !== e.motionZ
    ? { requestedX: e.motionX, requestedZ: e.motionZ, x, z } : null;
  let path = resolvePath(world.getCollidingBoundingBoxes(start.stretch(x, y, z)), start, x, y, z);
  const supported = e.onGround || (path.y !== y && y < 0);
  if (e.stepHeight > 0 && supported && (x !== path.x || z !== path.z)) {
    const height = f(e.stepHeight);
    const boxes = world.getCollidingBoundingBoxes(start.stretch(x, height, z));
    const swept = resolvePath(boxes, start, x, height, z, true);
    const direct = resolvePath(boxes, start, x, height, z);
    const step = swept.horizontalSq > direct.horizontalSq ? swept : direct;
    if (step.horizontalSq > path.horizontalSq) {
      let down = -step.y;
      for (const obstacle of boxes) down = obstacle.calculateYOffset(step.box, down);
      path = { ...step, y: down, box: step.box.offset(0, down, 0) };
    }
  }
  e.setBoundingBox(path.box);
  e.isCollidedHorizontally = x !== path.x || z !== path.z;
  e.isCollidedVertically = y !== path.y;
  e.onGround = e.isCollidedVertically && y < 0;
  if (e.onGround) e.fallDistance = 0;
  else if (path.y < 0) e.fallDistance = f(e.fallDistance - path.y);
  if (x !== path.x) e.motionX = 0;
  if (z !== path.z) e.motionZ = 0;
  if (y !== path.y) e.motionY = 0;
  return edgeClamp;
}

export function moveEntityWithHeading(e: LivingEntityState, strafe: number, forward: number, world: VoxelWorld) {
  let k = M.horizontalDragBase;
  let accel = e.jumpMovementFactor;
  if (e.onGround) {
    const below = world.getBlock(floorDouble(e.posX), floorDouble(e.boundingBox.minY) - 1, floorDouble(e.posZ));
    k = f(f(below?.slipperiness ?? M.defaultBlockSlipperiness) * k);
    const friction = f(M.groundFrictionNumerator / f(f(k * k) * k));
    accel = f(f(e.movementSpeed) * friction);
  }
  moveFlying(e, strafe, forward, accel);
  const edge = moveEntity(e, world);
  e.motionY = (e.motionY - M.gravityPerTick) * M.verticalDrag;
  e.motionX *= k;
  e.motionZ *= k;
  return edge;
}

function jump(e: LivingEntityState) {
  e.motionY = M.jumpVelocity;
  if (e.jumpBoostAmplifier !== undefined) e.motionY += f((e.jumpBoostAmplifier + 1) * M.jumpBoostPerAmplifier);
  if (e.isSprinting) {
    const angle = f(e.yaw * DEG_TO_RAD);
    e.motionX -= f(sin(angle) * M.sprintJumpHorizontalBoost);
    e.motionZ += f(cos(angle) * M.sprintJumpHorizontalBoost);
  }
  e.jumpTicks = M.jumpCooldownTicks;
}

export function stepLivingMovement(
  e: LivingEntityState, input: MovementInput, world: VoxelWorld, profile: ServerPhysicsProfile = VANILLA_189_PROFILE,
) {
  e.prevPosX = e.posX;
  e.prevPosY = e.posY;
  e.prevPosZ = e.posZ;
  e.prevYaw = e.yaw = f(e.yaw);
  e.prevPitch = e.pitch = f(e.pitch);
  e.maxHurtResistantTime = profile.maxHurtResistantTime;
  if (e.hurtTime > 0) e.hurtTime--;
  if (e.hurtResistantTime > 0) e.hurtResistantTime--;
  if (e.sprintTicksLeft > 0 && --e.sprintTicksLeft === 0) e.setSprinting(false);
  if (e.sprintToggleTimer > 0) e.sprintToggleTimer--;
  if (e.isDrawingBow) {
    e.isUsingItem = true;
    if (++e.bowChargeTicks >= BOW.maxUseTimeTicks) {
      e.isDrawingBow = e.isUsingItem = false;
      e.bowChargeTicks = 0;
    }
  } else if (input.useItem !== undefined) e.isUsingItem = input.useItem;
  const axis = (value = 0) => {
    let v = f(value);
    if (input.sneak) v = f(v * M.sneakInputMultiplier);
    if (e.isUsingItem && !e.riding) v = f(v * (e.isDrawingBow ? BOW.useMovementInputMultiplier : M.itemUseInputMultiplier));
    return v;
  };
  const forward = axis(input.moveForward), strafe = axis(input.moveStrafe);
  if (e.isUsingItem && !e.riding) e.sprintToggleTimer = 0;
  updateSprint(e, forward, !!input.sprint);
  e.isSneaking = !!input.sneak;

  if (e.jumpTicks > 0) e.jumpTicks--;
  if (Math.abs(e.motionX) < M.velocityCutoffThreshold) e.motionX = 0;
  if (Math.abs(e.motionY) < M.velocityCutoffThreshold) e.motionY = 0;
  if (Math.abs(e.motionZ) < M.velocityCutoffThreshold) e.motionZ = 0;
  if (!input.jump) e.jumpTicks = 0;
  else if (e.onGround && e.jumpTicks === 0) jump(e);

  const edge = moveEntityWithHeading(e, f(strafe * M.tickInputDamping), f(forward * M.tickInputDamping), world);
  e.jumpMovementFactor = e.isSprinting
    ? f(M.airAccelerationBase + M.airAccelerationBase * M.airAccelerationSprintRatio)
    : M.airAccelerationBase;
  return edge;
}
