import { FACE_NORMAL, type Vec3 } from './aabb';
import type { LivingEntityState } from './entities';
import { WATER_PHYSICS } from './constants';
import { getBlockReachDistance, rayTraceBlocks, type MouseOver } from './raycast';
import { SOLID_BLOCK, WATER, isFullCube, ladderBlock, type Facing, type BlockState, type VoxelWorld } from './world';

export type PlacementFailure = 'SURFACE_FORBIDDEN' | 'NO_TARGET' | 'OUT_OF_REACH' | 'INTERSECTS_ENTITY' | 'COOLDOWN' | 'ALREADY_OCCUPIED';
export type PlacementResult =
  | { type: 'blockPlaced'; blockPos: Vec3; block: BlockState }
  | { type: 'blockPlaceFailed'; reason: PlacementFailure };

function permitted(world: VoxelWorld, p: Vec3, block: BlockState, side: boolean) {
  switch (world.getSurface(p.x, p.y, p.z)) {
    case 'no_place': return false;
    case 'ladder_only': return side && block.kind === 'ladder';
    case 'water_only': return !!block.water;
    default: return true;
  }
}

export function checkPlacement(
  world: VoxelWorld, hit: MouseOver | null, entities: readonly Pick<LivingEntityState, 'boundingBox'>[],
  block: BlockState = SOLID_BLOCK, creative = false,
): PlacementResult {
  const fail = (reason: PlacementFailure): PlacementResult => ({ type: 'blockPlaceFailed', reason });
  if (hit?.type !== 'BLOCK') return fail('NO_TARGET');
  if (hit.distance > getBlockReachDistance(creative)) return fail('OUT_OF_REACH');
  const p = hit.blockPos, normal = FACE_NORMAL[hit.face];
  const anchor = world.getBlock(p.x, p.y, p.z);
  if (!anchor) return fail('NO_TARGET');
  if (!permitted(world, p, block, !normal.y)) return fail('SURFACE_FORBIDDEN');
  if (block.kind === 'ladder') {
    if (normal.y || !isFullCube(anchor)) return fail('NO_TARGET');
    block = ladderBlock(hit.face.toLowerCase() as Facing);
  }
  const { x, y, z } = anchor.replaceable ? p :
    { x: p.x + normal.x, y: p.y + normal.y, z: p.z + normal.z };
  if (world.canPlace && !world.canPlace({ x, y, z })) return fail('SURFACE_FORBIDDEN');
  const bounds = block.bounds.offset(x, y, z);
  if (block.solid && entities.some(e => e.boundingBox.intersectsWith(bounds))) return fail('INTERSECTS_ENTITY');
  const existing = world.getBlock(x, y, z);
  if (existing && !existing.replaceable) return fail('ALREADY_OCCUPIED');
  return { type: 'blockPlaced', blockPos: { x, y, z }, block };
}

export function placeBlock(...args: Parameters<typeof checkPlacement>): PlacementResult {
  const result = checkPlacement(...args);
  if (result.type === 'blockPlaced') {
    const { x, y, z } = result.blockPos;
    args[0].setBlock(x, y, z, result.block, true);
  }
  return result;
}

/** BucketItem.onStartUse uses its own five-block ray, ignoring entities. */
export function useWaterBucket(world: VoxelWorld, player: LivingEntityState, failed?: (reason: PlacementFailure) => void): Vec3 | null {
  const hit = rayTraceBlocks(world, player, false, 1, { reach: WATER_PHYSICS.bucketRayTraceReach, solidOnly: true });
  if (!hit) return null;
  const { blockPos: p, face } = hit, d = FACE_NORMAL[face];
  if (!permitted(world, p, WATER, !d.y)) {
    failed?.('SURFACE_FORBIDDEN');
    return null;
  }
  const x = p.x + d.x, y = p.y + d.y, z = p.z + d.z;
  const block = world.getBlock(x, y, z);
  if (block?.solid && block.kind !== 'ladder') return null;
  world.setBlock(x, y, z, WATER, true);
  return { x, y, z };
}

export function pickupWaterBucket(world: VoxelWorld, player: LivingEntityState): Vec3 | null {
  const hit = rayTraceBlocks(world, player, false, 1, { reach: WATER_PHYSICS.bucketRayTraceReach, stopOnWater: true });
  if (!hit) return null;
  const { x, y, z } = hit.blockPos;
  if (!world.getBlock(x, y, z)?.water) return null;
  world.removeBlock(x, y, z);
  return hit.blockPos;
}
