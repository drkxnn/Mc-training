import type { TickInput } from '../physics/mc189';

export const HOTBAR_ITEMS = ['hand', 'sword', 'blocks', 'bow', 'ender_pearl', 'snowball', 'fireball',
  'wool', 'endstone', 'wood_sword', 'stone_sword', 'iron_sword',
  'shears', 'pickaxe', 'axe', 'kb_stick', 'ladder', 'water_bucket', 'empty_bucket', 'tnt', 'gapple'] as const;
export type Item = typeof HOTBAR_ITEMS[number];
export interface Hotbar {
  items: readonly Item[];
  active: number; // one-based
  counts?: readonly (number | undefined)[];
  target?: number | null;
  names?: readonly string[];
}
export function icon(item: NonNullable<TickInput['heldItem']> | 'blocks'): Item {
  if (item === 'block') return 'blocks';
  if (item.startsWith('pickaxe_')) return 'pickaxe';
  if (item.startsWith('axe_')) return 'axe';
  return item as Item;
}
export function loadout(items: (Parameters<typeof icon>[0] | 'empty_bucket')[], active = 1, counts?: Hotbar['counts']): Hotbar {
  return { items: items.map(i => i === 'empty_bucket' ? i : icon(i)), active, counts };
}
export function pearlBar(slots: { swordSlot: number; pearlSlot: number; blocksSlot: number }, active: number): Hotbar {
  const items = Array<Item>(9).fill('hand');
  items[slots.swordSlot - 1] = 'sword';
  items[slots.pearlSlot - 1] = 'ender_pearl';
  items[slots.blocksSlot - 1] = 'blocks';
  return { items, active };
}
export function projectileBar(mode: string, weapon: string, selected: 'bow' | 'snowball' | 'fireball'): Hotbar {
  if (mode === 'fireball-deflect') return loadout(['sword']);
  const items = ['bow', 'snowball', 'fireball'] as const;
  return weapon === 'mix' ? loadout([...items], items.indexOf(selected) + 1) : loadout([selected]);
}
export function held(bar: Hotbar): Item {
  return bar.counts?.[bar.active - 1] === 0 ? 'hand' : bar.items[bar.active - 1] ?? 'hand';
}
