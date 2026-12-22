import type { ToolLoadout, ToolType } from '../breaking';
import type { TickInput } from '../simulation';
import { ENDSTONE, ladderBlock, WOOD_PLANKS, type BlockState } from '../world';
import { inBase, teamWool, type Base } from './bedwarsMap';
import type { Equipment, Fighter } from './bedwarsState';

export const EAT_TICKS = 32;
export const BLIND_TICKS = 8 * 20;
export type MaterialItem = 'wool' | 'wood' | 'endstone' | 'ladder';

export function blockFor(side: Fighter, item: Equipment | null): BlockState | undefined {
  switch (item) {
    case 'wool': return teamWool(side.team);
    case 'wood': return { ...WOOD_PLANKS, tint: 0xc98e52 };
    case 'endstone': return { ...ENDSTONE, tint: 0xe7df96 };
    case 'ladder': return ladderBlock('north');
  }
}

export function toolFor(side: Fighter, item: Equipment | null): ToolLoadout {
  const loadout: ToolLoadout = { toolType: 'hand', hasteLevel: side.upgrades.haste, efficiencyLevel: 0 };
  if (item === 'shears' && side.inventory.shears) loadout.toolType = 'shears';
  if (item === 'axe' || item === 'pickaxe') {
    const tier = side.inventory[item];
    if (tier !== 'none') {
      loadout.toolType = (item + '_' + tier) as ToolType;
      loadout.efficiencyLevel = { wood: 1, iron: 2, gold: 2, diamond: 3 }[tier];
    }
  }
  return loadout;
}

export function tickEffects(side: Fighter, home: Base) {
  if (side.absorptionTicks > 0 && --side.absorptionTicks === 0) side.absorption = 0;
  if (side.trapTicks > 0 && --side.trapTicks === 0) side.actor.blind = false;
  const { actor } = side;
  const heal = () => { actor.damageTaken = Math.max(0, actor.damageTaken - 1); };
  if (side.regenTicks > 0 && --side.regenTicks % 25 === 0) heal();
  if (side.upgrades.healPool && inBase(home, { x: actor.posX, y: actor.posY, z: actor.posZ })) {
    if (++side.poolTicks % 50 === 0) heal();
  } else side.poolTicks = 0;
}

export function eatApple(side: Fighter, held: boolean) {
  if (!held || !side.actor.alive || !side.inventory.gapple) {
    side.eatTicks = 0;
    return false;
  }
  if (++side.eatTicks === EAT_TICKS) {
    side.eatTicks = 0;
    side.inventory.gapple--;
    side.absorption = 4;
    side.absorptionTicks = 120 * 20;
    side.regenTicks = 5 * 20;
  }
  return true;
}

/** Never pass an arbitrary item or enchantment from input through to the simulation. */
export function equippedInput(side: Fighter, input: TickInput): TickInput {
  const item = side.held;
  const clicks = input.useClicks;
  const using = !!input.useHeld || !!(typeof clicks === 'number' ? clicks : clicks?.length);
  const eating = eatApple(side, item === 'gapple' && using);
  side.equip(item === 'sword' || item === 'stick' ? item : 'other');
  const tool = toolFor(side, item);
  let heldItem: TickInput['heldItem'] = tool.toolType;
  switch (item) {
    case 'wool': case 'wood': case 'endstone': heldItem = 'block'; break;
    case 'pearl': heldItem = 'ender_pearl'; break;
    case 'stick': heldItem = 'kb_stick'; break;
    case 'bow': if (side.inventory.arrows > 0) heldItem = 'bow'; break;
    case 'fireball': case 'tnt': case 'ladder': case 'sword': heldItem = item; break;
  }
  const slow = side.trapTicks > 0 ? .7 : 1;
  return {
    ...input, ...tool, heldItem, knockbackEnchantLevel: side.actor.knockbackLevel,
    moveForward: (input.moveForward ?? 0) * slow, moveStrafe: (input.moveStrafe ?? 0) * slow,
    sprint: !!input.sprint && slow === 1,
    attackClicks: eating ? 0 : input.attackClicks, attackHeld: !eating && input.attackHeld,
    useItem: eating,
    useClicks: typeof clicks === 'number' ? Math.min(clicks, 1) : clicks?.slice(0, 1),
    useHeld: item !== 'pearl' && item !== 'tnt' && item !== 'fireball' && input.useHeld,
  };
}
