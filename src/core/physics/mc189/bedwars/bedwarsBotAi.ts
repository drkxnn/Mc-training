import type { Vec3 } from '../aabb';
import { smartBotSkills, type SmartBotSkill } from '../botAi';
import { BlockBreaking } from '../breaking';
import type { MovementInput } from '../entities';
import { eyePosition, traceSegment } from '../raycast';
import { SOLID_BLOCK, type BlockState } from '../world';
import { blockFor, eatApple, toolFor, type MaterialItem } from './bedwarsItems';
import { center, inBase } from './bedwarsMap';
import type { BedwarsMatch } from './bedwarsMatch';
import { BedwarsNavigator, botRay, facePoint, placementAim, placeFromInventory } from './bedwarsNavigation';
import { distanceXZ, footCell, walkable } from './bedwarsPath';
import { buy, inReach } from './bedwarsShop';
import type { Fighter, Generator } from './bedwarsState';
import { approachCell, bedCenter, bestTool, gemTrip, missingCover, nextPurchase, pearlAim, styles, visibleDefense } from './bedwarsStrategy';

export type BedwarsBotState =
  | 'GATHER_GEN' | 'BUY_SHOP' | 'DEFEND_BED' | 'BRIDGE_AND_NAVIGATE'
  | 'COLLECT_DIAMONDS_OR_MID' | 'ATTACK_OPPONENT_BED' | 'DEFEND_OWN_BASE' | 'COMBAT';

type Action = { kind: 'place'; dest: Vec3; item: MaterialItem }
  | { kind: 'mine' | 'fireball' | 'tnt' | 'pearl' };

function canFightHere({ player, world, sides: { red: { actor } } }: BedwarsMatch, distance: number) {
  if (distance > 7 || traceSegment(world, eyePosition(actor), eyePosition(player))) return false;
  if (distance < 3.2) return true;
  // Do not hand a void crossing off to a controller designed to stop at the edge.
  const floor = Math.floor(actor.posY - .01);
  for (let d = .5; d < distance - .3; d += .5) {
    const x = Math.floor(actor.posX + (player.posX - actor.posX) * d / distance);
    const z = Math.floor(actor.posZ + (player.posZ - actor.posZ) * d / distance);
    if (![floor, floor - 1, floor + 1].some(y => world.getBlock(x, y, z)?.solid)) return false;
  }
  return true;
}

function pursuitGoal(match: BedwarsMatch) {
  const pos = footCell(match.player);
  for (let radius = 0; radius <= 2; radius++) {
    for (let dy = 0; dy >= -3; dy--) {
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        const cell = { x: pos.x + dx, y: pos.y + dy, z: pos.z + dz };
        if (walkable(match.world, cell)) return cell;
      }
    }
  }
  return match.map.bases.blue.forge;
}

/** One decision per tick. Interactions are validated against the post-movement ray. */
export class BedwarsBotAi {
  readonly level: number;
  readonly style: typeof styles[number];
  readonly nav = new BedwarsNavigator();
  readonly breaking = new BlockBreaking();
  readonly stats = { purchases: 0, defense: 0, bridge: 0, blockIn: 0, mined: 0, hits: 0 };
  state: BedwarsBotState = 'GATHER_GEN';
  smart = false;
  movement: MovementInput = {};
  private action?: Action;
  private nextBuy = 0;
  private nextBuild = 0;
  private nextTrip = 0;
  private nextRepair = 0;
  private threatSince?: number;
  private seenSince?: number;
  private leaving = false;
  private shopping = false;
  private covering = false;
  private layer: 1 | 2 = 1;
  private station = 0;
  private returning = false;
  private trip: Generator[] = [];
  private targetStock = 0;
  private knownTool?: BlockState['tool'];
  private blockIn = 0;
  private combatSince = 0;
  private noCombatUntil = 0;

  constructor(readonly skill: SmartBotSkill) {
    this.level = smartBotSkills.indexOf(skill);
    this.style = styles[this.level];
  }

  resetLife() {
    this.leaving = this.shopping = this.covering = this.returning = this.smart = false;
    this.threatSince = this.seenSince = undefined;
    this.trip = [];
    this.blockIn = this.nextBuy = this.nextBuild = this.noCombatUntil = 0;
    this.nav.reset();
    this.breaking.blockHitDelay = 0;
    this.state = 'GATHER_GEN';
  }

