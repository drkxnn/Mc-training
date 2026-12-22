import { AxisAlignedBB, type Vec3 } from './aabb';
import { BED, BLOCKS, LADDER, MOVEMENT, WATER_PHYSICS as W } from './constants';
import { floorDouble } from './math';
import type { LivingEntityState } from './entities';

export type Facing = 'north' | 'south' | 'east' | 'west';
export const HORIZONTAL = {
  north: { x: 0, z: -1 }, south: { x: 0, z: 1 }, west: { x: -1, z: 0 }, east: { x: 1, z: 0 },
} as const;
export type BlockKind = 'ladder' | 'water' | 'wool' | 'wood_planks' | 'endstone' | 'obsidian' | 'blast_glass' | 'bed_head' | 'bed_foot';

export type Surface = 'buildable_all' | 'player_placed' | 'no_place' | 'ladder_only' | 'water_only';
export interface BlockState {
  /** Optional arena marker, independent of material, collision and placement rules. */
  readonly tint?: number;
  readonly surface?: Surface;
  readonly goal?: boolean;
  readonly kind?: BlockKind;
  readonly facing?: Facing;
  readonly hardness?: number;
  readonly tool?: 'shears' | 'axe' | 'pickaxe';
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
export const terrain = (surface: Surface) => Object.freeze({ ...SOLID_BLOCK, surface });
export const WOOL = Object.freeze({ ...SOLID_BLOCK, kind: 'wool', hardness: BLOCKS.woolHardness, tool: 'shears' });
export const WOOD_PLANKS = Object.freeze({ ...SOLID_BLOCK, kind: 'wood_planks', hardness: BLOCKS.planksHardness, tool: 'axe' });
export const ENDSTONE = Object.freeze({ ...SOLID_BLOCK, kind: 'endstone', hardness: BLOCKS.endStoneHardness, tool: 'pickaxe' });
export const OBSIDIAN = Object.freeze({ ...SOLID_BLOCK, kind: 'obsidian', hardness: BLOCKS.obsidianHardness, tool: 'pickaxe' });
export const BLAST_GLASS = Object.freeze({ ...SOLID_BLOCK, kind: 'blast_glass', hardness: BLOCKS.glassHardness });
const bed = { ...SOLID_BLOCK, hardness: BLOCKS.bedHardness,
  bounds: new AxisAlignedBB(0, 0, 0, BED.partWidth, BED.height, BED.partLength) };
export const BED_HEAD = Object.freeze({ ...bed, kind: 'bed_head', facing: 'south' });
export const BED_FOOT = Object.freeze({ ...bed, kind: 'bed_foot', facing: 'south' });

export const ICE = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.iceSlipperiness });
export const PACKED_ICE = Object.freeze({ ...ICE });
export const SLIME = Object.freeze({ ...SOLID_BLOCK, slipperiness: MOVEMENT.slimeSlipperiness });
export const WATER = Object.freeze({ ...SOLID_BLOCK, kind: 'water', solid: false, water: true, replaceable: true });
export const SOURCE_HEIGHT = Math.fround(1 - Math.fround((W.sourceFluidLevel + 1) / W.fluidHeightDenominator));

export function ladderBlock(facing: Facing): BlockState {
  const d = HORIZONTAL[facing], t = LADDER.hitboxThickness;
  return Object.freeze({ ...SOLID_BLOCK, kind: 'ladder', facing, hardness: BLOCKS.ladderHardness,
    bounds: new AxisAlignedBB(d.x < 0 ? 1 - t : 0, 0, d.z < 0 ? 1 - t : 0,
      d.x > 0 ? t : 1, 1, d.z > 0 ? t : 1) });
}

export function isFullCube(block: BlockState) {
  const b = block.bounds;
  return block.solid && b.minX === 0 && b.minY === 0 && b.minZ === 0
    && b.maxX === 1 && b.maxY === 1 && b.maxZ === 1;
}

function checkCell(x: number, y: number, z: number) {
  if (![x, y, z].every(Number.isSafeInteger)) throw new RangeError('Expected integer block position');
}

type BlockListener = (pos: Vec3, block: BlockState | undefined) => void;

export class VoxelWorld {
  /** Optional arena rules. Check the destination as well as the clicked surface. */
  canPlace?: (pos: Vec3) => boolean;
  canMine?: (pos: Vec3, actor: LivingEntityState) => boolean;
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

  setBed(x: number, y: number, z: number, facing: Facing = 'south', placed = false) {
    const d = HORIZONTAL[facing];
    return this.setBlock(x, y, z, { ...BED_FOOT, facing }, placed)
      .setBlock(x + d.x, y, z + d.z, { ...BED_HEAD, facing }, placed);
  }

  removeBlock(x: number, y: number, z: number) {
    checkCell(x, y, z);
    const block = this.getBlock(x, y, z);
    this.placed.delete(x + ',' + y + ',' + z);
    if (!this.blocks.delete(x + ',' + y + ',' + z)) return false;
    for (const listener of this.listeners) listener({ x, y, z }, undefined);
    if (block && isFullCube(block)) {
      for (const facing of Object.keys(HORIZONTAL) as Facing[]) {
        const d = HORIZONTAL[facing];
        const neighbor = this.getBlock(x + d.x, y, z + d.z);
        if (neighbor?.kind === 'ladder' && neighbor.facing === facing) this.removeBlock(x + d.x, y, z + d.z);
      }
    }
    if (block?.facing && (block.kind === 'bed_head' || block.kind === 'bed_foot')) {
      const d = HORIZONTAL[block.facing], foot = block.kind === 'bed_foot';
      const bx = x + (foot ? d.x : -d.x), bz = z + (foot ? d.z : -d.z);
      const other = this.getBlock(bx, y, bz);
      if (other?.kind === (foot ? 'bed_head' : 'bed_foot') && other.facing === block.facing) {
        this.removeBlock(bx, y, bz);
      }
    }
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

  // Keep the original material identity (mining, explosions and old arenas rely on it).
  getSurface(x: number, y: number, z: number): Surface | undefined {
    const block = this.getBlock(x, y, z);
    if (!block) return;
    if (this.isPlaced(x, y, z) && isFullCube(block)) return 'player_placed';
    return block.surface ?? 'buildable_all';
  }

  isPlaced(x: number, y: number, z: number) {
    return this.placed.has(x + ',' + y + ',' + z);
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
