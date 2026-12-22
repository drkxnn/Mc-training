import type { PlayerInputFrame, ShopAction } from '../../../multiplayer/types';
import type { Vec3 } from '../aabb';
import { smartBotSkills, type SmartBotSkill } from '../botAi';
import { BlockBreaking } from '../breaking';
import type { MovementInput } from '../entities';
import { eyePosition, traceSegment } from '../raycast';
import { SOLID_BLOCK, type BlockState } from '../world';
import { blockFor, eatApple, toolFor, type MaterialItem } from './bedwarsItems';
import { center, inBase, opponent, type Team } from './bedwarsMap';
import type { BedwarsMatch } from './bedwarsMatch';
import { BedwarsNavigator, botRay, facePoint, placementAim, placeFromInventory } from './bedwarsNavigation';
import { distanceXZ, footCell, standingCell, walkable } from './bedwarsPath';
import { inReach } from './bedwarsShop';
import { assignSlot, ticksUntilDrop, type Equipment, type Fighter, type Generator } from './bedwarsState';
import { approachCell, bedCenter, bestTool, gemTrip, missingCover, nextPurchase, onBridge, pearlAim, styles, visibleDefense } from './bedwarsStrategy';

export type BedwarsBotState =
  | 'GATHER_GEN' | 'BUY_SHOP' | 'DEFEND_BED' | 'BRIDGE_AND_NAVIGATE'
  | 'COLLECT_DIAMONDS_OR_MID' | 'ATTACK_OPPONENT_BED' | 'DEFEND_OWN_BASE' | 'COMBAT';

type Action = { kind: 'place'; dest: Vec3; item: MaterialItem }
  | { kind: 'mine' | 'fireball' | 'tnt' | 'pearl' };

function canFightHere({ world, sides }: BedwarsMatch, distance: number, team: Team, trading: boolean) {
  const { actor } = sides[team], player = sides[opponent(team)].actor;
  if (distance > 7 || traceSegment(world, eyePosition(actor), eyePosition(player))) return false;
  if (distance < (trading ? 4.5 : 2.75)) return true;
  // Do not hand a void crossing off to a controller designed to stop at the edge.
  const floor = Math.floor(actor.posY - .01);
  for (let d = .5; d < distance - .3; d += .5) {
    const x = Math.floor(actor.posX + (player.posX - actor.posX) * d / distance);
    const z = Math.floor(actor.posZ + (player.posZ - actor.posZ) * d / distance);
    if (![floor, floor - 1, floor + 1].some(y => world.getBlock(x, y, z)?.solid)) return false;
  }
  return true;
}

