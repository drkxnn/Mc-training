import type { BlockState } from '../world';
import { eyePosition, traceSegment } from '../raycast';
import { LivingEntityState } from '../entities';
import { predictEnderPearlTrajectory } from '../projectiles';
import { center, defenseCells, opponent, type Base, type Team } from './bedwarsMap';
import type { BedwarsMatch } from './bedwarsMatch';
import { ticksUntilDrop, type Equipment, type Fighter } from './bedwarsState';
import { offer, type ProductId } from './bedwarsShop';
import { directions, distanceXZ, footCell, walkable } from './bedwarsPath';
import { facePoint } from './bedwarsNavigation';

export const styles = [
  { reaction: 12, shop: 10, place: 17, iron: 8 },
  { reaction: 9, shop: 8, place: 13, iron: 8 },
  { reaction: 6, shop: 5, place: 9, iron: 18 },
  { reaction: 4, shop: 4, place: 7, iron: 18 },
  { reaction: 2, shop: 3, place: 5, iron: 8 },
] as const;

export const bedCenter = (base: Base) => ({ ...center(base.bed[1]), y: base.bed[1].y + .28 });

export function approachCell(match: BedwarsMatch, team: Team) {
  const z = match.map.bases[opponent(team)].bed[1].z, side = match.sides[team].actor.posX < 0 ? -1 : 1;
  for (let y = 1; y <= match.map.limits.maxY + 1; y++) {
    for (const x of [side, -side, side * 2, -side * 2, 0]) {
      const cell = { x, y, z: z + (team === 'red' ? 1 : -1) * (Math.abs(x) === 2 ? 1 : 2) };
      if (walkable(match.world, cell)) return cell;
    }
  }
  return match.map.bases[opponent(team)].forge;
}

export function pearlAim(match: BedwarsMatch, team: Team) {
  const { actor } = match.sides[team];
  const probe = new LivingEntityState(actor.posX, actor.posY, actor.posZ);
  probe.isSneaking = true;
  const z = match.map.bases[opponent(team)].forge.z;
  probe.yaw = facePoint(actor, { x: 2.5, y: 1, z: z + (team === 'red' ? 4 : -4) }).yaw;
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

export function missingCover(match: BedwarsMatch, layer: 1 | 2, team: Team) {
  const { world } = match;
  return defenseCells(match.map.bases[team], layer).filter(p =>
    !world.getBlock(p.x, p.y, p.z) && world.canPlace?.(p) !== false);
}

export function visibleDefense(match: BedwarsMatch, team: Team) {
  const bed = match.map.bases[opponent(team)];
  const hit = traceSegment(match.world, eyePosition(match.sides[team].actor), bedCenter(bed));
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

/** Narrow or damaged player-built lane, independent of the wool color. */
export function onBridge(match: BedwarsMatch, actor: LivingEntityState) {
  const { x, y, z } = footCell(actor);
  if (!match.world.isPlaced(x, y - 1, z)) return false;
  return directions.filter(d => match.world.getBlock(x + d.x, y - 1, z + d.z)?.solid).length <= 3;
}

/** One affordable purchase per decision. Save blocks for the bridge before considering luxuries. */
export function nextPurchase(side: Fighter, level: number, tool: BlockState['tool'], repair: boolean,
  pressure = 0, bridgeFight = false) {
  const inv = side.inventory;
  const wants: ProductId[] = [];
  if (inv.wool < 32) wants.push('wool');
  wants.push('sharpness');
  if (side.upgrades.protection < 2) wants.push('protection');
  if (side.bedAlive && pressure >= 2) wants.push('trap');
  if (side.upgrades.protection >= 2) wants.push('protection');
  if (side.bedAlive && pressure) wants.push('healPool');
  if (level >= 3) wants.push('diamondArmor');
  if (level >= 3 && !inv.pearl) wants.push('pearl');
  wants.push('ironArmor');
  if (tool && level > 0 && (tool === 'shears' || inv[tool] === 'none')) wants.push(tool);
  if (level >= 2 && bridgeFight && !inv.fireball) wants.push('fireball');
  if (level >= 3 && tool && !inv.tnt) wants.push('tnt');
  if (level >= 3 && repair && !inv.endstone && !inv.wood) wants.push('endstone', 'wood');
  if ((side.hp < 16 || pressure || bridgeFight) && !inv.gapple) wants.push('gapple');
  wants.push('ironSword');
  if (level > 0) wants.push('stoneSword');
  if (level >= 3 && inv.wool < 48) wants.push('wool');
  if (level >= 1 && !inv.tnt && tool) wants.push('tnt');
  if (!inv.gapple) wants.push('gapple');
  if (!inv.fireball) wants.push('fireball');
  if (level >= 2 && inv.pickaxe === 'none') wants.push('pickaxe');
  if (level >= 3 && !inv.shears) wants.push('shears');
  if (side.bedAlive && side.upgrades.sharpness) wants.push('trap', 'healPool');
  if (level >= 2 && !inv.tnt) wants.push('tnt');
  return wants.find(id => {
    const product = offer(side, id);
    return !product.maxed && !product.missing;
  });
}

/** Only branch off the attack route for a useful stack or a generator about to drop. */
export function gemTrip(match: BedwarsMatch, level: number, team: Team) {
  const side = match.sides[team];
  if (level < 2 || Math.abs(side.actor.posZ - .5) > 5 || side.inventory.wool < 10) return [];
  const gems = (kind: 'diamond' | 'emerald') => match.generators.filter(g => g.resource === kind)
    .sort((a, b) => distanceXZ(side.actor, a.pos) - distanceXZ(side.actor, b.pos));
  const emeralds = gems('emerald');
  if (level >= 3 && emeralds[0].count + emeralds[1].count >= 4) return emeralds;
  const diamonds = gems('diamond');
  const untilDrop = ticksUntilDrop(diamonds[0], match.tickCount);
  if (diamonds.some(g => g.count) || (match.map.id === 'standard' && untilDrop <= 245)) return diamonds;
  return [];
}
