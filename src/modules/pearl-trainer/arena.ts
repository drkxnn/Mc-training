import {
  clamp,
  eyePosition,
  LivingEntityState,
  predictEnderPearlTrajectory,
  SOLID_BLOCK,
  VoxelWorld,
  type BlockFace,
  type BlockState,
  type EnderPearlTrajectoryImpact,
  type Vec3,
} from '../../core/physics/mc189';
import type {
  PearlThrowOutcome,
  PearlTrainerConfig,
  PlatformSize,
  ProgressiveLevelSpec,
  ThrowDiagnosis,
} from './types';

export const START_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const TARGET_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const TARGET_WALL_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const BRIDGE_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const OBSTACLE_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });
export const CLUTCH_PLACED_BLOCK: BlockState = Object.freeze({ ...SOLID_BLOCK });

export function blockColorForPearlArena(_pos: Vec3, block: BlockState): number {
  if (block === TARGET_BLOCK) return 0x2ea87e;
  if (block === TARGET_WALL_BLOCK) return 0x3b7a75;
  if (block === BRIDGE_BLOCK) return 0xe6d3ae;
  if (block === OBSTACLE_BLOCK) return 0xb86655;
  if (block === CLUTCH_PLACED_BLOCK) return 0xf0d669;
  return 0xcfd6de;
}

export interface PlatformBounds {
  readonly minX: number; // integer block min X
  readonly maxX: number; // integer block max X (inclusive)
  readonly minZ: number; // integer block min Z
  readonly maxZ: number; // integer block max Z (inclusive)
  readonly topY: number; // integer Y of top block layer (surface is at topY + 1)
  readonly minWallY: number; // lowest Y of target structure blocks
  readonly sizeLabel: string;
  readonly center: Vec3; // top surface center (y = topY + 1)
}

export interface ObstacleBounds {
  readonly minZ: number;
  readonly maxZ: number;
  readonly topY: number; // top surface Y = topBlockY + 1
}

export interface PearlScenario {
  readonly world: VoxelWorld;
  readonly spawnPos: Vec3;
  readonly spawnYaw: number;
  readonly spawnPitch: number;
  readonly spawnMotion: Vec3;
  readonly spawnOnGround: boolean;
  readonly target: PlatformBounds;
  readonly obstacle: ObstacleBounds | null;
  readonly voidResetY: number;
  readonly horizontalDistance: number;
  readonly elevationDelta: number;
  readonly validatedPitchDeg: number | null;
  readonly knockbackDelayTicks: number;
  readonly knockbackImpulse: Vec3 | null;
}

export function aimAngles(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.fround((Math.atan2(-dx, dz) * 180) / Math.PI);
  const pitch = Math.fround(
    clamp((-Math.atan2(dy, Math.max(1e-6, horiz)) * 180) / Math.PI, -90, 90),
  );
  return { yaw, pitch };
}

export function isBlockInTarget(blockPos: Vec3, target: PlatformBounds): boolean {
  return (
    blockPos.x >= target.minX &&
    blockPos.x <= target.maxX &&
    blockPos.z >= target.minZ &&
    blockPos.z <= target.maxZ &&
    blockPos.y >= target.minWallY &&
    blockPos.y <= target.topY
  );
}

export function isPlayerOnTargetTop(player: LivingEntityState, target: PlatformBounds): boolean {
  if (!player.onGround) return false;
  const surfaceY = target.topY + 1;
  if (Math.abs(player.posY - surfaceY) > 0.15) return false;
  // Player hitbox width is 0.6 -> half-width 0.3; allow standing anywhere supported on target top.
  const half = 0.3;
  return (
    player.posX + half > target.minX &&
    player.posX - half < target.maxX + 1 &&
    player.posZ + half > target.minZ &&
    player.posZ - half < target.maxZ + 1
  );
}

export interface ReachableSolution {
  readonly yaw: number;
  readonly pitch: number;
  readonly impact: EnderPearlTrajectoryImpact;
}

/**
 * Pure 1.8.9 reachability check using predictEnderPearlTrajectory.
 * Verifies that at least one valid throw angle from spawnPos lands on the target platform
 * (requiring face === 'UP' on topY when requireTopLanding is true).
 */
