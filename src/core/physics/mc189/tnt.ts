import { AxisAlignedBB, type Vec3 } from './aabb';
import { TNT as T } from './constants';
import type { applyExplosion } from './explosion';
import { resolvePath } from './movement';
import type { BlockState, VoxelWorld } from './world';

const f = Math.fround;

export const BEDWARS_TNT_FUSE_TICKS = 50;
export const VANILLA_TNT_FUSE_TICKS = T.defaultFuseTicks; // 80 ticks at 20 TPS


export interface TntProfile {
  fuseTicks: number;
  /** Optional owner damage cap, in health points. */
  selfDamage: number | null;
  breakPlacedBlocks: boolean;
}

export type TntEvent =
  | { type: 'tntPrimed'; id: number; position: Vec3; fuse: number; ownerId?: number }
  | ({ type: 'tntExploded'; id: number; position: Vec3; jumpDeltaTicks: number | null }
    & ReturnType<typeof applyExplosion>);

export class PrimedTnt {
  fuse: number;
  posX: number;
  posY: number;
  posZ: number;
  prevPosX: number;
  prevPosY: number;
  prevPosZ: number;
  motionX: number;
  motionY = T.igniteVerticalHopVelocity;
  motionZ: number;
  onGround = false;

  constructor(readonly id: number, pos: Vec3, random: () => number, fuseTicks = BEDWARS_TNT_FUSE_TICKS) {
    this.fuse = fuseTicks;
    this.prevPosX = this.posX = f(pos.x + T.spawnCenterXZOffset);
    this.prevPosY = this.posY = pos.y;
    this.prevPosZ = this.posZ = f(pos.z + T.spawnCenterXZOffset);
    const angle = f(random() * f(Math.PI) * 2);
    this.motionX = f(-f(Math.sin(angle)) * T.igniteHorizontalHopSpeed);
    this.motionZ = f(-f(Math.cos(angle)) * T.igniteHorizontalHopSpeed);
  }

  get boundingBox() {
    return AxisAlignedBB.fromEntityPos(this.posX, this.posY, this.posZ, T.hitboxWidth, T.hitboxHeight);
  }

  /** The placement tick counts as tick one. Detonate as the counter reaches zero. */
  tick(world: VoxelWorld): Vec3 | undefined {
    this.prevPosX = this.posX;
    this.prevPosY = this.posY;
    this.prevPosZ = this.posZ;
    this.motionY -= T.gravityPerTick;
    const { motionX: x, motionY: y, motionZ: z, boundingBox: start } = this;
    const path = resolvePath(world.getCollidingBoundingBoxes(start.stretch(x, y, z)), start, x, y, z);
    this.posX = (path.box.minX + path.box.maxX) / 2;
    this.posY = path.box.minY;
    this.posZ = (path.box.minZ + path.box.maxZ) / 2;
    this.onGround = y < 0 && y !== path.y;
    this.motionX = x === path.x ? x * T.airDrag : 0;
    this.motionY = y === path.y ? y * T.airDrag : 0;
    this.motionZ = z === path.z ? z * T.airDrag : 0;
    if (this.onGround) {
      this.motionX *= T.groundHorizontalFriction;
      this.motionZ *= T.groundHorizontalFriction;
      this.motionY *= T.groundVerticalBounceMultiplier;
    }
    if (--this.fuse === 0) {
      return { x: this.posX, y: this.posY + f(T.hitboxHeight / T.explosionYOffsetDivisor), z: this.posZ };
    }
  }
}

export type TntPose = Pick<PrimedTnt, 'id' | 'fuse' | 'posX' | 'posY' | 'posZ' | 'prevPosX' | 'prevPosY' | 'prevPosZ'>;

// Block.setResistance scales by 3, getBlastResistance divides by 5.
// Glass is a BedWars shield. Unspecified arena terrain is protected.
function resistance(block: BlockState) {
  switch (block.kind) {
    case 'wood_planks': return 5 * 3 / 5;
    case 'endstone': return 15 * 3 / 5;
    case 'obsidian': return 2000 * 3 / 5;
    case 'blast_glass': return Infinity;
    default: return block.hardness ?? Infinity;
  }
}

// Explosion.java L65-104. Trace from the center to the shell of a 16^3 grid.
// Defer all removals until the last ray so a shield works for the entire blast.
export function destroyPlacedBlocks(world: VoxelWorld, center: Vec3, random: () => number) {
  const affected = new Map<string, Vec3>();
  const component = (i: number) => f(f(i / 15) * 2 - 1);
  const step = f(0.3);
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      for (let k = 0; k < 16; k++) {
        if (i && j && k && i < 15 && j < 15 && k < 15) continue;
        const a = component(i), b = component(j), c = component(k);
        const length = Math.sqrt(a * a + b * b + c * c);
        let energy = f(T.explosionPower * f(f(0.7) + f(f(random()) * f(0.6))));
        let p = center.x, q = center.y, r = center.z;
        while (energy > 0) {
          const x = Math.floor(p), y = Math.floor(q), z = Math.floor(r);
          const block = world.getBlock(x, y, z);
          if (block) {
            energy = f(energy - f(f(resistance(block) + step) * step));
            if (energy > 0 && world.isPlaced(x, y, z)) affected.set([x, y, z].join(','), { x, y, z });
          }
          p += a / length * step;
          q += b / length * step;
          r += c / length * step;
          energy = f(energy - f(0.22500001));
        }
      }
    }
  }
  for (const { x, y, z } of affected.values()) world.removeBlock(x, y, z);
}
