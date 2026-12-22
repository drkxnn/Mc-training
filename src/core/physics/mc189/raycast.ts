import { distanceSquared, type Intercept, type Vec3 } from './aabb';
import { COMBAT, FIREBALL, PLACEMENT, VANILLA_189_PROFILE, type ServerPhysicsProfile } from './constants';
import type { LivingEntityState } from './entities';
import { getInterpolatedEntity, getInterpolatedPose } from './interpolation';
import type { ProjectileState } from './projectiles';
import { cos, DEG_TO_RAD, floorDouble, sin } from './math';
import type { VoxelWorld } from './world';

export interface BlockHit extends Intercept {
  type: 'BLOCK';
  blockPos: Vec3;
}
export interface EntityHit {
  type: 'ENTITY';
  entity: LivingEntityState;
  hitVec: Vec3;
  distance: number;
}
export interface FireballHit {
  type: 'FIREBALL';
  projectile: ProjectileState;
  hitVec: Vec3;
  distance: number;
}
export type MouseOver = BlockHit | EntityHit | FireballHit | { type: 'MISS' };

export function getBlockReachDistance(creative = false) {
  return creative ? PLACEMENT.blockReachCreative : PLACEMENT.blockReachSurvival;
}

export function getRotationVector(yaw: number, pitch: number): Vec3 {
  const f = Math.fround;
  const a = f(f(-f(yaw) * DEG_TO_RAD) - f(Math.PI));
  const b = f(-f(pitch) * DEG_TO_RAD);
  const h = -cos(b);
  return { x: f(sin(a) * h), y: sin(b), z: f(cos(a) * h) };
}

export function eyePosition(e: LivingEntityState): Vec3 {
  return { x: e.posX, y: e.posY + e.eyeHeight, z: e.posZ };
}

function endPoint(origin: Vec3, look: Vec3, reach: number): Vec3 {
  return { x: origin.x + look.x * reach, y: origin.y + look.y * reach, z: origin.z + look.z * reach };
}

function boundary(pos: number, end: number, cell: number, target: number) {
  if (cell === target) return { t: Infinity, plane: pos };
  const plane = cell + Number(target > cell);
  const t = (plane - pos) / (end - pos);
  // Java == -0.0 also matches +0.0.
  return { t: t === 0 ? PLACEMENT.rayTraceNegativeZeroFix : t, plane };
}

/** §5.2. Recompute the three crossings from the last boundary, including negative cells. */
export function traceSegment(world: VoxelWorld, origin: Vec3, end: Vec3, solidOnly = false, stopOnWater = false): BlockHit | null {
  const tx = floorDouble(end.x), ty = floorDouble(end.y), tz = floorDouble(end.z);
  let p = origin, x = floorDouble(p.x), y = floorDouble(p.y), z = floorDouble(p.z);
  let steps = PLACEMENT.rayTraceMaxSteps;
  while (true) {
    const block = world.getBlock(x, y, z);
    if (block && (block.water ? stopOnWater : !solidOnly || block.solid)) {
      const hit = block.bounds.calculateIntercept(
        { x: p.x - x, y: p.y - y, z: p.z - z },
        { x: end.x - x, y: end.y - y, z: end.z - z },
      );
      if (hit) {
        const hitVec = { x: hit.hitVec.x + x, y: hit.hitVec.y + y, z: hit.hitVec.z + z };
        return { type: 'BLOCK', blockPos: { x, y, z }, face: hit.face, hitVec,
          distance: Math.sqrt(distanceSquared(origin, hitVec)) };
      }
    }
    if ((x === tx && y === ty && z === tz) || steps-- < 0) return null;
    const a = boundary(p.x, end.x, x, tx);
    const b = boundary(p.y, end.y, y, ty);
    const c = boundary(p.z, end.z, z, tz);
    const axis = a.t < b.t && a.t < c.t ? 'x' : b.t < c.t ? 'y' : 'z';
    const next = axis === 'x' ? a : axis === 'y' ? b : c;
    p = {
      x: p.x + (end.x - p.x) * next.t,
      y: p.y + (end.y - p.y) * next.t,
      z: p.z + (end.z - p.z) * next.t,
    };
    p[axis] = next.plane;
    x = floorDouble(p.x) - Number(axis === 'x' && tx < x);
    y = floorDouble(p.y) - Number(axis === 'y' && ty < y);
    z = floorDouble(p.z) - Number(axis === 'z' && tz < z);
  }
}

