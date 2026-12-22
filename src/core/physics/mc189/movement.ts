import { AxisAlignedBB } from './aabb';
import {
  BOW, EDGE, LADDER, WATER_PHYSICS as W, MOVEMENT as M, VANILLA_189_PROFILE, type ServerPhysicsProfile,
} from './constants';
import type { LivingEntityState, MovementInput } from './entities';
import { clamp, cos, DEG_TO_RAD, floorDouble, heading, sin } from './math';
import { HORIZONTAL, SOURCE_HEIGHT, type VoxelWorld } from './world';

const f = Math.fround;

export interface JumpResetSnapshot {
  prevMotionY: number;
  motionX: number;
  motionY: number;
  motionZ: number;
  sprintBonus: boolean;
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

export function resolvePath(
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

export function isOnLadder(e: LivingEntityState, world: VoxelWorld) {
  return world.getBlock(floorDouble(e.posX), floorDouble(e.boundingBox.minY), floorDouble(e.posZ))?.kind === 'ladder';
}

export function waterCheckBox(e: LivingEntityState) {
  return e.boundingBox.expand(0, W.waterCheckVerticalExpand, 0).expand(-W.waterCheckContract);
}

// Source water has level zero. Its only nonzero flow is towards lower neighboring sources.
function updateWaterState(e: LivingEntityState, world: VoxelWorld) {
  const box = waterCheckBox(e);
  const bottom = floorDouble(box.minY);
  const top = floorDouble(box.maxY + 1);
  let dx = 0, dz = 0;
  e.inWater = false;
  for (let x = floorDouble(box.minX); x < box.maxX; x++) {
    for (let z = floorDouble(box.minZ); z < box.maxZ; z++) {
      // Extended spec 3.2: a descending player can enter the source below the
      // probe this move if feet are < sourceY + 1.599. Never sweep past that cell.
      const entry = !e.onGround && e.motionY < 0 && e.posY + e.motionY < bottom - 1 + SOURCE_HEIGHT
        && !world.getBlock(x, bottom, z)?.solid;
      for (let y = bottom - Number(entry); y < top; y++) {
        if (!world.getBlock(x, y, z)?.water) continue;
        e.inWater = true;
        let vx = 0, vz = 0;
        for (const d of Object.values(HORIZONTAL)) {
          const side = world.getBlock(x + d.x, y, z + d.z);
          if (!side?.solid && !side?.water && world.getBlock(x + d.x, y - 1, z + d.z)?.water) {
            vx += d.x;
            vz += d.z;
          }
        }
        const norm = Math.fround(Math.sqrt(vx * vx + vz * vz));
        if (norm) { dx += vx / norm; dz += vz / norm; }
      }
    }
  }
  if (!e.inWater) return;
  e.fallDistance = W.fallDistanceReset;
  const length = f(Math.sqrt(dx * dx + dz * dz));
  if (length) {
    e.motionX += dx / length * W.currentPushStrength;
    e.motionZ += dz / length * W.currentPushStrength;
  }
}

function travelInWater(e: LivingEntityState, strafe: number, forward: number, world: VoxelWorld) {
  const oldY = e.posY;
  moveFlying(e, strafe, forward, W.baseAcceleration);
  const edge = moveEntity(e, world);
  e.motionX *= W.horizontalDrag;
  e.motionY = e.motionY * W.verticalDrag - W.gravityPerTick;
  e.motionZ *= W.horizontalDrag;
  if (e.isCollidedHorizontally) {
    const exit = e.boundingBox.offset(e.motionX, e.motionY + W.ledgeCheckYOffset - e.posY + oldY, e.motionZ);
    if (!world.getCollidingBoundingBoxes(exit).length && !world.touchesWater(exit)) e.motionY = W.ledgeExitVelocityY;
  }
  e.fallDistance = W.fallDistanceReset;
  return edge;
}

export function moveEntityWithHeading(e: LivingEntityState, strafe: number, forward: number, world: VoxelWorld) {
  e.isClimbing = isOnLadder(e, world);
  if (e.inWater) return travelInWater(e, strafe, forward, world);
  let k = M.horizontalDragBase;
  let accel = e.jumpMovementFactor;
  if (e.onGround) {
    const below = world.getBlock(floorDouble(e.posX), floorDouble(e.boundingBox.minY) - 1, floorDouble(e.posZ));
    k = f(f(below?.slipperiness ?? M.defaultBlockSlipperiness) * k);
    const friction = f(M.groundFrictionNumerator / f(f(k * k) * k));
    accel = f(f(e.movementSpeed) * friction);
  }
  moveFlying(e, strafe, forward, accel);
  if (e.isClimbing) {
    const limit = LADDER.horizontalClampSpeed;
    e.motionX = clamp(e.motionX, -limit, limit);
    e.motionZ = clamp(e.motionZ, -limit, limit);
    e.fallDistance = LADDER.fallDistanceReset;
    e.motionY = Math.max(e.motionY, e.isPlayer && e.isSneaking ? LADDER.sneakHoldMinVelocityY : LADDER.maxFallSpeed);
  }
  const edge = moveEntity(e, world);
  if (e.isClimbing) e.fallDistance = LADDER.fallDistanceReset;
  if (e.isCollidedHorizontally && isOnLadder(e, world)) e.motionY = LADDER.climbUpVelocity;
  e.motionY = (e.motionY - M.gravityPerTick) * M.verticalDrag;
  e.motionX *= k;
  e.motionZ *= k;
  return edge;
}

export function jump(e: LivingEntityState) {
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
  onJumpReset?: (snapshot: JumpResetSnapshot) => void,
) {
  updateWaterState(e, world);
  const hadPendingKnockback = e.pendingKnockback;
  e.pendingKnockback = false;
  e.prevPosX = e.posX;
  e.prevPosY = e.posY;
  e.prevPosZ = e.posZ;
  e.prevYaw = e.yaw = f(e.yaw);
  e.prevPitch = e.pitch = f(e.pitch);
  if (input.yaw !== undefined) e.yaw = f(input.yaw);
  if (input.pitch !== undefined) e.pitch = f(clamp(input.pitch, -90, 90));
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
  } else if (e.isBlocking) e.isUsingItem = true;
  else if (input.useItem !== undefined) e.isUsingItem = input.useItem;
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
  else if (e.inWater) e.motionY += W.swimUpAccelPerTick;
  else if (e.onGround && e.jumpTicks === 0) {
    const prevMotionY = e.motionY;
    jump(e);
    if (hadPendingKnockback) {
      onJumpReset?.({
        prevMotionY, motionX: e.motionX, motionY: e.motionY, motionZ: e.motionZ, sprintBonus: e.isSprinting,
      });
    }
  }

  const edge = moveEntityWithHeading(e, f(strafe * M.tickInputDamping), f(forward * M.tickInputDamping), world);
  e.jumpMovementFactor = e.isSprinting
    ? f(M.airAccelerationBase + M.airAccelerationBase * M.airAccelerationSprintRatio)
    : M.airAccelerationBase;
  return edge;
}
