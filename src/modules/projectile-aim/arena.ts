import {
  AxisAlignedBB,
  clamp,
  distanceSquared,
  floorDouble,
  LivingEntityState,
  SOLID_BLOCK,
  VoxelWorld,
  wrapAngleTo180,
  type BlockState,
  type MovementInput,
  type ProjectileState,
  type Vec3,
} from '../../core/physics/mc189';
import type {
  BridgeOrientation,
  ProjectileAimConfig,
  RunnerPattern,
} from './types';

export const PLATFORM_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const BRIDGE_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const BRIDGE_END_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const ENEMY_PLATFORM_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });

export interface GridTarget {
  readonly id: string;
  readonly center: Vec3;
  readonly size: number;
  readonly box: AxisAlignedBB;
  readonly spawnedAtTick: number;
  readonly spawnedAtMs: number;
}

export interface BridgeLayout {
  readonly orientation: BridgeOrientation;
  readonly placedBlocks: readonly Vec3[];
  readonly endBlocks: readonly Vec3[];
  readonly waypoints: readonly Vec3[];
  readonly minY: number;
  readonly voidY: number;
}

export interface SweptTargetHit {
  readonly target: GridTarget;
  readonly hitVec: Vec3;
  readonly distance: number;
}

export function aimAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.fround((Math.atan2(-dx, dz) * 180) / Math.PI);
  const pitch = Math.fround(clamp((-Math.atan2(dy, Math.max(1e-6, horiz)) * 180) / Math.PI, -90, 90));
  return { yaw, pitch };
}

export function blockColorForProjectileArena(_pos: Vec3, block: BlockState): number {
  if (block === BRIDGE_BLOCK) return 0x7ea9cc;
  if (block === BRIDGE_END_BLOCK) return 0x3fa85b;
  if (block === ENEMY_PLATFORM_BLOCK) return 0xc7a3a9;
  return 0xa8c0d4;
}

export function addPlayerPlatform(world: VoxelWorld, radius = 2) {
  world.fillBox({ x: -radius, y: 0, z: -radius }, { x: radius, y: 0, z: radius }, PLATFORM_BLOCK);
  return world;
}

export function createGridTargetsWorld(): VoxelWorld {
  return addPlayerPlatform(new VoxelWorld(), 2);
}

export function spawnGridTarget(
  id: string,
  config: ProjectileAimConfig,
  existing: readonly GridTarget[],
  tick: number,
  timeMs: number,
  random = Math.random,
): GridTarget {
  const midZ = 0.5 + (config.minDistance + config.maxDistance) / 2;
  const minZ = Math.max(6, Math.min(config.minDistance, midZ - config.zoneDepth / 2));
  const maxZ = Math.min(48, Math.max(config.maxDistance, midZ + config.zoneDepth / 2));
  const centerY = 2.62 + config.elevationOffset;
  const halfW = config.zoneWidth / 2;
  const halfH = config.zoneHeight / 2;
  const size = config.targetSize;
  const minSpacingSq = (size * 1.65 + 0.6) ** 2;

  let chosen: Vec3 = { x: 0.5, y: centerY, z: midZ };
  for (let attempt = 0; attempt < 40; attempt++) {
    const candidate: Vec3 = {
      x: 0.5 + (random() * 2 - 1) * halfW,
      y: centerY + (random() * 2 - 1) * halfH,
      z: minZ + random() * Math.max(0.01, maxZ - minZ),
    };
    const clear = existing.every((t) => distanceSquared(t.center, candidate) >= minSpacingSq);
    chosen = candidate;
    if (clear) break;
  }

  const half = size / 2;
  const box = new AxisAlignedBB(
    chosen.x - half,
    chosen.y - half,
    chosen.z - half,
    chosen.x + half,
    chosen.y + half,
    chosen.z + half,
  );
  return {
    id,
    center: chosen,
    size,
    box,
    spawnedAtTick: tick,
    spawnedAtMs: timeMs,
  };
}

/**
 * Exact swept-segment check of a real mc189 projectile against 3D target AABBs.
 */
export function checkProjectileAgainstTargets(
  p: ProjectileState,
  targets: readonly GridTarget[],
  endOverride?: Vec3,
): SweptTargetHit | null {
  const start: Vec3 = { x: p.prevPosX, y: p.prevPosY, z: p.prevPosZ };
  const end: Vec3 = endOverride ?? { x: p.posX, y: p.posY, z: p.posZ };
  let best: SweptTargetHit | null = null;
  let bestDistSq = Infinity;

  for (const target of targets) {
    if (target.box.contains(start)) {
      return { target, hitVec: start, distance: 0 };
    }
    const intercept = target.box.calculateIntercept(start, end);
    if (!intercept) continue;
    const distSq = distanceSquared(start, intercept.hitVec);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = { target, hitVec: intercept.hitVec, distance: intercept.distance };
    }
  }
  return best;
}

