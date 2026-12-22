import type { BlockState } from '../world';
import { eyePosition, traceSegment } from '../raycast';
import { LivingEntityState } from '../entities';
import { predictEnderPearlTrajectory } from '../projectiles';
import { center, defenseCells, type Base } from './bedwarsMap';
import type { BedwarsMatch } from './bedwarsMatch';
import type { Equipment, Fighter } from './bedwarsState';
import { offer, type ProductId } from './bedwarsShop';
import { distanceXZ, walkable } from './bedwarsPath';
import { facePoint } from './bedwarsNavigation';

export const styles = [
  { reaction: 12, shop: 10, place: 17, iron: 8 },
  { reaction: 9, shop: 8, place: 13, iron: 8 },
  { reaction: 6, shop: 5, place: 9, iron: 18 },
  { reaction: 4, shop: 4, place: 7, iron: 18 },
  { reaction: 2, shop: 3, place: 5, iron: 8 },
] as const;

export const bedCenter = (base: Base) => ({ ...center(base.bed[1]), y: base.bed[1].y + .28 });

export function approachCell(match: BedwarsMatch) {
  const z = match.map.bases.blue.bed[1].z, side = match.sides.red.actor.posX < 0 ? -1 : 1;
  for (let y = 1; y <= match.map.limits.maxY + 1; y++) {
    for (const x of [side, -side, side * 2, -side * 2, 0]) {
      const cell = { x, y, z: z + (Math.abs(x) === 2 ? 1 : 2) };
      if (walkable(match.world, cell)) return cell;
    }
  }
  return match.map.bases.blue.forge;
}

export function pearlAim(match: BedwarsMatch) {
  const { actor } = match.sides.red;
  const probe = new LivingEntityState(actor.posX, actor.posY, actor.posZ);
  probe.isSneaking = true;
  const z = match.map.bases.blue.forge.z;
  probe.yaw = facePoint(actor, { x: 2.5, y: 1, z: z + 4 }).yaw;
  for (const pitch of [0, -2, 2, -4, 4]) {
    probe.pitch = pitch;
    const { impact } = predictEnderPearlTrajectory({ world: match.world, player: probe }, 24);
    const dest = impact?.teleportPos;
    if (dest && impact?.face === 'UP' && Math.abs(dest.z - z) < 4.8 && Math.abs(dest.x - .5) < 4.5
      && walkable(match.world, { x: Math.floor(dest.x), y: 1, z: Math.floor(dest.z) })) {
      return { yaw: probe.yaw, pitch };
    }
  }
}

export function missingCover(match: BedwarsMatch, layer: 1 | 2) {
  const { world } = match;
  return defenseCells(match.map.bases.red, layer).filter(p =>
    !world.getBlock(p.x, p.y, p.z) && world.canPlace?.(p) !== false);
}

export function visibleDefense(match: BedwarsMatch) {
  const bed = match.map.bases.blue;
  const hit = traceSegment(match.world, eyePosition(match.sides.red.actor), bedCenter(bed));
  if (!hit) return;
  const p = hit.blockPos;
  if (Math.abs(p.z - bed.bed[1].z) > 3 || !match.world.isPlaced(p.x, p.y, p.z)) return;
  return match.world.getBlock(p.x, p.y, p.z)?.tool;
}

export function bestTool(side: Fighter, material: BlockState): Equipment | null {
  const key = material.tool;
  if (key === 'shears') return side.inventory.shears ? key : null;
  if (key && side.inventory[key] !== 'none') return key;
  return null;
}

/** One affordable purchase per decision. Save blocks for the bridge before considering luxuries. */
export function nextPurchase(side: Fighter, level: number, tool: BlockState['tool'], repair: boolean) {
  const inv = side.inventory;
  const wants: ProductId[] = [];
  if (inv.wool < 32) wants.push('wool');
  wants.push('sharpness', 'protection', 'trap', 'healPool');
  if (level >= 3) wants.push('diamondArmor');
  if (level >= 3 && !inv.pearl) wants.push('pearl');
  wants.push('ironArmor', 'ironSword');
  if (tool && level > 0 && (tool === 'shears' || inv[tool] === 'none')) wants.push(tool);
  if (level >= 2 && !inv.fireball && inv.sword !== 'wood') wants.push('fireball');
  if (level > 0) wants.push('stoneSword');
  if (level >= 3 && repair && !inv.endstone && !inv.wood) wants.push('endstone', 'wood');
  if (level >= 3 && inv.wool < 48) wants.push('wool');
  if (level >= 1 && !inv.tnt && tool) wants.push('tnt');
  if (!inv.gapple) wants.push('gapple');
  if (!inv.fireball) wants.push('fireball');
  if (level >= 2 && inv.pickaxe === 'none') wants.push('pickaxe');
  if (level >= 3 && !inv.shears) wants.push('shears');
  if (level >= 2 && !inv.tnt) wants.push('tnt');
  return wants.find(id => {
    const product = offer(side, id);
    return !product.maxed && !product.missing;
  });
}

/** Only branch off the attack route for a useful stack or a generator about to drop. */
export function gemTrip(match: BedwarsMatch, level: number) {
  const { red } = match.sides;
  if (level < 2 || Math.abs(red.actor.posZ - .5) > 5 || red.inventory.wool < 10) return [];
  const gems = (kind: 'diamond' | 'emerald') => match.generators.filter(g => g.resource === kind)
    .sort((a, b) => distanceXZ(red.actor, a.pos) - distanceXZ(red.actor, b.pos));
  const emeralds = gems('emerald');
  if (level >= 3 && emeralds[0].count + emeralds[1].count >= 4) return emeralds;
  const diamonds = gems('diamond');
  const untilDrop = diamonds[0].interval - match.tickCount % diamonds[0].interval;
  if (diamonds.some(g => g.count) || (match.map.id === 'standard' && untilDrop <= 245)) return diamonds;
  return [];
}