function pursuitGoal(match: BedwarsMatch, team: Team) {
  const pos = footCell(match.sides[opponent(team)].actor);
  for (let radius = 0; radius <= 2; radius++) {
    for (let dy = 0; dy >= -3; dy--) {
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        const cell = { x: pos.x + dx, y: pos.y + dy, z: pos.z + dz };
        if (walkable(match.world, cell)) return cell;
      }
    }
  }
  return match.map.bases[opponent(team)].forge;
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
  private shopAction?: ShopAction;
  private selected: Equipment | null = 'sword';
  private frame?: PlayerInputFrame;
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
  private pushes = 0;
  private bridgeSeen = false;
  private rushSeen = false;
  private openingTool?: BlockState['tool'];
  private towerGoal?: Vec3;
  private towerReady = 0;
  private noCombatUntil = 0;

  constructor(readonly skill: SmartBotSkill, readonly team: Team = 'red') {
    this.level = smartBotSkills.indexOf(skill);
    this.style = styles[this.level];
  }

  resetLife() {
    this.leaving = this.shopping = this.covering = this.returning = this.smart = false;
    this.threatSince = this.seenSince = undefined;
    this.trip = [];
    this.towerGoal = undefined;
    this.blockIn = this.nextBuy = this.nextBuild = this.noCombatUntil = 0;
    this.nav.reset();
    this.breaking.blockHitDelay = 0;
    this.state = 'GATHER_GEN';
  }

  plan(match: BedwarsMatch) {
    this.smart = false;
    this.action = this.shopAction = this.frame = undefined;
    this.selected = 'sword';
    const side = match.sides[this.team];
    if (!side.actor.alive) {
      this.movement = {};
      return;
    }
    side.equip('sword');
    side.actor.heldItem = 'sword';
    this.movement = this.decide(match, side);
    if (!this.smart && side.trapTicks > 0) {
      this.movement.moveForward = (this.movement.moveForward ?? 0) * .7;
      this.movement.moveStrafe = (this.movement.moveStrafe ?? 0) * .7;
      this.movement.sprint = false;
    }
    if (!this.smart) this.movement.useItem ??= false;
  }

  /** Navigation and melee have different timing, but submit the same buttons, slot and purchase. */
  selectFrame(side: Fighter, frame: PlayerInputFrame) {
    const action = this.action;
    if (action?.kind === 'mine') frame.attack = true;
    else if (action) frame.use = true;
    if (this.shopAction) frame.shopAction = this.shopAction;
    if (this.selected && !side.slots.includes(this.selected)) assignSlot(side, this.selected);
    const index = side.slots.indexOf(this.selected);
    frame.selectedSlot = index >= 0 ? index + 1 : 1;
    this.frame = frame;
    return frame;
  }

  private decide(match: BedwarsMatch, side: Fighter): MovementInput {
    const { tickCount: tick, map } = match;
    const enemySide = match.sides[opponent(this.team)], player = enemySide.actor;
    const { inventory: inv, actor } = side;
    const home = map.bases[this.team];
    const enemy = player.alive && player.posY > -1;
    const distance = Math.hypot(player.posX - actor.posX, player.posZ - actor.posZ, player.posY - actor.posY);
    const visible = enemy && !actor.blind && !traceSegment(match.world, eyePosition(actor), eyePosition(player));
    const bridge = visible && onBridge(match, player);
    this.bridgeSeen ||= bridge;
    this.rushSeen ||= visible && distanceXZ(player, map.bases[opponent(this.team)].forge) > .45;
    const threat = enemy && (enemySide.trapTicks > 0 || inBase(home, { x: player.posX, y: player.posY, z: player.posZ })
      || distanceXZ(player, home.bed[1]) < 6 || (bridge && distanceXZ(player, home.bed[1]) < 10));
    if (threat && this.threatSince === undefined) this.pushes++;
    this.threatSince = threat ? this.threatSince ?? tick : undefined;
    const spotted = enemy && distance < (actor.blind ? 3 : 7 + this.level * .6);
    this.seenSince = spotted ? this.seenSince ?? tick : undefined;
    if (tick % this.style.reaction === 0 && !actor.blind) this.knownTool = visibleDefense(match, this.team) ?? this.knownTool;

    const safeToEat = !enemy || distance > 6 ||
      (distance > 3 && !!traceSegment(match.world, eyePosition(actor), eyePosition(player)));
    if (!safeToEat) side.eatTicks = 0;
    if (safeToEat && (side.eatTicks || (side.hp <= 11 && !side.regenTicks && inv.gapple)) && eatApple(side, true)) {
      this.selected = actor.heldItem = 'gapple';
      return { sneak: true, useItem: true };
    }
    if (visible && inv.fireball && distance > 4.5 && distance < (bridge ? 20 : 10) &&
      !match.getFireballCooldownTicks(actor)) {
      const flight = Math.min(12, distance / match.fireballProfile.launchSpeed) * (.5 + .11 * this.level);
      const x = player.posX + (player.posX - player.prevPosX) * flight;
      const z = player.posZ + (player.posZ - player.prevPosZ) * flight;
      this.action = { kind: 'fireball' };
      this.selected = actor.heldItem = 'fireball';
      return { ...facePoint(actor, { x, y: player.posY + (bridge ? .12 : .75), z }), sneak: true };
    }

    // One jump-place on a narrow lane. Commit until landing, then let A*
    // decide whether to descend, continue building, or fight from the ledge.
    if (this.level >= 3 && bridge && actor.onGround && actor.posY <= player.posY && actor.posY < 3 &&
      tick >= this.towerReady && distance > 5.5 && distance < 8.5 && inv.wool >= 3 && onBridge(match, actor)) {
      const cell = standingCell(match.world, actor);
      if (match.world.canPlace?.(cell) && distanceXZ(actor, cell) < .35) {
        this.towerGoal = { ...cell, y: cell.y + 1 };
        this.towerReady = tick + 80;
      }
    }
    if (this.towerGoal) {
      if (tick < this.towerReady - 57 && actor.posY < this.towerGoal.y + .5 &&
        (!actor.onGround || actor.posY < this.towerGoal.y) && distanceXZ(actor, this.towerGoal) < .9) {
        this.state = 'BRIDGE_AND_NAVIGATE';
        return this.travel(match, this.towerGoal);
      }
      this.towerGoal = undefined;
    }
    const theirBed = map.bases[opponent(this.team)];
    const breaking = this.state === 'ATTACK_OPPONENT_BED' && enemySide.bedAlive && this.level >= 2 &&
      distanceXZ(actor, theirBed.bed[1]) < 3.7 && distance > 3.4;
    if (!breaking && this.seenSince !== undefined && tick - this.seenSince >= this.style.reaction &&
      tick >= this.noCombatUntil && canFightHere(match, distance, this.team, this.state === 'COMBAT')) {
      if (this.state !== 'COMBAT' || actor.hurtTime || player.hurtTime) this.combatSince = tick;
      if (tick - this.combatSince < 50) {
        this.smart = true;
        this.state = 'COMBAT';
        return {};
      }
      // The melee controller brakes at a missing floor. Give building one
      // uninterrupted cycle to close the gap before handing back to combat.
      this.noCombatUntil = tick + this.style.place + 12;
      this.nav.reset();
    }
    if (this.threatSince !== undefined && tick - this.threatSince >= (enemySide.trapTicks ? 1 : this.style.reaction)) {
      this.state = 'DEFEND_OWN_BASE';
      this.trip = [];
      this.nextTrip = tick + 160;
      return this.travel(match, pursuitGoal(match, this.team));
    }

    if (!this.leaving || this.returning) return this.home(match, side);
    if (side.bedAlive && tick >= this.nextRepair && distanceXZ(actor, home.forge) < 6 &&
        inv.wool >= 24 && missingCover(match, 1, this.team).length) this.covering = true;
    if (this.covering && side.bedAlive) return this.defend(match, side);
    if (!this.trip.length && tick >= this.nextTrip && enemySide.bedAlive && !bridge && distance > 9) {
      // A wounded rusher can bank a ready stack during the opponent's
      // countdown. Never wait for a future spawn in a contested mid.
      const window = side.bedAlive && side.hp <= 12 && enemySide.respawnAt !== null &&
        enemySide.respawnAt - tick >= 35 && match.generators.some(g => g.resource === 'diamond' && g.count >= 2);
      const quiet = enemy && (!this.rushSeen ||
        (side.hp > 10 && !this.pushes && distanceXZ(player, theirBed.forge) < 3));
      if (window || quiet) {
        this.trip = gemTrip(match, this.level, this.team);
        if (window) this.trip = this.trip.slice(0, 1);
        if (this.trip.length) this.targetStock = inv.resources[this.trip[0].resource];
      }
    }
    if (this.trip.length && enemySide.bedAlive) return this.collect(match, side);

    const bed = map.bases[opponent(this.team)];
    if (enemySide.bedAlive && distanceXZ(actor, bed.bed[1]) <= (this.level >= 3 ? 2.55 : 3.65)) return this.attackBed(match, side);
    this.state = 'BRIDGE_AND_NAVIGATE';
    if (inv.pearl && this.level >= 3 && actor.onGround && (this.team === 'red' ? actor.posZ < 1 && actor.posZ > -5 : actor.posZ > 0 && actor.posZ < 6)) {
      const aim = pearlAim(match, this.team);
      if (aim) {
        this.action = { kind: 'pearl' };
        this.selected = 'pearl';
        actor.heldItem = 'ender_pearl';
        return { ...aim, sneak: true };
      }
    }
    if (!enemySide.bedAlive) return this.travel(match, pursuitGoal(match, this.team));
    return this.travel(match, approachCell(match, this.team));
  }

  private travel(match: BedwarsMatch, goal: Vec3): MovementInput {
    const cmd = this.nav.navigate(match, goal, this.level, this.team);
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
    const forge = map.bases[this.team].forge;
    this.state = 'GATHER_GEN';
    if (distanceXZ(actor, forge) > 1 || !inReach(map, side, 'shop') || !inReach(map, side, 'upgrades')) {
      return this.travel(match, forge);
    }
    const repair = side.bedAlive && missingCover(match, 1, this.team).length > 0;
    // Start buying at eight iron. Do not stay for a sword when the
    // opponent is already building or a slow forge would delay the rush.
    if (!this.shopping && !this.returning && inv.wool < 16 && inv.resources.iron < 8) return {};
    if (!this.stats.purchases) this.openingTool = this.knownTool;
    this.state = 'BUY_SHOP';
    this.shopping = true;
    if (inv.wool >= 32 && !side.stats.deaths && !this.returning && !this.bridgeSeen) {
      if (!this.knownTool && !this.rushSeen && tick < this.style.iron * 10 && inv.sword === 'wood') return {};
      const counter = this.openingTool;
      if (counter && this.level >= 2 && tick < 290 &&
        (counter === 'shears' ? !inv.shears : inv[counter] === 'none') &&
        inv.resources.iron < (counter === 'shears' ? 20 : 10)) return {};
    }
    const item = nextPurchase(side, this.level, this.knownTool, repair, this.pushes, this.bridgeSeen);
    if (item) {
      if (tick >= this.nextBuy) {
        this.shopAction = { id: item };
        this.nextBuy = tick + this.style.shop;
      }
      return { ...facePoint(actor, center(map.bases[this.team].shop)) };
    }
    if (inv.wool < 32) return {};
    this.layer = 1;
    this.station = 0;
    this.leaving = true;
    this.covering = repair || (side.bedAlive && this.level >= 3 && inv.wool + inv.wood + inv.endstone >= 42);
    this.shopping = this.returning = false;
    this.nav.reset();
    return {};
  }

  private queueBlock(match: BedwarsMatch, dest: Vec3, item: MaterialItem) {
    this.selected = item;
    match.sides[this.team].actor.heldItem = item === 'wood' ? 'blocks' : item === 'ladder' ? 'hand' : item;
    if (match.tickCount >= this.nextBuild) this.action = { kind: 'place', dest, item };
  }

  private defend(match: BedwarsMatch, side: Fighter): MovementInput {
    this.state = 'DEFEND_BED';
    const { actor, inventory: inv } = side;
    const base = match.map.bases[this.team];
    const missing = missingCover(match, this.layer, this.team);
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
    const item = this.layer === 2 && inv.wool ? 'wool' : inv.endstone ? 'endstone' : inv.wood ? 'wood' : 'wool';
    const material = blockFor(side, item)!;
    for (const p of missing) {
      const aim = placementAim(match.world, actor, p, material);
      if (!aim) continue;
      this.queueBlock(match, p, item);
      return { ...aim, sneak: true };
    }
    // Move around the shell instead of placing through the bed or another block.
    const x = this.layer + 1, z = base.bed[1].z;
    const back = this.team === 'red' ? 2 : -2;
    const posts = [[x, z], [-x, z], [0, z - back], [-x, z + back], [x, z + back]];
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
    if (count > this.targetStock || (arrived && !target.count && ticksUntilDrop(target, match.tickCount) > 190)) {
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
    const base = match.map.bases[opponent(this.team)];
    const target = bedCenter(base);
    const ray = traceSegment(match.world, eyePosition(actor), target);
    if (!ray || ray.distance > 4.45 || match.world.getBlock(ray.blockPos.x, ray.blockPos.y, ray.blockPos.z)?.hardness === undefined) {
      return this.travel(match, { x: 2, y: 1, z: base.bed[1].z });
    }
    const defense = match.world.isPlaced(ray.blockPos.x, ray.blockPos.y, ray.blockPos.z);
    if (defense && inv.tnt) {
      const aim = placementAim(match.world, actor, { ...ray.blockPos, y: ray.blockPos.y + 1 }, SOLID_BLOCK);
      if (aim) {
        this.selected = actor.heldItem = 'tnt';
        this.action = { kind: 'tnt' };
        return { ...aim, sneak: true };
      }
    }
    const defender = match.sides[opponent(this.team)];
    const pressure = defender.respawnAt !== null || distanceXZ(defender.actor, base.forge) < 6;
    if (defense && pressure && this.level >= 3 && inv.wool && this.blockIn < 3 && actor.onGround &&
      (defender.respawnAt === null || defender.respawnAt - match.tickCount > 34)) {
      const pos = footCell(actor), towardSpawn = this.team === 'red' ? -1 : 1;
      const sign = pos.x < base.forge.x ? -1 : 1;
      // Build on the spawn side, never across the mining ray or into our own body.
      const flank = { ...pos, z: pos.z + towardSpawn };
      const sideWall = { ...pos, x: pos.x + sign };
      for (const wall of [flank, { ...flank, y: flank.y + 1 }, sideWall, { ...sideWall, y: sideWall.y + 1 }]) {
        if (SOLID_BLOCK.bounds.offset(wall.x, wall.y, wall.z).calculateIntercept(eyePosition(actor), target)) continue;
        const aim = placementAim(match.world, actor, wall, blockFor(side, 'wool')!);
        if (!aim || SOLID_BLOCK.bounds.offset(wall.x, wall.y, wall.z).intersectsWith(defender.actor.boundingBox)) continue;
        this.queueBlock(match, wall, 'wool');
        return { ...aim, sneak: true };
      }
    }
    this.selected = bestTool(side, match.world.getBlock(ray.blockPos.x, ray.blockPos.y, ray.blockPos.z)!);
    this.action = { kind: 'mine' };
    return { ...facePoint(actor, target), sneak: true };
  }

  act(match: BedwarsMatch) {
    const side = match.sides[this.team], enemySide = match.sides[opponent(this.team)];
    const { actor } = side;
    const frame = this.frame;
    if (!frame || frame.tick !== match.tickCount || !actor.alive || side.hp <= 0 || match.winner) return;
    if (actor.leftClickCounter && this.action?.kind === 'mine') this.action = undefined;
    if (!this.smart) {
      actor.headYaw = actor.yaw;
      actor.headPitch = actor.pitch;
    }
    if (this.action?.kind !== 'mine') this.breaking.tick(match.world, actor, undefined, {}, false, false);
    if (this.smart) {
      if (frame.attack && enemySide.hp > 0 && match.combatFor(this.team)?.attack(match, actor, enemySide.actor)) {
        match.combatFor(enemySide.team)?.tookHit(enemySide.actor, match.tickCount);
        this.stats.hits++;
        side.stats.hits++;
      }
      return;
    }
    if (this.action?.kind === 'mine' ? !frame.attack : !frame.use) return;
    switch (this.action?.kind) {
      case 'fireball': match.launchFireball(actor); break;
      case 'pearl':
        if (match.throwEnderPearl(actor)) match.swingBotArm(actor);
        break;
      case 'tnt':
        if (match.placeAndPrimeTnt(undefined, actor)) match.swingBotArm(actor);
        break;
      case 'place': {
        const { dest, item } = this.action;
        if (!placeFromInventory(match, dest, item, this.team)) break;
        this.nextBuild = match.tickCount + this.style.place - 1;
        if (this.state === 'DEFEND_BED') this.stats.defense++;
        else if (this.state === 'ATTACK_OPPONENT_BED') {
          this.stats.blockIn++;
          this.blockIn++;
        } else this.stats.bridge++;
        break;
      }
      case 'mine': {
        const hit = botRay(match, this.team);
        if (hit.type !== 'BLOCK') {
          this.breaking.tick(match.world, actor, undefined, {}, false, false);
          break;
        }
        const { x, y, z } = hit.blockPos;
        const block = match.world.getBlock(x, y, z)!;
        const key = bestTool(side, block);
        if (block.tool) this.knownTool = block.tool;
        actor.heldItem = key === 'pickaxe' || key === 'axe' || key === 'shears' ? key : 'hand';
        match.swingBotArm(actor);
        if (this.breaking.tick(match.world, actor, hit.blockPos, toolFor(side, key), true, false)) this.stats.mined++;
        break;
      }
    }
  }
}
