import { AxisAlignedBB, type Vec3 } from './aabb';
import { MOVEMENT } from './constants';
import { floorDouble } from './math';

export interface BlockState {
  readonly solid: boolean;
  readonly slipperiness: number;
  /** Local coordinates inside the unit cell. */
  readonly bounds: AxisAlignedBB;
  readonly replaceable?: boolean;
}

export const SOLID_BLOCK: BlockState = Object.freeze({
  solid: true, slipperiness: MOVEMENT.defaultBlockSlipperiness,
  bounds: new AxisAlignedBB(0, 0, 0, 1, 1, 1),
});
export const ICE = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.iceSlipperiness });
export const PACKED_ICE = Object.freeze({ ...ICE });
export const SLIME = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.slimeSlipperiness });

function checkCell(x: number, y: number, z: number) {
  if (![x, y, z].every(Number.isSafeInteger)) throw new RangeError('Expected integer block position');
}

export class VoxelWorld {
  private readonly blocks = new Map<string, BlockState>();

  getBlock(x: number, y: number, z: number) {
    return this.blocks.get(x + ',' + y + ',' + z);
  }

  setBlock(x: number, y: number, z: number, block: BlockState = SOLID_BLOCK) {
    checkCell(x, y, z);
    this.blocks.set(x + ',' + y + ',' + z, block);
    return this;
  }

  removeBlock(x: number, y: number, z: number) {
    checkCell(x, y, z);
    return this.blocks.delete(x + ',' + y + ',' + z);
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