export function buildBridgeLayout(config: ProjectileAimConfig): BridgeLayout {
  const orientation = config.bridgeOrientation;
  const baseY = Math.round(config.elevationOffset);
  const midZ = Math.round((config.minDistance + config.maxDistance) / 2);
  const placedBlocks: Vec3[] = [];
  const endBlocks: Vec3[] = [];
  const waypoints: Vec3[] = [];
  let minY = baseY;

  if (orientation === 'lateral') {
    const halfLen = 11;
    endBlocks.push({ x: -halfLen - 1, y: baseY, z: midZ });
    endBlocks.push({ x: halfLen + 1, y: baseY, z: midZ });
    for (let x = -halfLen; x <= halfLen; x++) {
      placedBlocks.push({ x, y: baseY, z: midZ });
      waypoints.push({ x: x + 0.5, y: baseY + 1, z: midZ + 0.5 });
    }
  } else if (orientation === 'straight') {
    const zStart = Math.max(6, Math.round(config.minDistance));
    const zEnd = Math.min(48, Math.max(zStart + 16, Math.round(config.maxDistance)));
    endBlocks.push({ x: 0, y: baseY, z: zStart - 1 });
    endBlocks.push({ x: 0, y: baseY, z: zEnd + 1 });
    for (let z = zStart; z <= zEnd; z++) {
      placedBlocks.push({ x: 0, y: baseY, z });
      waypoints.push({ x: 0.5, y: baseY + 1, z: z + 0.5 });
    }
  } else if (orientation === 'diagonal') {
    const steps = 10;
    const x0 = -Math.floor(steps / 2);
    const z0 = Math.max(6, midZ - Math.floor(steps / 2));
    endBlocks.push({ x: x0 - 1, y: baseY, z: z0 });
    endBlocks.push({ x: x0 + steps + 1, y: baseY, z: z0 + steps });
    for (let i = 0; i <= steps; i++) {
      placedBlocks.push({ x: x0 + i, y: baseY, z: z0 + i });
      if (i < steps) {
        placedBlocks.push({ x: x0 + i + 1, y: baseY, z: z0 + i });
      }
      waypoints.push({ x: x0 + i + 0.75, y: baseY + 1, z: z0 + i + 0.5 });
    }
  } else {
    // sloped: 1-block-wide rising staircase bridge (+1 Y every 3 horizontal blocks)
    const length = 21;
    const xStart = -10;
    endBlocks.push({ x: xStart - 1, y: baseY, z: midZ });
    const topY = baseY + Math.floor((length - 1) / 3);
    endBlocks.push({ x: xStart + length, y: topY, z: midZ });
    for (let i = 0; i < length; i++) {
      const y = baseY + Math.floor(i / 3);
      minY = Math.min(minY, y);
      placedBlocks.push({ x: xStart + i, y, z: midZ });
      waypoints.push({ x: xStart + i + 0.5, y: y + 1, z: midZ + 0.5 });
    }
  }

  return {
    orientation,
    placedBlocks,
    endBlocks,
    waypoints,
    minY,
    voidY: minY - 2.5,
  };
}

export function createBridgeRunnerWorld(layout: BridgeLayout): VoxelWorld {
  const world = addPlayerPlatform(new VoxelWorld(), 2);
  for (const pos of layout.endBlocks) {
    world.setBlock(pos.x, pos.y, pos.z, BRIDGE_END_BLOCK, false);
  }
  restoreBridgeBlocks(world, layout);
  return world;
}

export function restoreBridgeBlocks(world: VoxelWorld, layout: BridgeLayout) {
  for (const pos of layout.placedBlocks) {
    if (world.getBlock(pos.x, pos.y, pos.z) !== BRIDGE_BLOCK) {
      world.setBlock(pos.x, pos.y, pos.z, BRIDGE_BLOCK, true);
    }
  }
}

export interface RunnerControllerState {
  direction: 1 | -1;
  baitMode: 'normal' | 'stop' | 'reverse';
  baitTicksLeft: number;
  nextBaitTick: number;
  ninjaCycleTick: number;
  knockedOff: boolean;
}

export function createRunnerState(
  layout: BridgeLayout,
  preferredDirection?: 1 | -1,
  random = Math.random,
): RunnerControllerState {
  const direction: 1 | -1 =
    layout.orientation === 'sloped'
      ? 1
      : preferredDirection ?? (random() < 0.5 ? 1 : -1);
  return {
    direction,
    baitMode: 'normal',
    baitTicksLeft: 0,
    nextBaitTick: 28 + Math.floor(random() * 32),
    ninjaCycleTick: 0,
    knockedOff: false,
  };
}

