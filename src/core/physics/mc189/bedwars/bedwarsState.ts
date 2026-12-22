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

  constructor(readonly team: Team, readonly actor: LivingEntityState) {}

  get hp() { return Math.max(0, MAX_HP - this.actor.damageTaken); }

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
    const { armor, shears, pickaxe, axe } = this.inventory;
    Object.assign(this.inventory, newInventory(), { armor, shears, pickaxe: downgrade(pickaxe), axe: downgrade(axe) });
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
  interval: number;
  count: number;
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
    if (tick % g.interval === 0) g.count = Math.min(STACK_CAP[g.resource], g.count + 1);
    if (!g.count) continue;
    const blue = pickupDistance(g, sides.blue), red = pickupDistance(g, sides.red);
    if (Math.min(blue, red) > 1.45) continue;
    const recipient = blue === red ? sides[TEAMS[Math.floor(tick / g.interval) % 2]] : blue < red ? sides.blue : sides.red;
    recipient.inventory.resources[g.resource] += g.count;
    recipient.stats.collected[g.resource] += g.count;
    g.count = 0;
  }
}