function viewRay(viewer: LivingEntityState, partialTicks: number) {
  const view = getInterpolatedEntity(viewer, partialTicks);
  const origin = { x: view.x, y: view.y + view.eyeHeight, z: view.z };
  return { origin, look: getRotationVector(view.yaw, view.pitch) };
}

export function rayTraceBlocks(world: VoxelWorld, viewer: LivingEntityState, creative = false, partialTicks = 1,
  options?: { reach: number; solidOnly?: boolean; stopOnWater?: boolean }) {
  const { origin, look } = viewRay(viewer, partialTicks);
  return traceSegment(world, origin, endPoint(origin, look, options?.reach ?? getBlockReachDistance(creative)),
    options?.solidOnly, options?.stopOnWater);
}

/** Tick targeting uses current state. Render queries sample the displayed poses without moving any entity. */
export function getMouseOver(
  world: VoxelWorld, viewer: LivingEntityState, entities: readonly LivingEntityState[],
  creative = false, profile: ServerPhysicsProfile = VANILLA_189_PROFILE, partialTicks = 1,
  projectiles: readonly ProjectileState[] = [],
): MouseOver {
  const { origin, look } = viewRay(viewer, partialTicks);
  const blockReach = getBlockReachDistance(creative);
  const block = traceSegment(world, origin, endPoint(origin, look, blockReach));
  const reach = creative ? COMBAT.entityReachCreative : profile.entityReachSurvival;
  const end = endPoint(origin, look, Math.max(reach, blockReach));
  let nearest: EntityHit | FireballHit | undefined;
  // Vec3d.distanceTo widens MathHelper.sqrt's float result back to double.
  let limit = block ? Math.fround(block.distance) : Infinity;
  for (const entity of entities) {
    if (entity === viewer || !entity.alive) continue;
    let bounds = entity.boundingBox;
    if (partialTicks !== 1) {
      const { x, y, z } = getInterpolatedEntity(entity, partialTicks);
      bounds = bounds.offset(x - entity.posX, y - entity.posY, z - entity.posZ);
    }
    bounds = bounds.expand(COMBAT.entityHitboxExpansion);
    const hit = bounds.contains(origin) ? { distance: 0, hitVec: origin } : bounds.calculateIntercept(origin, end);
    if (hit && Math.fround(hit.distance) < limit) {
      limit = Math.fround(hit.distance);
      nearest = { type: 'ENTITY', entity, hitVec: hit.hitVec, distance: limit };
    }
  }
  for (const projectile of projectiles) {
    if (projectile.type !== 'fireball') continue;
    const { x, y, z } = getInterpolatedPose(projectile, partialTicks);
    const bounds = projectile.boundingBox.offset(x - projectile.posX, y - projectile.posY, z - projectile.posZ)
      .expand(FIREBALL.targetingMargin);
    const hit = bounds.contains(origin) ? { distance: 0, hitVec: origin } : bounds.calculateIntercept(origin, end);
    if (hit && Math.fround(hit.distance) < limit) {
      limit = Math.fround(hit.distance);
      nearest = { type: 'FIREBALL', projectile, hitVec: hit.hitVec, distance: limit };
    }
  }
  // An out-of-reach entity can obscure a reachable block (§6.2).
  if (nearest) return nearest.distance <= reach ? nearest : { type: 'MISS' };
  return block ?? { type: 'MISS' };
}