export function placeRunnerAtStart(
  dummy: LivingEntityState,
  layout: BridgeLayout,
  state: RunnerControllerState,
) {
  const startIdx = state.direction === 1 ? 1 : layout.waypoints.length - 2;
  const nextIdx = clamp(startIdx + state.direction, 0, layout.waypoints.length - 1);
  const start = layout.waypoints[clamp(startIdx, 0, layout.waypoints.length - 1)];
  const next = layout.waypoints[nextIdx];
  const { yaw } = aimAngles(start, next);

  dummy.posX = dummy.prevPosX = start.x;
  dummy.posY = dummy.prevPosY = start.y;
  dummy.posZ = dummy.prevPosZ = start.z;
  dummy.motionX = dummy.motionZ = 0;
  dummy.motionY = -0.08 * Math.fround(0.98);
  dummy.yaw = dummy.prevYaw = yaw;
  dummy.pitch = dummy.prevPitch = 0;
  dummy.onGround = true;
  dummy.isSneaking = false;
  dummy.setSprinting(false);
  dummy.hurtResistantTime = 0;
  dummy.hurtTime = 0;
  dummy.damageTaken = 0;
  dummy.lastDamage = 0;
  dummy.fallDistance = 0;
  dummy.alive = true;
  dummy.isPlayer = true;
  state.knockedOff = false;
  state.baitMode = 'normal';
  state.baitTicksLeft = 0;
  state.ninjaCycleTick = 0;
}

function closestWaypointIndex(pos: Vec3, waypoints: readonly Vec3[]): { index: number; horizDist: number } {
  let bestIdx = 0;
  let bestSq = Infinity;
  for (let i = 0; i < waypoints.length; i++) {
    const w = waypoints[i];
    const dSq = (pos.x - w.x) ** 2 + (pos.z - w.z) ** 2;
    if (dSq < bestSq) {
      bestSq = dSq;
      bestIdx = i;
    }
  }
  return { index: bestIdx, horizDist: Math.sqrt(bestSq) };
}

export function hasRunnerReachedGoal(
  dummy: LivingEntityState,
  layout: BridgeLayout,
  state: RunnerControllerState,
): boolean {
  const goal = state.direction === 1 ? layout.waypoints[layout.waypoints.length - 1] : layout.waypoints[0];
  const dist = Math.hypot(dummy.posX - goal.x, dummy.posZ - goal.z);
  return dist < 0.85 && Math.abs(dummy.posY - goal.y) < 1.5;
}

export function stepRunnerInput(
  dummy: LivingEntityState,
  world: VoxelWorld,
  layout: BridgeLayout,
  state: RunnerControllerState,
  pattern: RunnerPattern,
  baiting: boolean,
  tick: number,
  random = Math.random,
): MovementInput {
  const { index, horizDist } = closestWaypointIndex(
    { x: dummy.posX, y: dummy.posY, z: dummy.posZ },
    layout.waypoints,
  );
  const refWaypoint = layout.waypoints[index];

  // Once knocked sideways off the bridge and airborne, let pure 1.8.9 physics carry them down.
  if (state.knockedOff || (!dummy.onGround && (horizDist > 0.85 || dummy.posY < refWaypoint.y - 0.8))) {
    if (!dummy.onGround && (horizDist > 0.85 || dummy.posY < refWaypoint.y - 0.8)) {
      state.knockedOff = true;
    }
    return {};
  }

  // Optional BedWars baiting: brief stop or short direction fake-out.
  if (baiting) {
    if (state.baitTicksLeft > 0) {
      state.baitTicksLeft--;
      if (state.baitTicksLeft === 0) {
        state.baitMode = 'normal';
        state.nextBaitTick = tick + 30 + Math.floor(random() * 35);
      }
    } else if (tick >= state.nextBaitTick && index > 2 && index < layout.waypoints.length - 3) {
      if (layout.orientation !== 'sloped' && random() < 0.45) {
        state.baitMode = 'reverse';
        state.baitTicksLeft = 10 + Math.floor(random() * 7);
      } else {
        state.baitMode = 'stop';
        state.baitTicksLeft = 6 + Math.floor(random() * 7);
      }
    }
  } else {
    state.baitMode = 'normal';
    state.baitTicksLeft = 0;
  }

  if (state.baitMode === 'stop') {
    return { moveForward: 0, moveStrafe: 0, sneak: true, sprint: false, jump: false };
  }

  const effectiveDir = state.baitMode === 'reverse' ? -state.direction : state.direction;
  const lookAheadStep = layout.orientation === 'diagonal' ? 2 : 2;
  const targetIdx = clamp(index + effectiveDir * lookAheadStep, 0, layout.waypoints.length - 1);
  const target = layout.waypoints[targetIdx];

  const { yaw } = aimAngles({ x: dummy.posX, y: dummy.posY, z: dummy.posZ }, target);
  dummy.yaw += wrapAngleTo180(yaw - dummy.yaw);

  // Detect 1-block step up on sloped bridge so the runner jumps cleanly up steps.
  let stepUpAhead = false;
  if (layout.orientation === 'sloped') {
    const nextIdx = clamp(index + effectiveDir, 0, layout.waypoints.length - 1);
    const nextWp = layout.waypoints[nextIdx];
    if (nextWp.y > dummy.posY + 0.2) {
      const distToStep = Math.hypot(nextWp.x - dummy.posX, nextWp.z - dummy.posZ);
      if (distToStep < 1.15) stepUpAhead = true;
    }
    const rad = (dummy.yaw * Math.PI) / 180;
    const probeX = floorDouble(dummy.posX - Math.sin(rad) * 0.72);
    const probeZ = floorDouble(dummy.posZ + Math.cos(rad) * 0.72);
    if (world.getBlock(probeX, floorDouble(dummy.posY), probeZ)?.solid) {
      stepUpAhead = true;
    }
  }

  if (pattern === 'walk') {
    return {
      moveForward: 1,
      moveStrafe: 0,
      sprint: false,
      sneak: false,
      jump: stepUpAhead && dummy.onGround,
    };
  }

  if (pattern === 'sprint') {
    return {
      moveForward: 1,
      moveStrafe: 0,
      sprint: true,
      sneak: false,
      jump: stepUpAhead && dummy.onGround,
    };
  }

  if (pattern === 'sprint-jump') {
    const nearEnd = index <= 1 || index >= layout.waypoints.length - 2;
    return {
      moveForward: 1,
      moveStrafe: 0,
      sprint: true,
      sneak: false,
      jump: dummy.onGround && (!nearEnd || stepUpAhead),
    };
  }

  // ninja-rhythm: cyclic BedWars sneak/unsneak tempo (3 ticks sneak, 6 ticks unsneak)
  const phase = state.ninjaCycleTick++ % 9;
  const sneak = phase < 3 && !stepUpAhead;
  return {
    moveForward: 1,
    moveStrafe: 0,
    sprint: false,
    sneak,
    jump: stepUpAhead && dummy.onGround,
  };
}

