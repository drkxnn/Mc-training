import { BOW, CAMERA, MOVEMENT } from './constants';
import type { LivingEntityState } from './entities';
import type { ProjectileState } from './projectiles';
import { clamp } from './math';

const f = Math.fround;
function lerpFloat(a: number, b: number, t: number) {
  return f(a + f(f(b - a) * t));
}

/** GameRenderer.tick runs before entity movement (§1.2, §2.4). */
export function updateFov(e: LivingEntityState) {
  let target = f((e.movementSpeed / MOVEMENT.abilitiesWalkSpeed + 1) / 2);
  if (e.isDrawingBow) {
    const g = f(e.bowChargeTicks / BOW.fovZoomFullTicks);
    const zoom = g > 1 ? 1 : f(g * g);
    target = f(target * f(1 - f(zoom * BOW.fovZoomMaxReduction)));
  }
  e.prevFovModifier = e.fovModifier;
  e.fovModifier = clamp(lerpFloat(e.fovModifier, target, CAMERA.fovSmoothingFactor),
    CAMERA.fovMultiplierMin, CAMERA.fovMultiplierMax);
}

export function getInterpolatedPose(e: LivingEntityState | ProjectileState, partialTicks: number) {
  const t = f(clamp(partialTicks, 0, 1));
  const lerp = (a: number, b: number) => t === 1 ? b : a + (b - a) * t;
  return {
    x: lerp(e.prevPosX, e.posX), y: lerp(e.prevPosY, e.posY), z: lerp(e.prevPosZ, e.posZ),
    yaw: t === 1 ? f(e.yaw) : lerpFloat(e.prevYaw, e.yaw, t),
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
