import type { Vec3 } from './aabb';
import { BLOCKS, MINING as M, TOOLS } from './constants';
import type { LivingEntityState } from './entities';
import type { BlockState, VoxelWorld } from './world';

const f = Math.fround;
const speeds = {
  wood: TOOLS.woodToolSpeed, stone: TOOLS.stoneToolSpeed,
  iron: TOOLS.ironToolSpeed, gold: 12, diamond: TOOLS.diamondToolSpeed,
};
export type ToolType = 'hand' | 'shears' | `${'pickaxe' | 'axe'}_${keyof typeof speeds}`;
export interface ToolLoadout {
  toolType?: ToolType;
  efficiencyLevel?: number;
  hasteLevel?: number;
  aquaAffinity?: boolean;
}

export interface BlockBroken {
  type: 'blockBroken';
  blockPos: Vec3;
  block: BlockState;
  playerPlaced: boolean;
  isBed: boolean;
  breakDurationTicks: number;
  toolType: ToolType;
}

export interface BreakProgress {
  blockPos: Vec3;
  stage: number;
  curBlockDamageMP: number;
}

/** Extended spec 1.1. Tool speed and harvest permission are separate for obsidian. */
export function blockDamagePerTick(block: BlockState, loadout: ToolLoadout = {}, onGround = true, submerged = false) {
  const { toolType = 'hand', efficiencyLevel: eff = 0, hasteLevel: haste = 0 } = loadout;
  if (!Number.isInteger(eff) || eff < 0 || eff > 5 || !Number.isInteger(haste) || haste < 0 || haste > 2) {
    throw new RangeError('Expected Efficiency 0..5 and Haste 0..2');
  }
  const hardness = f(block.hardness ?? BLOCKS.unbreakableHardness);
  if (hardness < 0) return 0;
  const [tool, tier] = toolType.split('_');
  let speed = TOOLS.handBaseSpeed;
  if (tool === block.tool) speed = tool === 'shears' ? TOOLS.shearsWoolSpeed : speeds[tier as keyof typeof speeds];
  if (speed > M.efficiencyMinBaseSpeedExclusive && eff > 0) speed = f(speed + eff * eff + M.efficiencyFlatBonus);
  speed = f(speed * f(1 + f(haste * M.hasteBonusPerLevel)));
  if (submerged && !loadout.aquaAffinity) speed = f(speed / M.waterSubmergedPenaltyDivisor);
  if (!onGround) speed = f(speed / M.airbornePenaltyDivisor);
  const harvest = block.tool !== 'pickaxe' || (tool === 'pickaxe' && (block.kind !== 'obsidian' || tier === 'diamond'));
  return f(f(speed / hardness) / (harvest ? M.effectiveToolDivisor : M.ineffectiveToolDivisor));
}

export class BlockBreaking {
  blockHitDelay = 0;
  private active?: BreakProgress & { block: BlockState; toolType: ToolType; ticks: number; efficiency: number };

  get progress(): BreakProgress | undefined {
    if (!this.active) return;
    const { blockPos, stage, curBlockDamageMP } = this.active;
    return { blockPos: { ...blockPos }, stage, curBlockDamageMP };
  }

  tick(world: VoxelWorld, player: LivingEntityState, pos: Vec3 | undefined, loadout: ToolLoadout,
    held: boolean, creative: boolean): BlockBroken | undefined {
    if (!pos || (world.canMine && !world.canMine(pos, player))) {
      this.active = undefined;
      return;
    }
    if (this.blockHitDelay > 0) {
      this.blockHitDelay--;
      return;
    }
    const { x, y, z } = pos;
    const block = world.getBlock(x, y, z);
    if (!block || block.hardness === undefined || block.hardness < 0) {
      this.active = undefined;
      return;
    }
    // isSubmergedIn uses the eye cell (source water's 1/9 offset cancels).
    const submerged = !!world.getBlock(Math.floor(player.posX), Math.floor(player.posY + player.eyeHeight),
      Math.floor(player.posZ))?.water;
    const damage = creative ? M.instantBreakThreshold : blockDamagePerTick(block, loadout, player.onGround, submerged);
    const instant = damage >= M.instantBreakThreshold;
    if (!held && !instant) {
      this.active = undefined;
      return;
    }
    const { toolType = 'hand', efficiencyLevel: efficiency = 0 } = loadout;
    let a = this.active;
    if (!a || a.block !== block || a.toolType !== toolType || a.efficiency !== efficiency
      || a.blockPos.x !== x || a.blockPos.y !== y || a.blockPos.z !== z) {
      this.active = a = { blockPos: { ...pos }, block, toolType, efficiency, ticks: 0, stage: 0, curBlockDamageMP: 0 };
    }
    a.ticks++;
    a.curBlockDamageMP = f(a.curBlockDamageMP + damage);
    if (a.curBlockDamageMP < M.instantBreakThreshold) {
      a.stage = Math.trunc(f(a.curBlockDamageMP * M.crackStageScale));
      return;
    }
    this.active = undefined;
    if (creative || a.ticks > 1 || !instant) this.blockHitDelay = M.blockHitDelayTicks;
    const playerPlaced = world.getSurface(x, y, z) === 'player_placed';
    world.removeBlock(x, y, z);
    return { type: 'blockBroken', blockPos: { ...pos }, block, playerPlaced, toolType, breakDurationTicks: a.ticks,
      isBed: block.kind === 'bed_head' || block.kind === 'bed_foot' };
  }
}
