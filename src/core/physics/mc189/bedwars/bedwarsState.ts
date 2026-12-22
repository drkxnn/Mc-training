import type { Vec3 } from '../aabb';
import { TICK } from '../constants';
import { LivingEntityState } from '../entities';
import { center, TEAMS, type Base, type BedwarsMap, type Team } from './bedwarsMap';

export const RESOURCES = ['iron', 'gold', 'diamond', 'emerald'] as const;
export type Resource = typeof RESOURCES[number];
export type Wallet = Record<Resource, number>;
export type ForgeSpeed = 'fast' | 'slow';
export const wallet = (): Wallet => ({ iron: 0, gold: 0, diamond: 0, emerald: 0 });
export const STACK_CAP: Wallet = { iron: 48, gold: 16, diamond: 4, emerald: 4 };
export const MAX_HP = 20;
export const RESPAWN_TICKS = 5 * TICK.ticksPerSecond;
export const CREDIT_TICKS = 10 * TICK.ticksPerSecond;
export const ARMOR_POINTS = { leather: 7, iron: 15, diamond: 20 };
const SWORD_DAMAGE = { wood: 5, stone: 6, iron: 7 };
export const TOOLS = ['none', 'wood', 'iron', 'gold', 'diamond'] as const;
export type ToolTier = typeof TOOLS[number];

export function newInventory() {
  return {
    resources: wallet(),
    armor: 'leather' as keyof typeof ARMOR_POINTS,
    sword: 'wood' as keyof typeof SWORD_DAMAGE,
    pickaxe: 'none' as ToolTier, axe: 'none' as ToolTier,
    shears: false, bow: false, stick: false,
    wool: 0, wood: 0, endstone: 0, ladder: 0, arrows: 0, fireball: 0, tnt: 0, gapple: 0, pearl: 0,
  };
}
export type Inventory = ReturnType<typeof newInventory>;
export const EQUIPMENT = [
  'sword', 'wool', 'pickaxe', 'axe', 'shears', 'bow', 'gapple', 'fireball', 'pearl',
  'wood', 'endstone', 'ladder', 'stick', 'tnt',
] as const;
export type Equipment = typeof EQUIPMENT[number];
export function owns(inv: Inventory, item: Equipment) {
  const value = inv[item];
  return value !== 'none' && !!value;
}

/** Preserve prior choices, prefer the equipment order, or swap into an explicit slot. */
export function applyHotbarLayout(side: Fighter, item: Equipment, slot?: number) {
  if (!owns(side.inventory, item) || (slot !== undefined && (!Number.isInteger(slot) || slot < 1 || slot > 9))) return;
  const slots = side.slots;
  const current = slots.indexOf(item);
  if (slot === undefined && current >= 0) return;
  const preferred = EQUIPMENT.indexOf(item);
  const free = (key: Equipment | null) => !key || !owns(side.inventory, key);
  let dest = slot === undefined
    ? (preferred < 9 && free(slots[preferred]) ? preferred : slots.findIndex(free))
    : slot - 1;
  if (dest < 0) dest = 8; // Other owned items remain available in the inventory.
  if (current >= 0) slots[current] = slots[dest];
  else if (!free(slots[dest])) {
    const spare = slots.findIndex(free);
    if (spare >= 0) slots[spare] = slots[dest];
  }
  slots[dest] = item;
}

export const assignSlot = applyHotbarLayout;

function downgrade(tier: ToolTier) {
  return tier === 'none' ? tier : TOOLS[Math.max(1, TOOLS.indexOf(tier) - 1)];
}

export function spawn(base: Base) {
  const pos = center(base.forge);
  const actor = new LivingEntityState(pos.x, pos.y, pos.z, true);
  actor.yaw = actor.prevYaw = base.team === 'red' ? 180 : 0;
  actor.isPlayer = true;
  return actor;
}

export class Fighter {
  readonly inventory = newInventory();
  readonly upgrades = { sharpness: false, protection: 0, haste: 0, healPool: false, trap: false };
  readonly stats = {
    collected: wallet(), spent: wallet(), looted: wallet(),
    kills: 0, deaths: 0, finals: 0, hits: 0, swings: 0, bedBreakTick: null as number | null,
  };
  bedAlive = true;
  respawnAt: number | null = null;
  lastHitTick = -Infinity;
  absorption = 0;
  absorptionTicks = 0;
  regenTicks = 0;
  eatTicks = 0;
  trapTicks = 0;
  poolTicks = 0;
  readonly slots: (Equipment | null)[] = ['sword', ...Array(8).fill(null)];
  activeSlot = 1;

  constructor(readonly team: Team, readonly actor: LivingEntityState) {}

  get hp() { return Math.max(0, MAX_HP - this.actor.damageTaken); }

  get held() {
    const item = this.slots[this.activeSlot - 1];
    return item && owns(this.inventory, item) ? item : null;
  }

  equip(held: 'sword' | 'stick' | 'other') {
    const sword = held === 'sword';
    this.actor.attackDamage = sword ? SWORD_DAMAGE[this.inventory.sword] : 1;
    this.actor.enchantmentDamage = sword && this.upgrades.sharpness ? 1.25 : 0;
    this.actor.knockbackLevel = held === 'stick' && this.inventory.stick ? 1 : 0;
  }

