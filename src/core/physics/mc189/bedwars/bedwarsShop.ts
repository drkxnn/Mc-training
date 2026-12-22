import { AxisAlignedBB, type Vec3 } from '../aabb';
import { eyePosition, getRotationVector, traceSegment } from '../raycast';
import { center, TEAMS, type BedwarsMap } from './bedwarsMap';
import { applyHotbarLayout, TOOLS, type Equipment, type Fighter, type Resource } from './bedwarsState';

export type Vendor = 'shop' | 'upgrades';
export const SHOP_REACH = 4.5;
export const CATEGORIES = ['Blöcke', 'Waffen', 'Rüstung', 'Werkzeuge', 'Fernkampf', 'Utility'] as const;
type Category = typeof CATEGORIES[number] | 'Team';
export const RESOURCE_NAMES = { iron: 'Eisen', gold: 'Gold', diamond: 'Diamant', emerald: 'Smaragd' };

interface Product {
  name: string;
  category: Category;
  currency: Resource;
  price: number;
  amount?: number;
  item?: Equipment;
  detail?: string;
}
const catalog = {
  wool: { name: 'Wolle', category: 'Blöcke', currency: 'iron', price: 4, amount: 16, item: 'wool' },
  wood: { name: 'Holz', category: 'Blöcke', currency: 'gold', price: 4, amount: 16, item: 'wood' },
  endstone: { name: 'Endstein', category: 'Blöcke', currency: 'iron', price: 24, amount: 12, item: 'endstone' },
  ladder: { name: 'Leiter', category: 'Blöcke', currency: 'iron', price: 4, amount: 8, item: 'ladder' },
  stoneSword: { name: 'Steinschwert', category: 'Waffen', currency: 'iron', price: 10, item: 'sword' },
  ironSword: { name: 'Eisenschwert', category: 'Waffen', currency: 'gold', price: 7, item: 'sword' },
  stick: { name: 'KB-Stick', category: 'Waffen', currency: 'gold', price: 5, item: 'stick', detail: 'Rückstoß I' },
  ironArmor: { name: 'Eisenrüstung', category: 'Rüstung', currency: 'gold', price: 12, detail: 'Permanent' },
  diamondArmor: { name: 'Diamantrüstung', category: 'Rüstung', currency: 'emerald', price: 6, detail: 'Permanent' },
  shears: { name: 'Schere', category: 'Werkzeuge', currency: 'iron', price: 20, item: 'shears', detail: 'Permanent' },
  pickaxe: { name: 'Spitzhacke', category: 'Werkzeuge', currency: 'iron', price: 10, item: 'pickaxe' },
  axe: { name: 'Axt', category: 'Werkzeuge', currency: 'iron', price: 10, item: 'axe' },
  bow: { name: 'Bogen', category: 'Fernkampf', currency: 'gold', price: 12, item: 'bow' },
  arrows: { name: 'Pfeile', category: 'Fernkampf', currency: 'gold', price: 2, amount: 6 },
  fireball: { name: 'Feuerball', category: 'Utility', currency: 'iron', price: 40, amount: 1, item: 'fireball' },
  tnt: { name: 'TNT', category: 'Utility', currency: 'gold', price: 4, amount: 1, item: 'tnt', detail: 'Zünder · 2,5 s' },
  gapple: { name: 'Goldapfel', category: 'Utility', currency: 'gold', price: 3, amount: 1, item: 'gapple', detail: 'Regeneration II und Absorption' },
  pearl: { name: 'Enderperle', category: 'Utility', currency: 'emerald', price: 4, amount: 1, item: 'pearl' },
  sharpness: { name: 'Schärfe I', category: 'Team', currency: 'diamond', price: 4, detail: '+1,25 Schwertschaden' },
  protection: { name: 'Schutz', category: 'Team', currency: 'diamond', price: 2, detail: 'Verringert Schaden' },
  haste: { name: 'Eile', category: 'Team', currency: 'diamond', price: 2, detail: 'Schnellerer Abbau' },
  healPool: { name: 'Heilbrunnen', category: 'Team', currency: 'diamond', price: 1, detail: 'Heilt in der eigenen Basis' },
  trap: { name: "It's a Trap", category: 'Team', currency: 'diamond', price: 1, detail: 'Alarm, Blindheit und Langsamkeit' },
} satisfies Record<string, Product>;

export type ProductId = keyof typeof catalog;
export const PRODUCT_IDS = Object.keys(catalog) as ProductId[];
export const QUICK_BUY = [
  'wool', 'wood', 'endstone', 'stoneSword', 'ironArmor', 'shears',
  'pickaxe', 'axe', 'fireball', 'tnt', 'gapple', 'pearl',
] as const satisfies readonly ProductId[];
export const MATERIAL = { none: '', wood: 'Holz', iron: 'Eisen', gold: 'Gold', diamond: 'Diamant', stone: 'Stein', leather: 'Leder' };
export interface Offer extends Product {
  id: ProductId;
  maxed: boolean;
  missing: number;
}