export function findReachablePearlSolution(
  world: VoxelWorld,
  spawnPos: Vec3,
  target: PlatformBounds,
  requireTopLanding = true,
  maxTicks = 120,
): ReachableSolution | null {
  const probe = new LivingEntityState(spawnPos.x, spawnPos.y, spawnPos.z, true);
  const baseAim = aimAngles(eyePosition(probe), target.center);
  // Check exact yaw plus tiny offsets to account for MC 1.8.9's 0.16-block lateral spawn offset.
  const yawOffsets = [0, 0.35, -0.35, 0.7, -0.7];

  for (const dyaw of yawOffsets) {
    probe.yaw = probe.prevYaw = Math.fround(baseAim.yaw + dyaw);
    for (let pitch = -76; pitch <= 30; pitch += 0.5) {
      probe.pitch = probe.prevPitch = Math.fround(pitch);
      const traj = predictEnderPearlTrajectory({ world, player: probe }, maxTicks);
      const impact = traj.impact;
      if (!impact) continue;
      if (!isBlockInTarget(impact.blockPos, target)) continue;
      if (requireTopLanding) {
        if (impact.face === 'UP' && impact.blockPos.y === target.topY) {
          return { yaw: probe.yaw, pitch: probe.pitch, impact };
        }
      } else {
        return { yaw: probe.yaw, pitch: probe.pitch, impact };
      }
    }
  }
  return null;
}

function makeTargetBounds(
  centerX: number,
  topY: number,
  centerZ: number,
  size: PlatformSize,
  wallDepth: number,
  sizeLabel?: string,
): PlatformBounds {
  const minX = centerX - Math.floor((size - 1) / 2);
  const maxX = minX + size - 1;
  const minZ = centerZ - Math.floor((size - 1) / 2);
  const maxZ = minZ + size - 1;
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    topY,
    minWallY: topY - wallDepth,
    sizeLabel: sizeLabel ?? `${size}×${size}`,
    center: {
      x: (minX + maxX + 1) / 2,
      y: topY + 1,
      z: (minZ + maxZ + 1) / 2,
    },
  };
}

function populatePlatformWorld(
  target: PlatformBounds,
  obstacle: { type: 'wall' | 'elevated-bridge'; wallZ: number; wallHeight: number } | null,
): VoxelWorld {
  const world = new VoxelWorld();
  // Start platform 3x3 at y = 0
  world.fillBox({ x: -1, y: 0, z: -1 }, { x: 1, y: 0, z: 1 }, START_BLOCK);

  // Target platform top + side wall lip
  if (target.minWallY < target.topY) {
    world.fillBox(
      { x: target.minX, y: target.minWallY, z: target.minZ },
      { x: target.maxX, y: target.topY - 1, z: target.maxZ },
      TARGET_WALL_BLOCK,
    );
  }
  world.fillBox(
    { x: target.minX, y: target.topY, z: target.minZ },
    { x: target.maxX, y: target.topY, z: target.maxZ },
    TARGET_BLOCK,
  );

  if (obstacle) {
    const cx = Math.round(target.center.x * 0.5);
    if (obstacle.type === 'wall') {
      world.fillBox(
        { x: cx - 6, y: -1, z: obstacle.wallZ },
        { x: cx + 6, y: obstacle.wallHeight, z: obstacle.wallZ },
        OBSTACLE_BLOCK,
      );
    } else {
      // Elevated bridge blocking direct sightline
      const deckBottom = Math.max(2, obstacle.wallHeight - 2);
      world.fillBox(
        { x: cx - 8, y: deckBottom, z: obstacle.wallZ - 1 },
        { x: cx + 8, y: obstacle.wallHeight, z: obstacle.wallZ + 1 },
        BRIDGE_BLOCK,
      );
      // Side pillars for clear spatial reference
      world.fillBox(
        { x: cx - 8, y: -2, z: obstacle.wallZ },
        { x: cx - 8, y: deckBottom - 1, z: obstacle.wallZ },
        OBSTACLE_BLOCK,
      );
      world.fillBox(
        { x: cx + 8, y: -2, z: obstacle.wallZ },
        { x: cx + 8, y: deckBottom - 1, z: obstacle.wallZ },
        OBSTACLE_BLOCK,
      );
    }
  }

  return world;
}