  mitigate(amount: number, bypassArmor: boolean) {
    // Use fixed protection per level so identical inputs always yield the same damage.
    const armor = bypassArmor ? 1 : 1 - ARMOR_POINTS[this.inventory.armor] / 25;
    const reduced = amount * armor * (1 - this.upgrades.protection * .12);
    const absorbed = Math.min(this.absorption, reduced);
    this.absorption -= absorbed;
    return reduced - absorbed;
  }

  die() {
    this.actor.alive = false;
    this.stats.deaths++;
    this.lastHitTick = -Infinity;
    this.absorption = 0;
    this.absorptionTicks = this.regenTicks = this.eatTicks = this.trapTicks = this.poolTicks = 0;
    this.actor.blind = false;
    const { armor, shears, pickaxe, axe } = this.inventory;
    Object.assign(this.inventory, newInventory(), { armor, shears, pickaxe: downgrade(pickaxe), axe: downgrade(axe) });
    this.slots.fill(null);
    this.slots[0] = 'sword';
    this.activeSlot = 1;
    for (const item of ['shears', 'pickaxe', 'axe'] as const) assignSlot(this, item);
  }

  resetActor(base: Base) {
    // Keep references held by physics, projectiles, renderer and recorder.
    const { id, mitigateDamage, maxHurtResistantTime } = this.actor;
    Object.assign(this.actor, spawn(base), { id, mitigateDamage, maxHurtResistantTime });
    this.respawnAt = null;
    this.equip('sword');
  }
}

export interface Generator {
  pos: Vec3;
  resource: Resource;
  /** Tier I interval in ticks, also used to reconstruct earlier tiers during playback. */
  readonly interval: number;
  count: number;
}

const minute = 60 * TICK.ticksPerSecond;
export const GENERATOR_EVENTS = [
  { tick: 3 * minute, resource: 'diamond', tier: 'II' },
  { tick: 6 * minute, resource: 'emerald', tier: 'II' },
  { tick: 9 * minute, resource: 'diamond', tier: 'III' },
  { tick: 12 * minute, resource: 'emerald', tier: 'III' },
] as const;

const thresholds = {
  diamond: [GENERATOR_EVENTS[0].tick, GENERATOR_EVENTS[2].tick],
  emerald: [GENERATOR_EVENTS[1].tick, GENERATOR_EVENTS[3].tick],
} as const;

export function nextGeneratorEvent(tick: number) {
  return GENERATOR_EVENTS.find(event => event.tick > tick);
}

export function generatorTier(resource: Resource, tick: number) {
  if (resource === 'iron' || resource === 'gold') return 'I';
  const [second, third] = thresholds[resource];
  return tick >= third ? 'III' : tick >= second ? 'II' : 'I';
}

// Two work units per base tick, then three and four. Carry unfinished drops across
// upgrades so neither the tier change nor seeking a replay creates a free item.
function generatorWork(resource: Resource, tick: number) {
  if (resource === 'iron' || resource === 'gold') return 2 * tick;
  const [second, third] = thresholds[resource];
  return 2 * tick + Math.max(0, tick - second) + Math.max(0, tick - third);
}

export function ticksUntilDrop({ resource, interval }: Generator, tick: number) {
  tick = Math.floor(tick);
  if (resource === 'iron' || resource === 'gold') return interval - tick % interval;
  const [second, third] = thresholds[resource];
  const goal = (Math.floor(generatorWork(resource, tick) / (2 * interval)) + 1) * 2 * interval;
  const due = goal <= 2 * second ? goal / 2
    : goal <= 3 * third - second ? (goal + second) / 3 : (goal + second + third) / 4;
  return Math.ceil(due) - tick;
}

export interface ArenaFixtures {
  bases: Record<Team, Base>;
  generators: readonly Generator[];
}

export function makeGenerators(map: BedwarsMap, speed: ForgeSpeed, timing: Partial<Wallet> = {}) {
  const intervals = { iron: speed === 'fast' ? 10 : 25, gold: 80, diamond: 600, emerald: 1100, ...timing };
  const make = (pos: Vec3, resource: Resource): Generator => {
    const interval = intervals[resource];
    if (!Number.isSafeInteger(interval) || interval < 1) throw new RangeError('Invalid generator interval');
    return { pos, resource, interval, count: 0 };
  };
  return [
    ...TEAMS.flatMap(t => [make(map.bases[t].forge, 'iron'), make(map.bases[t].forge, 'gold')]),
    ...map.diamonds.map(p => make(p, 'diamond')), ...map.emeralds.map(p => make(p, 'emerald')),
  ];
}

function pickupDistance(g: Generator, { actor }: Fighter) {
  if (!actor.alive || Math.abs(g.pos.y - actor.posY) > 1.25) return Infinity;
  return Math.hypot(g.pos.x + .5 - actor.posX, g.pos.z + .5 - actor.posZ);
}

export function tickGenerators(generators: Generator[], sides: Record<Team, Fighter>, tick: number) {
  for (const g of generators) {
    const drops = Math.floor(generatorWork(g.resource, tick) / (2 * g.interval));
    if (drops > Math.floor(generatorWork(g.resource, tick - 1) / (2 * g.interval))) {
      g.count = Math.min(STACK_CAP[g.resource], g.count + 1);
    }
    if (!g.count) continue;
    const blue = pickupDistance(g, sides.blue), red = pickupDistance(g, sides.red);
    if (Math.min(blue, red) > 1.45) continue;
    const recipient = blue === red ? sides[TEAMS[drops % 2]] : blue < red ? sides.blue : sides.red;
    recipient.inventory.resources[g.resource] += g.count;
    recipient.stats.collected[g.resource] += g.count;
    g.count = 0;
  }
}