export interface DeflectArena {
  readonly voidY: number;
  readonly world: VoxelWorld;
  readonly enemyPos: Vec3;
  readonly returnZone: AxisAlignedBB;
}

export function createDeflectArena(config: ProjectileAimConfig): DeflectArena {
  const world = addPlayerPlatform(new VoxelWorld(), 2);
  const enemyZ = Math.round((config.minDistance + config.maxDistance) / 2);
  const enemyY = Math.round(config.elevationOffset);
  world.fillBox(
    { x: -1, y: enemyY, z: enemyZ - 1 },
    { x: 1, y: enemyY, z: enemyZ + 1 },
    ENEMY_PLATFORM_BLOCK,
  );
  const enemyPos: Vec3 = { x: 0.5, y: enemyY + 1, z: enemyZ + 0.5 };
  const returnZone = new AxisAlignedBB(
    enemyPos.x - 1.5,
    enemyPos.y - 0.2,
    enemyPos.z - 1.5,
    enemyPos.x + 1.5,
    enemyPos.y + 2.6,
    enemyPos.z + 1.5,
  );
  // fillBox creates permanent terrain, immune to removePlacedWithin.
  return { world, enemyPos, returnZone, voidY: enemyY - 6 };
}

/**
 * Compute angular return accuracy (0..100%) when deflecting a fireball toward the opposing dummy.
 */
export function computeReturnAccuracyPercent(
  deflectOrigin: Vec3,
  deflectDirection: Vec3,
  targetCenter: Vec3,
): { accuracyPercent: number; angleDeg: number } {
  const toX = targetCenter.x - deflectOrigin.x;
  const toY = targetCenter.y - deflectOrigin.y;
  const toZ = targetCenter.z - deflectOrigin.z;
  const toLen = Math.hypot(toX, toY, toZ);
  const dirLen = Math.hypot(deflectDirection.x, deflectDirection.y, deflectDirection.z);
  if (toLen < 1e-6 || dirLen < 1e-6) {
    return { accuracyPercent: 100, angleDeg: 0 };
  }
  const dot = clamp(
    (deflectDirection.x * toX + deflectDirection.y * toY + deflectDirection.z * toZ) /
      (dirLen * toLen),
    -1,
    1,
  );
  const angleDeg = (Math.acos(dot) * 180) / Math.PI;
  // 0 deg = 100%, 15 deg or more = 0%
  const accuracyPercent = Math.round(clamp(100 - (angleDeg / 15) * 100, 0, 100) * 10) / 10;
  return { accuracyPercent, angleDeg: Math.round(angleDeg * 100) / 100 };
}