export function buildProgressiveScenario(
  spec: ProgressiveLevelSpec,
  randomizeLateral: boolean,
  random = Math.random,
): PearlScenario {
  const spawnPos: Vec3 = { x: 0.5, y: 1, z: 0.5 };
  const sign = randomizeLateral && spec.lateralOffset !== 0 ? (random() < 0.5 ? 1 : -1) : 1;
  const lat = spec.lateralOffset * sign;
  const elev = spec.elevationDelta;
  let dist = clamp(Math.round(spec.distanceBlocks), 12, 56);

  let world = new VoxelWorld();
  let target = makeTargetBounds(lat, elev, dist, spec.platformSize, 1);
  let solution: ReachableSolution | null = null;

  // Validate physical 1.8.9 reachability via predictEnderPearlTrajectory; pull closer if needed.
  while (dist >= 12) {
    target = makeTargetBounds(lat, elev, dist, spec.platformSize, 1);
    world = populatePlatformWorld(target, null);
    solution = findReachablePearlSolution(world, spawnPos, target, true);
    if (solution) break;
    dist -= 1;
  }

  const eye: Vec3 = { x: spawnPos.x, y: spawnPos.y + Math.fround(1.62), z: spawnPos.z };
  const initialAim = aimAngles(eye, target.center);
  const horizontalDistance = Math.hypot(target.center.x - spawnPos.x, target.center.z - spawnPos.z);

  return {
    world,
    spawnPos,
    spawnYaw: initialAim.yaw,
    spawnPitch: Math.fround(clamp(initialAim.pitch, -20, 20)),
    spawnMotion: { x: 0, y: 0, z: 0 },
    spawnOnGround: true,
    target,
    obstacle: null,
    voidResetY: Math.min(-10, elev - 10),
    horizontalDistance: Math.round(horizontalDistance * 10) / 10,
    elevationDelta: elev,
    validatedPitchDeg: solution ? solution.pitch : null,
    knockbackDelayTicks: 0,
    knockbackImpulse: null,
  };
}

