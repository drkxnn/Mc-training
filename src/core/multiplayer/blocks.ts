import type { Vec3 } from '../physics/mc189/aabb';
import {
  BED_FOOT, BED_HEAD, BLAST_GLASS, ENDSTONE, ladderBlock, OBSIDIAN, SOLID_BLOCK, WATER, WOOD_PLANKS, WOOL,
  type BlockKind, type BlockState, type VoxelWorld,
} from '../physics/mc189/world';
import type { BlockDiff } from './types';

const directions = ['north', 'south', 'west', 'east'] as const;
const ids: Record<BlockKind, number> = {
  wool: 2, wood_planks: 3, endstone: 4, ladder: 5, water: 6, bed_head: 7, bed_foot: 8, obsidian: 9, blast_glass: 10,
};
const palette = [undefined, SOLID_BLOCK, WOOL, WOOD_PLANKS, ENDSTONE, ladderBlock('north'),
  WATER, BED_HEAD, BED_FOOT, OBSIDIAN, BLAST_GLASS];

function diff(world: VoxelWorld, { x, y, z }: Vec3, block?: BlockState): BlockDiff {
  if (!block) return [x, y, z, 0, 0, -1];
  const id = block.kind ? ids[block.kind] : 1;
  const facing = block.facing ? directions.indexOf(block.facing) : 0;
  return [x, y, z, id, facing * 2 + Number(world.isPlaced(x, y, z)), block.tint ?? -1];
}

/** Latest write per cell, retained until the peer confirms a snapshot containing that write. */
export class BlockJournal {
  private readonly pending = new Map<string, { tick: number; delta: BlockDiff }>();
  private readonly unsubscribe: () => void;
  private latest = 0;
  private ack = 0;

  constructor(world: VoxelWorld) {
    this.unsubscribe = world.subscribe((pos, block) => {
      const key = pos.x + ',' + pos.y + ',' + pos.z;
      // A write just after capture must survive an ACK for the previous capture.
      this.pending.set(key, { tick: this.latest + 1, delta: diff(world, pos, block) });
    });
  }

  get baseTick() { return this.ack; }
  get size() { return this.pending.size; }

  acknowledge(tick: number) {
    if (!Number.isSafeInteger(tick) || tick <= this.ack || tick > this.latest) return;
    this.ack = tick;
    for (const [key, change] of this.pending) if (change.tick <= tick) this.pending.delete(key);
  }

  capture(tick: number) {
    this.latest = tick;
    return Array.from(this.pending.values(), change => change.delta);
  }

  dispose() {
    this.unsubscribe();
    this.pending.clear();
  }
}

export function applyBlockDiffs(world: VoxelWorld, changes: readonly BlockDiff[]) {
  // Breaking supports may cascade to ladders or the second bed half. Install final blocks last.
  for (const [x, y, z, id] of changes) if (!id) world.removeBlock(x, y, z);
  for (const [x, y, z, id, flags, tint] of changes) {
    if (!id) continue;
    const facing = directions[flags >> 1];
    let block = palette[id]!;
    if (block.kind === 'ladder') block = ladderBlock(facing);
    else if (block.facing) block = { ...block, facing };
    if (tint !== -1) block = { ...block, tint };
    world.setBlock(x, y, z, block, !!(flags & 1));
  }
}