  plan(match: BedwarsMatch) {
    this.smart = false;
    this.action = undefined;
    const red = match.sides.red;
    if (!red.actor.alive) {
      this.movement = {};
      return;
    }
    red.equip('sword');
    red.actor.heldItem = 'sword';
    this.movement = this.decide(match, red);
    if (!this.smart && red.trapTicks > 0) {
      this.movement.moveForward = (this.movement.moveForward ?? 0) * .7;
      this.movement.moveStrafe = (this.movement.moveStrafe ?? 0) * .7;
      this.movement.sprint = false;
    }
    if (!this.smart) this.movement.useItem ??= false;
  }

  private decide(match: BedwarsMatch, side: Fighter): MovementInput {
    const { tickCount: tick, map, player, sides: { blue } } = match;
    const { inventory: inv, actor } = side;
    const home = map.bases.red;
    const enemy = player.alive && player.posY > -1;
    const threat = enemy && (inBase(home, { x: player.posX, y: player.posY, z: player.posZ })
      || distanceXZ(player, home.bed[1]) < 6);
    this.threatSince = threat ? this.threatSince ?? tick : undefined;
    const distance = Math.hypot(player.posX - actor.posX, player.posZ - actor.posZ, player.posY - actor.posY);
    const spotted = enemy && distance < (actor.blind ? 3 : 7);
    this.seenSince = spotted ? this.seenSince ?? tick : undefined;
    if (tick % this.style.reaction === 0 && !actor.blind) this.knownTool = visibleDefense(match) ?? this.knownTool;

    if ((side.eatTicks || (side.hp <= 11 && !side.regenTicks && inv.gapple)) && eatApple(side, true)) {
      actor.heldItem = 'gapple';
      return { sneak: true, useItem: true };
    }
    if (enemy && !actor.blind && inv.fireball && distance > 4.5 && distance < 13 &&
      !match.getFireballCooldownTicks(actor) && !traceSegment(match.world, eyePosition(actor), eyePosition(player))) {
      this.action = { kind: 'fireball' };
      actor.heldItem = 'fireball';
      return { ...facePoint(actor, { x: player.posX, y: player.posY + .75, z: player.posZ }), sneak: true };
    }
    if (this.seenSince !== undefined && tick - this.seenSince >= this.style.reaction &&
      tick >= this.noCombatUntil && canFightHere(match, distance)) {
      if (this.state !== 'COMBAT' || distance <= 3.3) this.combatSince = tick;
      if (tick - this.combatSince < 50) {
        this.smart = true;
        this.state = 'COMBAT';
        return {};
      }
      this.noCombatUntil = tick + 20;
      this.nav.reset();
    }
    if (this.threatSince !== undefined && tick - this.threatSince >= (blue.trapTicks ? 1 : this.style.reaction)) {
      this.state = 'DEFEND_OWN_BASE';
      return this.travel(match, pursuitGoal(match));
    }

    if (!this.leaving || this.returning) return this.home(match, side);
    if (side.bedAlive && tick >= this.nextRepair && distanceXZ(actor, home.forge) < 6 &&
        inv.wool >= 24 && missingCover(match, 1).length) this.covering = true;
    if (this.covering && side.bedAlive) return this.defend(match, side);
    if (!this.trip.length && tick >= this.nextTrip && blue.bedAlive) {
      this.trip = gemTrip(match, this.level);
      if (this.trip.length) this.targetStock = inv.resources[this.trip[0].resource];
    }
    if (this.trip.length && blue.bedAlive) return this.collect(match, side);

    const bed = map.bases.blue;
    if (blue.bedAlive && distanceXZ(actor, bed.bed[1]) <= (this.level >= 3 ? 2.55 : 3.65)) return this.attackBed(match, side);
    this.state = 'BRIDGE_AND_NAVIGATE';
    if (inv.pearl && this.level >= 3 && actor.onGround && actor.posZ < 1 && actor.posZ > -5) {
      const aim = pearlAim(match);
      if (aim) {
        this.action = { kind: 'pearl' };
        actor.heldItem = 'ender_pearl';
        return { ...aim, sneak: true };
      }
    }
    if (!blue.bedAlive) return this.travel(match, pursuitGoal(match));
    return this.travel(match, approachCell(match));
  }

