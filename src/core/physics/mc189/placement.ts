import { FACE_NORMAL, type Vec3 } from './aabb';
import type { LivingEntityState } from './entities';
import { getBlockReachDistance, type MouseOver } from './raycast';
import { SOLID_BLOCK, type BlockState, type VoxelWorld } from './world';

export type PlacementFailure = 'NO_TARGET' | 'OUT_OF_REACH' | 'INTERSECTS_ENTITY' | 'COOLDOWN' | 'ALREADY_OCCUPIED';
export type PlacementResult =
  | { type: 'blockPlaced'; blockPos: Vec3; block: BlockState }
  | { type: 'blockPlaceFailed'; reason: PlacementFailure };

export function placeBlock(
  world: VoxelWorld, hit: MouseOver | null, entities: readonly LivingEntityState[],
  block: BlockState = SOLID_BLOCK, creative = false,
): PlacementResult {
  const fail = (reason: PlacementFailure): PlacementResult => ({ type: 'blockPlaceFailed', reason });
  if (hit?.type !== 'BLOCK') return fail('NO_TARGET');
  if (hit.distance > getBlockReachDistance(creative)) return fail('OUT_OF_REACH');
  const p = hit.blockPos, normal = FACE_NORMAL[hit.face];
  const anchor = world.getBlock(p.x, p.y, p.z);
  if (!anchor) return fail('NO_TARGET');
  const { x, y, z } = anchor.replaceable ? p :
    { x: p.x + normal.x, y: p.y + normal.y, z: p.z + normal.z };
  const bounds = block.bounds.offset(x, y, z);
  if (block.solid && entities.some(e => e.boundingBox.intersectsWith(bounds))) return fail('INTERSECTS_ENTITY');
  const existing = world.getBlock(x, y, z);
  if (existing && !existing.replaceable) return fail('ALREADY_OCCUPIED');
  world.setBlock(x, y, z, block, true);
  return { type: 'blockPlaced', blockPos: { x, y, z }, block };
}