export function buildVoidClutchScenario(
  config: PearlTrainerConfig['voidClutch'],
  random = Math.random,
): PearlScenario {
  const world = new VoxelWorld();
  const topY = 4; // Standing surface y = 5, giving 15 blocks above voidResetY = -10.
  const sideSign = random() < 0.5 ? 1 : -1;

  let target: PlatformBounds;
  let spawnPos: Vec3;
  let spawnMotion: Vec3;
  let spawnOnGround: boolean;
  let knockbackDelayTicks = 0;
  let knockbackImpulse: Vec3 | null = null;

  if (config.targetStructure === 'island') {
    // 5x5 island at y = 4 with a 7-block vertical cliff wall (y = -3..3) for wall-pearl + block-clutch
    world.fillBox({ x: -2, y: -3, z: 2 }, { x: 2, y: topY - 1, z: 6 }, TARGET_WALL_BLOCK);
    world.fillBox({ x: -2, y: topY, z: 2 }, { x: 2, y: topY, z: 6 }, TARGET_BLOCK);
    target = {
      minX: -2,
      maxX: 2,
      minZ: 2,
      maxZ: 6,
      topY,
      minWallY: -3,
      sizeLabel: 'Insel 5×5 + Wand',
      center: { x: 0.5, y: topY + 1, z: 4.5 },
    };

    if (config.entryMode === 'knockback-bridge') {
      // Narrow 1-block bridge attached to the island
      world.fillBox({ x: 0, y: topY, z: -4 }, { x: 0, y: topY, z: 1 }, BRIDGE_BLOCK);
      spawnPos = { x: 0.5, y: topY + 1, z: -2.5 };
      spawnMotion = { x: 0, y: 0, z: 0 };
      spawnOnGround = true;
      knockbackDelayTicks = 4 + Math.floor(random() * 5); // 200-400ms before KB hit
      knockbackImpulse = {
        x: sideSign * config.knockbackHorizontal,
        y: config.knockbackVertical,
        z: -config.knockbackHorizontal * 0.45,
      };
    } else {
      // Direct freefall beside the island cliff wall (z in [2..6])
      spawnPos = {
        x: sideSign * (5.2 + random() * 1.4),
        y: topY + 1 - config.freefallDropOffset,
        z: 2.5 + random() * 2.5,
      };
      spawnMotion = { x: sideSign * 0.12, y: -0.22, z: (random() - 0.5) * 0.08 };
      spawnOnGround = false;
    }
  } else {
    // 1-block-wide BedWars bridge along x = 0, z = 1..12 at y = 4
    world.fillBox({ x: 0, y: topY, z: 1 }, { x: 0, y: topY, z: 12 }, BRIDGE_BLOCK);
    // Highlighted landing deck at the far end & top blocks
    world.setBlock(0, topY, 6, TARGET_BLOCK);
    world.setBlock(0, topY, 7, TARGET_BLOCK);
    world.setBlock(0, topY, 8, TARGET_BLOCK);
    // Small 2-block-deep anchor pillar at z=12 so player has clear depth cue
    world.fillBox({ x: -1, y: topY - 2, z: 13 }, { x: 1, y: topY - 1, z: 15 }, TARGET_WALL_BLOCK);
    world.fillBox({ x: -1, y: topY, z: 13 }, { x: 1, y: topY, z: 15 }, TARGET_BLOCK);

    target = {
      minX: -1,
      maxX: 1,
      minZ: 1,
      maxZ: 15,
      topY,
      minWallY: topY - 2,
      sizeLabel: '1-Block Brücke',
      center: { x: 0.5, y: topY + 1, z: 6.5 },
    };

    if (config.entryMode === 'knockback-bridge') {
      spawnPos = { x: 0.5, y: topY + 1, z: 5.5 };
      spawnMotion = { x: 0, y: 0, z: 0 };
      spawnOnGround = true;
      knockbackDelayTicks = 4 + Math.floor(random() * 5);
      knockbackImpulse = {
        x: sideSign * config.knockbackHorizontal,
        y: config.knockbackVertical,
        z: (random() - 0.5) * 0.2,
      };
    } else {
      spawnPos = {
        x: sideSign * (4.0 + random() * 1.2),
        y: topY + 1 - config.freefallDropOffset,
        z: 5.5,
      };
      spawnMotion = { x: sideSign * 0.12, y: -0.22, z: 0 };
      spawnOnGround = false;
    }
  }

  const eye: Vec3 = { x: spawnPos.x, y: spawnPos.y + Math.fround(1.62), z: spawnPos.z };
  const aimToTarget = aimAngles(eye, target.center);
  const spawnYaw = config.startFacingAway
    ? Math.fround(aimToTarget.yaw + (sideSign > 0 ? 135 : -135))
    : aimToTarget.yaw;
  const spawnPitch = Math.fround(config.startFacingAway ? 12 : clamp(aimToTarget.pitch, -20, 25));

  const horizontalDistance = Math.hypot(target.center.x - spawnPos.x, target.center.z - spawnPos.z);

  return {
    world,
    spawnPos,
    spawnYaw,
    spawnPitch,
    spawnMotion,
    spawnOnGround,
    target,
    obstacle: null,
    voidResetY: -10,
    horizontalDistance: Math.round(horizontalDistance * 10) / 10,
    elevationDelta: Math.round((target.topY + 1 - spawnPos.y) * 10) / 10,
    validatedPitchDeg: null,
    knockbackDelayTicks,
    knockbackImpulse,
  };
}

