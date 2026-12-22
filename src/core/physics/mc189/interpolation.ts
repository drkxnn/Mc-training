import { BOW, CAMERA, MOVEMENT } from './constants';
import type { LivingEntityState } from './entities';
import type { ProjectileState } from './projectiles';
import { clamp, cos, DEG_TO_RAD, sin, wrapAngleTo180 } from './math';

const f = Math.fround;
function lerpFloat(a: number, b: number, t: number) {
  return f(a + f(f(b - a) * t));
}

/** AbstractClientPlayerEntity.getSpeed:93-108. */
export function targetFovModifier(e: LivingEntityState) {
  let target = f((e.movementSpeed / MOVEMENT.abilitiesWalkSpeed + 1) / 2);
  if (e.isDrawingBow) {
    const g = f(e.bowChargeTicks / BOW.fovZoomFullTicks);
    const zoom = g > 1 ? 1 : f(g * g);
    target = f(target * f(1 - f(zoom * BOW.fovZoomMaxReduction)));
  }
  return target;
}

/** GameRenderer.tick runs before entity movement (§1.2, §2.4). */
export function updateFov(e: LivingEntityState) {
  const target = targetFovModifier(e);
  e.prevFovModifier = e.fovModifier;
  e.fovModifier = clamp(lerpFloat(e.fovModifier, target, CAMERA.fovSmoothingFactor),
    CAMERA.fovMultiplierMin, CAMERA.fovMultiplierMax);
}

// Entity.move:580-591 and PlayerEntity.tickMovement:444-471. Measure travel
// after collisions and use post-drag velocity for the grounded stride.
export function updateStride(e: LivingEntityState) {
  e.prevWalkDistance = e.walkDistance;
  e.prevStride = e.stride;
  if (!e.riding && !(e.isSneaking && e.onGround)) {
    const dx = e.posX - e.prevPosX, dz = e.posZ - e.prevPosZ;
    e.walkDistance = f(e.walkDistance + f(Math.sqrt(dx * dx + dz * dz)) * 0.6);
  }
  const speed = f(Math.sqrt(e.motionX ** 2 + e.motionZ ** 2));
  const amplitude = e.onGround && e.alive ? Math.min(f(0.1), speed) : 0;
  e.stride = lerpFloat(e.stride, amplitude, f(0.4));
}

/** Ground bob from GameRenderer.bobView:493-499, angles returned in radians. */
export function viewBob(e: LivingEntityState, partialTicks: number) {
  const t = f(clamp(partialTicks, 0, 1));
  const phase = f(-f(e.walkDistance + f(f(e.walkDistance - e.prevWalkDistance) * t)) * f(Math.PI));
  const amount = lerpFloat(e.prevStride, e.stride, t);
  const side = f(sin(phase) * amount);
  return {
    x: f(side * 0.5), y: -Math.abs(f(cos(phase) * amount)),
    roll: f(side * 3) * DEG_TO_RAD,
    pitch: f(Math.abs(f(cos(f(phase - f(0.2))) * amount)) * 5) * DEG_TO_RAD,
  };
}
export type ViewBob = ReturnType<typeof viewBob>;

export function getInterpolatedPose(e: LivingEntityState | ProjectileState, partialTicks: number) {
  const t = f(clamp(partialTicks, 0, 1));
  const lerp = (a: number, b: number) => t === 1 ? b : a + (b - a) * t;
  return {
    x: lerp(e.prevPosX, e.posX), y: lerp(e.prevPosY, e.posY), z: lerp(e.prevPosZ, e.posZ),
    yaw: t === 1 ? f(e.yaw) : f(e.prevYaw + f(wrapAngleTo180(e.yaw - e.prevYaw) * t)),
    pitch: t === 1 ? f(e.pitch) : lerpFloat(e.prevPitch, e.pitch, t),
  };
}

export function getInterpolatedEntity(e: LivingEntityState, partialTicks: number) {
  const t = f(clamp(partialTicks, 0, 1));
  return {
    ...getInterpolatedPose(e, t),
    eyeHeight: e.eyeHeight,
    fovModifier: lerpFloat(e.prevFovModifier, e.fovModifier, t),
  };
}