export function offer({ inventory: inv, upgrades }: Fighter, id: ProductId): Offer {
  const product: Product = { ...catalog[id] };
  let maxed = false;
  switch (id) {
    case 'stoneSword': maxed = inv.sword !== 'wood'; break;
    case 'ironSword': maxed = inv.sword === 'iron'; break;
    case 'ironArmor': maxed = inv.armor !== 'leather'; break;
    case 'diamondArmor': maxed = inv.armor === 'diamond'; break;
    case 'bow': case 'shears': case 'stick': maxed = inv[id]; break;
    case 'axe': case 'pickaxe': {
      const current = TOOLS.indexOf(inv[id]);
      maxed = current === 4;
      product.currency = current < 2 ? 'iron' : 'gold';
      product.price = [10, 10, 3, 6, 6][current];
      product.detail = MATERIAL[TOOLS[Math.min(current + 1, 4)]];
      break;
    }
    case 'sharpness': case 'trap': case 'healPool': maxed = upgrades[id]; break;
    case 'haste': case 'protection': {
      const limit = id === 'haste' ? 2 : 4;
      maxed = upgrades[id] >= limit;
      const next = Math.min(limit - 1, upgrades[id]);
      product.price = 2 ** (next + 1);
      product.name += ' ' + ['I', 'II', 'III', 'IV'][next];
      break;
    }
  }
  return { ...product, id, maxed, missing: Math.max(0, product.price - inv.resources[product.currency]) };
}

function reachable(map: BedwarsMap, side: Fighter, pos: Vec3) {
  const { actor } = side;
  const npc = center(pos);
  if (!actor.alive || Math.hypot(npc.x - actor.posX, npc.y - actor.posY, npc.z - actor.posZ) > SHOP_REACH) return false;
  return !traceSegment(map.world, eyePosition(actor), { ...npc, y: npc.y + 1.15 });
}

export function inReach(map: BedwarsMap, side: Fighter, vendor: Vendor) {
  return TEAMS.some(team => reachable(map, side, map.bases[team][vendor]));
}

export function aimedVendor(map: BedwarsMap, side: Fighter): Vendor | undefined {
  const { actor } = side;
  const dir = getRotationVector(actor.yaw, actor.pitch), start = eyePosition(actor);
  const end = { x: start.x + dir.x * SHOP_REACH, y: start.y + dir.y * SHOP_REACH, z: start.z + dir.z * SHOP_REACH };
  for (const team of TEAMS) {
    for (const vendor of ['shop', 'upgrades'] as const) {
      const pos = map.bases[team][vendor], p = center(pos);
      const box = AxisAlignedBB.fromEntityPos(p.x, p.y, p.z, .83, 1.9);
      if (reachable(map, side, pos) && (box.contains(start) || box.calculateIntercept(start, end))) return vendor;
    }
  }
}

export type Purchase = { ok: false; reason: 'range' | 'maxed' | 'funds' | 'slot' }
  | { ok: true; cost: number; quantity: number; currency: Resource };

/** The bots and the shop overlay both use this transaction, including NPC checks. */
export function buy(map: BedwarsMap, side: Fighter, id: ProductId, bulk = false, slot?: number): Purchase {
  if (slot !== undefined && (!Number.isInteger(slot) || slot < 1 || slot > 9)) return { ok: false, reason: 'slot' };
  const product = offer(side, id);
  const { price, currency, amount, item } = product;
  if (!inReach(map, side, product.category === 'Team' ? 'upgrades' : 'shop')) return { ok: false, reason: 'range' };
  if (product.maxed) return { ok: false, reason: 'maxed' };
  if (product.missing) return { ok: false, reason: 'funds' };
  const { inventory: inv, upgrades } = side;
  const lots = bulk && amount ? Math.floor(inv.resources[currency] / price) : 1;
  const cost = price * lots, quantity = lots * (amount ?? 1);
  inv.resources[currency] -= cost;
  side.stats.spent[currency] += cost;
  switch (id) {
    case 'stoneSword': inv.sword = 'stone'; break;
    case 'ironSword': inv.sword = 'iron'; break;
    case 'ironArmor': inv.armor = 'iron'; break;
    case 'diamondArmor': inv.armor = 'diamond'; break;
    case 'bow': case 'shears': case 'stick': inv[id] = true; break;
    case 'axe': case 'pickaxe': inv[id] = TOOLS[TOOLS.indexOf(inv[id]) + 1]; break;
    case 'sharpness': case 'trap': case 'healPool': upgrades[id] = true; break;
    case 'haste': case 'protection': upgrades[id]++; break;
    default: inv[id] += quantity;
  }
  if (item) applyHotbarLayout(side, item, slot);
  return { ok: true, cost, quantity, currency };
}