  private travel(match: BedwarsMatch, goal: Vec3): MovementInput {
    const cmd = this.nav.navigate(match, goal, this.level);
    if (cmd.place) this.queueBlock(match, cmd.place, 'wool');
    if (this.nav.noRoute && this.leaving && !this.returning) {
      this.returning = true;
      this.trip = [];
    }
    return cmd.input;
  }

  private home(match: BedwarsMatch, side: Fighter): MovementInput {
    const { map, tickCount: tick } = match;
    const { actor, inventory: inv } = side;
    const forge = map.bases.red.forge;
    this.state = 'GATHER_GEN';
    if (distanceXZ(actor, forge) > 1 || !inReach(map, side, 'shop') || !inReach(map, side, 'upgrades')) {
      return this.travel(match, forge);
    }
    const repair = side.bedAlive && missingCover(match, 1).length > 0;
    const toolCost = this.knownTool === 'shears' ? (inv.shears ? 0 : 20)
      : this.knownTool && inv[this.knownTool] === 'none' ? 10 : 0;
    const need = inv.wool >= 32 ? 0 : inv.wool >= 16 ? 4 : Math.max(this.style.iron, 8 + (this.level >= 2 ? toolCost : 0));
    if (!this.shopping && inv.resources.iron < need && !this.returning) return {};
    this.state = 'BUY_SHOP';
    this.shopping = true;
    const item = nextPurchase(side, this.level, this.knownTool, repair);
    if (item) {
      if (tick >= this.nextBuy) {
        if (buy(map, side, item).ok) this.stats.purchases++;
        this.nextBuy = tick + this.style.shop;
      }
      return { ...facePoint(actor, center(map.bases.red.shop)) };
    }
    if (inv.wool < 32) return {};
    this.layer = 1;
    this.station = 0;
    this.leaving = true;
    this.covering = repair || (side.bedAlive && this.level >= 3 && inv.wool >= 48);
    this.shopping = this.returning = false;
    this.nav.reset();
    return {};
  }

  private queueBlock(match: BedwarsMatch, dest: Vec3, item: MaterialItem) {
    match.sides.red.actor.heldItem = item === 'wood' ? 'blocks' : item === 'ladder' ? 'hand' : item;
    if (match.tickCount >= this.nextBuild) this.action = { kind: 'place', dest, item };
  }

  private defend(match: BedwarsMatch, side: Fighter): MovementInput {
    this.state = 'DEFEND_BED';
    const { actor, inventory: inv } = side;
    const base = match.map.bases.red;
    const missing = missingCover(match, this.layer);
    if (!missing.length && this.layer === 1 && this.level >= 3 && inv.wool + inv.wood + inv.endstone >= 42) {
      this.station = 0;
      this.layer = 2;
      return {};
    }
    if (!missing.length || this.station >= 5 || inv.wool + inv.wood + inv.endstone <= 18) {
      this.covering = false;
      this.nextRepair = match.tickCount + 200;
      this.nav.reset();
      return {};
    }
    const item = inv.endstone ? 'endstone' : inv.wood ? 'wood' : 'wool';
    const material = blockFor(side, item)!;
    for (const p of missing) {
      const aim = placementAim(match.world, actor, p, material);
      if (!aim) continue;
      this.queueBlock(match, p, item);
      return { ...aim, sneak: true };
    }
    // Move around the shell instead of placing through the bed or another block.
    const x = this.layer + 1, z = base.bed[1].z;
    const posts = [[x, z], [-x, z], [0, z - 2], [-x, z + 2], [x, z + 2]];
    const [px, pz] = posts[this.station];
    const goal = { x: px, y: 1, z: pz };
    if (distanceXZ(actor, goal) < .3 || !walkable(match.world, goal)) {
      this.station++;
      return { sneak: true };
    }
    return this.travel(match, goal);
  }