export function buildObstacleArcScenario(
  config: PearlTrainerConfig['obstacleArc'],
  roundIndex: number,
  random = Math.random,
): PearlScenario {
  const spawnPos: Vec3 = { x: 0.5, y: 1, z: 0.5 };
  // Slight variation across rounds so it feels fresh while respecting configured distance/height
  const jitterDist = roundIndex === 0 ? 0 : Math.round((random() * 2 - 1) * 3);
  let dist = clamp(config.targetDistance + jitterDist, 16, 46);
  let wallHeight = clamp(config.wallHeight, 4, 12);
  const elev = clamp(config.targetElevation, -5, 5);
  const wallZ = clamp(Math.round(dist * config.wallDistanceRatio), 6, dist - 6);

  let target = makeTargetBounds(0, elev, dist, config.targetSize, 1);
  let world = populatePlatformWorld(target, {
    type: config.obstacleType,
    wallZ,
    wallHeight,
  });
  let solution = findReachablePearlSolution(world, spawnPos, target, true);

  // Guarantee physical 1.8.9 reachability over the obstacle
  while (!solution && (wallHeight > 3 || dist > 16)) {
    if (wallHeight > 3) wallHeight -= 1;
    else dist -= 2;
    const adjWallZ = clamp(Math.round(dist * config.wallDistanceRatio), 6, dist - 5);
    target = makeTargetBounds(0, elev, dist, config.targetSize, 1);
    world = populatePlatformWorld(target, {
      type: config.obstacleType,
      wallZ: adjWallZ,
      wallHeight,
    });
    solution = findReachablePearlSolution(world, spawnPos, target, true);
  }

  const finalWallZ = clamp(Math.round(dist * config.wallDistanceRatio), 6, dist - 5);
  const eye: Vec3 = { x: spawnPos.x, y: spawnPos.y + Math.fround(1.62), z: spawnPos.z };
  const initialAim = aimAngles(eye, { x: target.center.x, y: wallHeight + 2, z: target.center.z });

  return {
    world,
    spawnPos,
    spawnYaw: initialAim.yaw,
    spawnPitch: Math.fround(clamp(initialAim.pitch, -30, 10)),
    spawnMotion: { x: 0, y: 0, z: 0 },
    spawnOnGround: true,
    target,
    obstacle: {
      minZ: config.obstacleType === 'wall' ? finalWallZ : finalWallZ - 1,
      maxZ: config.obstacleType === 'wall' ? finalWallZ : finalWallZ + 1,
      topY: wallHeight + 1,
    },
    voidResetY: Math.min(-10, elev - 10),
    horizontalDistance: Math.round(Math.hypot(target.center.x - spawnPos.x, target.center.z - spawnPos.z) * 10) / 10,
    elevationDelta: elev,
    validatedPitchDeg: solution ? solution.pitch : null,
    knockbackDelayTicks: 0,
    knockbackImpulse: null,
  };
}

export function buildScenarioForConfig(
  config: PearlTrainerConfig,
  level: number,
  roundIndex: number,
  random = Math.random,
): PearlScenario {
  if (config.mode === 'progressive-platforms') {
    const idx = clamp(level - 1, 0, config.progressive.levels.length - 1);
    return buildProgressiveScenario(
      config.progressive.levels[idx],
      config.progressive.randomizeLateral,
      random,
    );
  }
  if (config.mode === 'void-clutch') {
    return buildVoidClutchScenario(config.voidClutch, random);
  }
  return buildObstacleArcScenario(config.obstacleArc, roundIndex, random);
}

/**
 * Find the point along a trajectory where it crossed the target top surface Y going downward,
 * or fallback to the closest point to targetCenter.
 */
function findPlaneCrossingPoint(points: readonly Vec3[], target: PlatformBounds): Vec3 {
  const surfaceY = target.topY + 1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a.y >= surfaceY && b.y <= surfaceY && a.y !== b.y) {
      const t = (surfaceY - a.y) / (b.y - a.y);
      return {
        x: a.x + (b.x - a.x) * t,
        y: surfaceY,
        z: a.z + (b.z - a.z) * t,
      };
    }
  }
  let best = points[points.length - 1] ?? target.center;
  let bestDistSq = Infinity;
  for (const pt of points) {
    const dSq =
      (pt.x - target.center.x) ** 2 +
      (pt.y - target.center.y) ** 2 +
      (pt.z - target.center.z) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = pt;
    }
  }
  return best;
}

export interface DiagnoseInput {
  readonly outcome: PearlThrowOutcome;
  readonly throwOrigin: Vec3;
  readonly throwYawDeg: number;
  readonly throwPitchDeg: number;
  readonly flightTicks: number;
  readonly reactionMs: number;
  readonly switchToThrowMs: number | null;
  readonly blocksPlaced: number;
  readonly target: PlatformBounds;
  readonly obstacle: ObstacleBounds | null;
  readonly impact: {
    pos: Vec3;
    blockPos: Vec3;
    face: BlockFace;
    hitObstacle: boolean;
  } | null;
  readonly trajectoryPoints: readonly Vec3[];
  readonly timeoutSec?: number;
}

