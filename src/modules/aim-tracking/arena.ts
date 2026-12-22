import {
  AxisAlignedBB, clamp, createFlatArena, getInterpolatedEntity, LivingEntityState,
  Mc189Simulation, SOLID_BLOCK, TICK_MS, wrapAngleTo180,
  type MovementInput, type ServerPhysicsProfile, type TickInput, type Vec3,
} from '../../core/physics/mc189';
import { useAppStore } from '../../core/storage/appStore';
import type { AimTrackingConfig } from './types';

export const WALL = Object.freeze({ ...SOLID_BLOCK });
const radius = 12;

function arena() {
  const world = createFlatArena(radius);
  for (const side of [-radius, radius]) {
    world.fillBox({ x: side, y: 1, z: -radius }, { x: side, y: 4, z: radius }, WALL);
    world.fillBox({ x: 1 - radius, y: 1, z: side }, { x: radius - 1, y: 4, z: side }, WALL);
  }
  return world;
}

const profiles = {
  'long-strafes': { min: 1.15, range: 0.8, distance: 3.35, amplitude: 0.65, rate: 0.55, gain: 1.1 },
  'fast-strafes': { min: 0.28, range: 0.38, distance: 3.25, amplitude: 0.55, rate: 0.8, gain: 1.3 },
  'combo-circle': { min: 0.85, range: 0.75, distance: 3.15, amplitude: 1.15, rate: 1.45, gain: 2.7 },
};

export function createAimSimulation(config: AimTrackingConfig, readInput: () => TickInput, random = Math.random,
  world = arena()) {
  const player = new LivingEntityState(0.5, 1, -2.6, true);
  player.pitch = player.prevPitch = 8;
  const dummy = new LivingEntityState(0.5, 1, 0.5, true);
  dummy.yaw = dummy.prevYaw = 180;
  dummy.heldItem = 'hand';
  const profile = profiles[config.strafeProfile];
  const interval = () => Math.ceil((profile.min + random() * profile.range) * 1000 / TICK_MS);
  let direction = random() < 0.5 ? -1 : 1;
  let nextFlip = interval();
  let againstWall = false;
  let lastFlip = -Infinity;

  // Steer only via movement input. The same 20 TPS travel and collision code
  // handles the player, inertia after a direction change, and knockback.
  function steer(e: LivingEntityState, tick: number): MovementInput {
    if (tick >= nextFlip || (e.isCollidedHorizontally && !againstWall && tick - lastFlip >= 4)) {
      lastFlip = tick;
      direction *= -1;
      nextFlip = tick + interval();
    }
    againstWall = e.isCollidedHorizontally;
    const dx = player.posX - e.posX, dz = player.posZ - e.posZ;
    const distance = Math.hypot(dx, dz);
    if (distance > 0.001) {
      const yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
      e.yaw += clamp(wrapAngleTo180(yaw - e.yaw), -22, 22);
    }
    const seconds = tick * TICK_MS / 1000;
    const desired = profile.distance + Math.sin(seconds * profile.rate) * profile.amplitude;
    // A small inward bias compensates for tangential drift during a circle.
    const forward = clamp((distance - desired) * profile.gain + 0.1, -1, 1);
    return { moveForward: forward, moveStrafe: tick === lastFlip ? 0 : direction * (distance > 5 ? 0.35 : 1) };
  }

  const enemyKnockback = config.enemyKnockback ?? false;
  const physicsProfile: Partial<ServerPhysicsProfile> = {
    simulatedPingMs: useAppStore.getState().settings.simulatedPingMs,
    ...(enemyKnockback
      ? {}
      : {
          knockbackFriction: 1,
          knockbackHorizontal: 0,
          knockbackVertical: 0,
          knockbackExtraHorizontal: 0,
          knockbackExtraVertical: 0,
        }),
  };

  return new Mc189Simulation({
    world, player, entities: [dummy], entityInput: steer, profile: physicsProfile,
    readInput() {
      const input = readInput();
      const allowAttack = config.clickTracking || enemyKnockback;
      return {
        ...input, sprint: config.autoSprint || input.sprint, heldItem: 'sword',
        attackClicks: allowAttack ? input.attackClicks : 0,
        attackHeld: allowAttack && input.attackHeld,
      };
    },
  });
}

// Spacing uses the physical box. Only targeting gets the additional 0.1F border.
export function spacingDistance(sim: Mc189Simulation, t = sim.renderPartialTicks) {
  const p = getInterpolatedEntity(sim.player, t);
  const d = getInterpolatedEntity(sim.entities[0], t);
  const box = AxisAlignedBB.fromEntityPos(d.x, d.y, d.z);
  return distanceToBox({ x: p.x, y: p.y + p.eyeHeight, z: p.z }, box);
}

function distanceToBox(eye: Vec3, b: AxisAlignedBB) {
  return Math.hypot(
    eye.x - clamp(eye.x, b.minX, b.maxX),
    eye.y - clamp(eye.y, b.minY, b.maxY),
    eye.z - clamp(eye.z, b.minZ, b.maxZ),
  );
}