  private collect(match: BedwarsMatch, side: Fighter): MovementInput {
    this.state = 'COLLECT_DIAMONDS_OR_MID';
    const target = this.trip[0], count = side.inventory.resources[target.resource];
    const arrived = distanceXZ(side.actor, target.pos) <= 1.4;
    if (count > this.targetStock || (arrived && !target.count && target.interval - match.tickCount % target.interval > 190)) {
      this.trip.shift();
      this.targetStock = count;
      if (!this.trip.length || count >= (target.resource === 'diamond' ? 4 : 6)) {
        this.returning = count > 0;
        this.trip = [];
        this.nextTrip = match.tickCount + 850;
        this.nav.reset();
      }
      return { sneak: true };
    }
    return arrived ? { sneak: true } : this.travel(match, target.pos);
  }

  private attackBed(match: BedwarsMatch, side: Fighter): MovementInput {
    this.state = 'ATTACK_OPPONENT_BED';
    const { actor, inventory: inv } = side;
    const base = match.map.bases.blue;
    const target = bedCenter(base);
    const ray = traceSegment(match.world, eyePosition(actor), target);
    if (!ray || ray.distance > 4.45 || match.world.getBlock(ray.blockPos.x, ray.blockPos.y, ray.blockPos.z)?.hardness === undefined) {
      return this.travel(match, { x: 2, y: 1, z: base.bed[1].z });
    }
    const defense = match.world.isPlaced(ray.blockPos.x, ray.blockPos.y, ray.blockPos.z);
    if (defense && inv.tnt) {
      const aim = placementAim(match.world, actor, { ...ray.blockPos, y: ray.blockPos.y + 1 }, SOLID_BLOCK);
      if (aim) {
        actor.heldItem = 'tnt';
        this.action = { kind: 'tnt' };
        return { ...aim, sneak: true };
      }
    }
    if (defense && this.level >= 3 && inv.wool && this.blockIn < 2 && actor.onGround) {
      const pos = footCell(actor);
      const wall = { ...pos, x: pos.x + (this.blockIn === 0 ? 1 : -1) };
      const aim = placementAim(match.world, actor, wall, blockFor(side, 'wool')!);
      if (aim) {
        this.queueBlock(match, wall, 'wool');
        return { ...aim, sneak: true };
      }
      this.blockIn++;
    }
    this.action = { kind: 'mine' };
    return { ...facePoint(actor, target), sneak: true };
  }

  act(match: BedwarsMatch) {
    const { red, blue } = match.sides;
    const { actor } = red;
    if (!actor.alive || red.hp <= 0 || match.winner) return;
    if (!this.smart) {
      actor.headYaw = actor.yaw;
      actor.headPitch = actor.pitch;
    }
    if (this.action?.kind !== 'mine') this.breaking.tick(match.world, actor, undefined, {}, false, false);
    if (this.smart) {
      if (blue.hp > 0 && match.botAi?.attack(match, actor)) {
        this.stats.hits++;
        red.stats.hits++;
      }
      return;
    }
    switch (this.action?.kind) {
      case 'fireball': match.launchFireball(actor); break;
      case 'pearl': match.throwEnderPearl(actor); break;
      case 'tnt':
        if (match.placeAndPrimeTnt(undefined, actor)) match.swingBotArm(actor);
        break;
      case 'place': {
        const { dest, item } = this.action;
        if (!placeFromInventory(match, dest, item)) break;
        this.nextBuild = match.tickCount + this.style.place - 1;
        if (this.state === 'DEFEND_BED') this.stats.defense++;
        else if (this.state === 'ATTACK_OPPONENT_BED') {
          this.stats.blockIn++;
          this.blockIn++;
        } else this.stats.bridge++;
        break;
      }
      case 'mine': {
        const hit = botRay(match);
        if (hit.type !== 'BLOCK') {
          this.breaking.tick(match.world, actor, undefined, {}, false, false);
          break;
        }
        const { x, y, z } = hit.blockPos;
        const block = match.world.getBlock(x, y, z)!;
        const key = bestTool(red, block);
        if (block.tool) this.knownTool = block.tool;
        actor.heldItem = key === 'pickaxe' || key === 'axe' || key === 'shears' ? key : 'hand';
        match.swingBotArm(actor);
        if (this.breaking.tick(match.world, actor, hit.blockPos, toolFor(red, key), true, false)) this.stats.mined++;
        break;
      }
    }
  }
}
