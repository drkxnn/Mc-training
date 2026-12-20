import { AxisAlignedBB, type Vec3 } from './aabb';
import { MOVEMENT } from './constants';
import { floorDouble } from './math';

export interface BlockState {
  readonly solid: boolean;
  readonly slipperiness: number;
  /** Local coordinates inside the unit cell. */
  readonly bounds: AxisAlignedBB;
  readonly replaceable?: boolean;
  readonly water?: boolean;
}

export const SOLID_BLOCK: BlockState = Object.freeze({
  solid: true, slipperiness: MOVEMENT.defaultBlockSlipperiness,
  bounds: new AxisAlignedBB(0, 0, 0, 1, 1, 1),
});
export const ICE = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.iceSlipperiness });
export const PACKED_ICE = Object.freeze({ ...ICE });
export const SLIME = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.slimeSlipperiness });
export const WATER = Object.freeze({ ...SOLID_BLOCK, solid: false, water: true, replaceable: true });

function checkCell(x: number, y: number, z: number) {
  if (![x, y, z].every(Number.isSafeInteger)) throw new RangeError('Expected integer block position');
}

type BlockListener = (pos: Vec3, block: BlockState | undefined) => void;

export class VoxelWorld {
  private readonly blocks = new Map<string, BlockState>();
  private readonly placed = new Set<string>();
  private readonly listeners = new Set<BlockListener>();

  forEachBlock(visit: (pos: Vec3, block: BlockState) => void) {
    for (const [key, block] of this.blocks) {
      const [x, y, z] = key.split(',').map(Number);
      visit({ x, y, z }, block);
    }
  }

  subscribe(listener: BlockListener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  getBlock(x: number, y: number, z: number) {
    return this.blocks.get(x + ',' + y + ',' + z);
  }

  setBlock(x: number, y: number, z: number, block: BlockState = SOLID_BLOCK, placed = false) {
    checkCell(x, y, z);
    const key = x + ',' + y + ',' + z;
    this.blocks.set(key, block);
    if (placed) this.placed.add(key);
    else this.placed.delete(key);
    for (const listener of this.listeners) listener({ x, y, z }, block);
    return this;
  }

  removeBlock(x: number, y: number, z: number) {
    checkCell(x, y, z);
    this.placed.delete(x + ',' + y + ',' + z);
    if (!this.blocks.delete(x + ',' + y + ',' + z)) return false;
    for (const listener of this.listeners) listener({ x, y, z }, undefined);
    return true;
  }

  /** Inclusive integer endpoints. */
  fillBox(min: Vec3, max: Vec3, block: BlockState = SOLID_BLOCK) {
    checkCell(min.x, min.y, min.z);
    checkCell(max.x, max.y, max.z);
    for (let x = min.x; x <= max.x; x++) {
      for (let y = min.y; y <= max.y; y++) {
        for (let z = min.z; z <= max.z; z++) this.setBlock(x, y, z, block);
      }
    }
    return this;
  }

  removePlacedWithin(center: Vec3, radius: number) {
    for (const key of this.placed) {
      const [x, y, z] = key.split(',').map(Number);
      if ((x + 0.5 - center.x) ** 2 + (y + 0.5 - center.y) ** 2 + (z + 0.5 - center.z) ** 2 <= radius ** 2) {
        this.removeBlock(x, y, z);
      }
    }
  }

  touchesWater(box: AxisAlignedBB) {
    for (let x = floorDouble(box.minX); x < box.maxX; x++) {
      for (let y = floorDouble(box.minY); y < box.maxY; y++) {
        for (let z = floorDouble(box.minZ); z < box.maxZ; z++) {
          const block = this.getBlock(x, y, z);
          if (block?.water && block.bounds.offset(x, y, z).intersectsWith(box)) return true;
        }
      }
    }
    return false;
  }

  getCollidingBoundingBoxes(box: AxisAlignedBB) {
    const boxes: AxisAlignedBB[] = [];
    for (let x = floorDouble(box.minX); x < box.maxX; x++) {
      for (let z = floorDouble(box.minZ); z < box.maxZ; z++) {
        for (let y = floorDouble(box.minY); y < box.maxY; y++) {
          const block = this.getBlock(x, y, z);
          if (!block?.solid) continue;
          const bounds = block.bounds.offset(x, y, z);
          if (bounds.intersectsWith(box)) boxes.push(bounds);
        }
      }
    }
    return boxes;
  }
}

export function createBridgePlatform(width: number, length: number, y = 0, block = SOLID_BLOCK) {
  return new VoxelWorld().fillBox({ x: 0, y, z: 0 }, { x: width - 1, y, z: length - 1 }, block);
}

export function createFlatArena(radius: number, y = 0, block = SOLID_BLOCK) {
  return new VoxelWorld().fillBox({ x: -radius, y, z: -radius }, { x: radius, y, z: radius }, block);
}