/**
 * Generates concise, actionable German error diagnostics for every ender pearl throw.
 */
export function diagnosePearlThrow(input: DiagnoseInput): ThrowDiagnosis {
  const flightTimeSec = Math.round(input.flightTicks * 0.05 * 100) / 100;
  const switchSuffix =
    input.switchToThrowMs !== null ? ` | Switch→Throw: ${Math.round(input.switchToThrowMs)} ms` : '';
  const telemetryLine = `Abwurf-Pitch: ${input.throwPitchDeg.toFixed(1)}° | Flugzeit: ${flightTimeSec.toFixed(2)}s${switchSuffix}`;

  if (input.timeoutSec !== undefined) {
    return {
      outcome: 'MISS',
      headline: `Flick-Timer abgelaufen (${input.timeoutSec.toFixed(1)}s)`,
      detail: 'Zu langsam geworfen – schneller flicken oder Hotbar früher wechseln.',
      telemetryLine: `Timer: ${input.timeoutSec.toFixed(1)}s abgelaufen${switchSuffix}`,
      throwPitchDeg: input.throwPitchDeg,
      throwYawDeg: input.throwYawDeg,
      flightTimeSec: 0,
      missDistanceBlocks: Math.round(Math.hypot(input.target.center.x - input.throwOrigin.x, input.target.center.z - input.throwOrigin.z) * 10) / 10,
      reactionMs: Math.round(input.reactionMs),
      switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
      blocksPlaced: input.blocksPlaced,
      impactFace: null,
    };
  }

  const evalPos = input.impact ? input.impact.pos : findPlaneCrossingPoint(input.trajectoryPoints, input.target);
  const surfaceY = input.target.topY + 1;

  // Distance from evalPos to nearest point on target top footprint
  const clampedX = clamp(evalPos.x, input.target.minX, input.target.maxX + 1);
  const clampedZ = clamp(evalPos.z, input.target.minZ, input.target.maxZ + 1);
  const horizEdgeError = Math.hypot(evalPos.x - clampedX, evalPos.z - clampedZ);
  const vertError = Math.max(0, surfaceY - evalPos.y);
  const missDistanceBlocks =
    input.outcome === 'CLEAN_LANDING' || input.outcome === 'CLUTCH_SUCCESS'
      ? 0
      : Math.round(Math.hypot(horizEdgeError, vertError) * 10) / 10;

  if (input.outcome === 'CLEAN_LANDING') {
    const centerOffset = Math.hypot(evalPos.x - input.target.center.x, evalPos.z - input.target.center.z);
    return {
      outcome: 'CLEAN_LANDING',
      headline: `Clean Landing (${centerOffset.toFixed(1)} B vom Zentrum)`,
      detail: 'Stabile Landung auf der Plattform-Oberseite.',
      telemetryLine,
      throwPitchDeg: input.throwPitchDeg,
      throwYawDeg: input.throwYawDeg,
      flightTimeSec,
      missDistanceBlocks: 0,
      reactionMs: Math.round(input.reactionMs),
      switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
      blocksPlaced: input.blocksPlaced,
      impactFace: input.impact?.face ?? 'UP',
    };
  }

  if (input.outcome === 'CLUTCH_SUCCESS') {
    return {
      outcome: 'CLUTCH_SUCCESS',
      headline: `Block-Clutch Save (${input.blocksPlaced} ${input.blocksPlaced === 1 ? 'Block' : 'Blöcke'})`,
      detail: 'Seitenwand getroffen und erfolgreich per Block-Placement abgefangen!',
      telemetryLine,
      throwPitchDeg: input.throwPitchDeg,
      throwYawDeg: input.throwYawDeg,
      flightTimeSec,
      missDistanceBlocks: 0,
      reactionMs: Math.round(input.reactionMs),
      switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
      blocksPlaced: input.blocksPlaced,
      impactFace: input.impact?.face ?? null,
    };
  }

  if (input.outcome === 'SIDE_WALL_HIT') {
    const belowTop = Math.max(0.1, surfaceY - evalPos.y);
    return {
      outcome: 'SIDE_WALL_HIT',
      headline: `Side-Wall-Hit: ${belowTop.toFixed(1)} Blöcke zu tief`,
      detail:
        input.blocksPlaced > 0
          ? `Seitenwand getroffen (${input.blocksPlaced} Block platziert, aber nicht stabil gelandet).`
          : 'Pearl traf Seiten- oder Unterkante der Plattform → Spieler fiel ab.',
      telemetryLine,
      throwPitchDeg: input.throwPitchDeg,
      throwYawDeg: input.throwYawDeg,
      flightTimeSec,
      missDistanceBlocks: Math.round(belowTop * 10) / 10,
      reactionMs: Math.round(input.reactionMs),
      switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
      blocksPlaced: input.blocksPlaced,
      impactFace: input.impact?.face ?? null,
    };
  }

  // MISS diagnosis: obstacle hit vs short/long & left/right
  if (input.impact?.hitObstacle && input.obstacle) {
    const belowWallTop = Math.max(0.1, input.obstacle.topY - input.impact.pos.y);
    return {
      outcome: 'MISS',
      headline: `Hindernis getroffen: ${belowWallTop.toFixed(1)} Blöcke zu tief`,
      detail: 'Höheren Bogenwinkel (negativerer Pitch) über die Wand wählen.',
      telemetryLine,
      throwPitchDeg: input.throwPitchDeg,
      throwYawDeg: input.throwYawDeg,
      flightTimeSec,
      missDistanceBlocks,
      reactionMs: Math.round(input.reactionMs),
      switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
      blocksPlaced: input.blocksPlaced,
      impactFace: input.impact.face,
    };
  }

  // Project onto forward & right axes from throwOrigin to target.center.
  // In MC right-handed coords (+Z forward, +Y up), right = fwd × up = (-fz, 0, fx).
  const toX = input.target.center.x - input.throwOrigin.x;
  const toZ = input.target.center.z - input.throwOrigin.z;
  const len = Math.max(1e-6, Math.hypot(toX, toZ));
  const fx = toX / len;
  const fz = toZ / len;
  const rx = -fz;
  const rz = fx;

  const dx = evalPos.x - input.target.center.x;
  const dz = evalPos.z - input.target.center.z;
  const longitudinal = dx * fx + dz * fz; // < 0 short, > 0 long
  const lateral = dx * rx + dz * rz; // < 0 left, > 0 right

  const halfDepth = (input.target.maxZ - input.target.minZ + 1) / 2;
  const halfWidth = (input.target.maxX - input.target.minX + 1) / 2;

  const parts: string[] = [];
  const shortOrLong = Math.abs(longitudinal) - halfDepth;
  if (shortOrLong > 0.15) {
    parts.push(
      longitudinal < 0
        ? `${shortOrLong.toFixed(1)} Blöcke zu kurz`
        : `${shortOrLong.toFixed(1)} Blöcke zu weit`,
    );
  }
  const sideMiss = Math.abs(lateral) - halfWidth;
  if (sideMiss > 0.15) {
    parts.push(
      lateral < 0
        ? `${sideMiss.toFixed(1)} Blöcke links vorbei`
        : `${sideMiss.toFixed(1)} Blöcke rechts vorbei`,
    );
  }

  const headline = parts.length > 0 ? parts.join(' · ') : `Plattform verfehlt (${missDistanceBlocks.toFixed(1)} B)`;
  const detail =
    longitudinal < -halfDepth
      ? 'Etwas weiter oben ansetzen oder näher am optimalen Bogenwinkel werfen.'
      : longitudinal > halfDepth
        ? 'Flacher zielen oder steileren High-Arc verkürzen.'
        : 'Seitliche Ausrichtung (Yaw) leicht korrigieren.';

  return {
    outcome: 'MISS',
    headline,
    detail,
    telemetryLine,
    throwPitchDeg: input.throwPitchDeg,
    throwYawDeg: input.throwYawDeg,
    flightTimeSec,
    missDistanceBlocks,
    reactionMs: Math.round(input.reactionMs),
    switchToThrowMs: input.switchToThrowMs !== null ? Math.round(input.switchToThrowMs) : null,
    blocksPlaced: input.blocksPlaced,
    impactFace: input.impact?.face ?? null,
  };
}
