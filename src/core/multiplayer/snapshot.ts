import { ARMOR_POINTS, BedwarsMatch, newInventory, type Equipment, type Fighter, type Team } from '../physics/mc189/bedwars';
import type { LivingEntityState } from '../physics/mc189/entities';
import type { BlockJournal } from './blocks';
import type { Match } from './match';
import type { NetworkVector, PlayerState, ProjectileSnapshot, TeamState, WorldSnapshot } from './types';

const position = (p: Pick<LivingEntityState, 'posX' | 'posY' | 'posZ'>): NetworkVector => [p.posX, p.posY, p.posZ];
const velocity = (p: Pick<LivingEntityState, 'motionX' | 'motionY' | 'motionZ'>): NetworkVector => [p.motionX, p.motionY, p.motionZ];

function playerState(match: Match, team: Team): PlayerState {
  const local = team === 'blue', actor = local ? match.player : match.entities[0];
  const side = match instanceof BedwarsMatch ? match.sides[team] : null;
  const inventory = side ? { ...side.inventory, resources: { ...side.inventory.resources } } : newInventory();
  const slots: (Equipment | null)[] = side ? [...side.slots] : ['sword', ...Array(8).fill(null)];
  if (!(match instanceof BedwarsMatch)) {
    inventory.wool = match.remaining[team];
    if (inventory.wool) slots[1] = 'wool';
  }
  const elapsed = match.tickCount - match.swingTick;
  return {
    position: position(actor), velocity: velocity(actor), yaw: actor.yaw, pitch: actor.pitch, alive: actor.alive,
    hp: side?.hp ?? Math.max(0, 20 - actor.damageTaken), armor: side ? ARMOR_POINTS[inventory.armor] : 0,
    absorption: side?.absorption ?? 0, hurtTime: actor.hurtTime, hurtResistantTime: actor.hurtResistantTime,
    swing: local ? (elapsed < 6 ? (elapsed + 1) / 6 : 0) : actor.swingProgress ?? 0,
    onGround: actor.onGround, isCollidedHorizontally: actor.isCollidedHorizontally,
    isSprinting: actor.isSprinting, isSneaking: actor.isSneaking, isBlocking: actor.isBlocking,
    isUsingItem: actor.isUsingItem, isDrawingBow: actor.isDrawingBow, bowChargeTicks: actor.bowChargeTicks,
    jumpTicks: actor.jumpTicks, jumpMovementFactor: actor.jumpMovementFactor, sprintToggleTimer: actor.sprintToggleTimer,
    sprintTicksLeft: actor.sprintTicksLeft, previousForward: actor.previousForward, pendingKnockback: actor.pendingKnockback,
    blind: actor.blind, fallDistance: actor.fallDistance, selectedSlot: side?.activeSlot ?? match.playerFrame(actor)?.selectedSlot ?? 1,
    inventory, slots,
  };
}

function teamState({ bedAlive, respawnAt, trapTicks, upgrades, stats }: Fighter): TeamState {
  return { bedAlive, respawnAt, trapTicks, upgrades: { ...upgrades },
    kills: stats.kills, finals: stats.finals, bedBreakTick: stats.bedBreakTick };
}

export function captureSnapshot(match: Match, changes: BlockJournal, lastInputTick: number): WorldSnapshot {
  const bw = match instanceof BedwarsMatch ? match : null;
  const projectiles: ProjectileSnapshot[] = match.projectiles.map(p => ({
    id: p.id, type: p.type, owner: p.owner === match.player ? 'blue' : 'red',
    position: position(p), velocity: velocity(p), inGround: p.inGround, fuse: 0,
  }));
  for (const tnt of match.primedTnt) projectiles.push({
    id: tnt.id, type: 'tnt', owner: match.tntOwner(tnt) === match.player ? 'blue' : 'red',
    position: position(tnt), velocity: velocity(tnt), inGround: tnt.onGround, fuse: tnt.fuse,
  });
  return {
    tick: match.tickCount, baseTick: changes.baseTick, lastInputTick,
    players: [playerState(match, 'blue'), playerState(match, 'red')],
    blocks: changes.capture(match.tickCount), projectiles, winner: match.winner,
    bedwars: bw ? { blue: teamState(bw.sides.blue), red: teamState(bw.sides.red) } : null,
    generatorDrops: bw?.generators.map(g => [g.pos.x, g.pos.y, g.pos.z, g.resource, g.count]) ?? [],
  };
}
