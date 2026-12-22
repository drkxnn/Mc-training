import { BotAi, smartProfile, type SmartBotSkill } from '../botAi';
import { BedwarsBotAi } from './bedwarsBotAi';
import { BEDWARS_FIREBALL_PROFILE } from '../constants';
import { Mc189Simulation, type TickInput } from '../simulation';
import { BEDWARS_TNT_FUSE_TICKS } from '../tnt';
import { bedOwner, createBedwarsMap, inBase, opponent, TEAMS, VOID_Y, type ArenaId, type BedwarsMap, type Team } from './bedwarsMap';
import { BLIND_TICKS, blockFor, equippedInput, tickEffects } from './bedwarsItems';
import {
  CREDIT_TICKS, Fighter, makeGenerators, MAX_HP, RESOURCES, RESPAWN_TICKS, spawn, tickGenerators,
  type ForgeSpeed, type Generator, type Wallet,
} from './bedwarsState';

const combatProfile = { ...smartProfile, externalNavigation: true };

export interface MatchOptions {
  arena?: ArenaId;
  speed?: ForgeSpeed;
  defense?: boolean;
  skill?: SmartBotSkill;
  /** Optional second controller for deterministic self-play. */
  blueSkill?: SmartBotSkill;
  /** Disable only for an externally controlled red actor, e.g. isolated rule tests. */
  bot?: boolean;
  seed?: number;
  generatorTicks?: Partial<Wallet>;
  readInput?: () => TickInput;
}

type MatchAction =
  | { type: 'bed'; team: Team }
  | { type: 'death'; team: Team; killer: Team | null; final: boolean; void: boolean }
  | { type: 'respawn'; team: Team }
  | { type: 'trap'; team: Team }
  | { type: 'win'; team: Team };
export type MatchEvent = MatchAction & { tick: number };

/** A single physics clock drives input, both actors, match rules and the replay. */
export class BedwarsMatch extends Mc189Simulation {
  readonly map: BedwarsMap;
  readonly sides: Record<Team, Fighter>;
  readonly generators: Generator[];
  readonly macro?: BedwarsBotAi;
  readonly blueMacro?: BedwarsBotAi;
  private readonly blueCombat?: BotAi;
  winner: Team | null = null;
  private readonly controls?: () => TickInput;
  private readonly observers = new Set<(event: MatchEvent) => void>();

  constructor(options: MatchOptions = {}) {
    const map = createBedwarsMap(options.arena, options.defense);
    const blue = new Fighter('blue', spawn(map.bases.blue));
    const red = new Fighter('red', spawn(map.bases.red));
    const macro = options.bot === false ? undefined : new BedwarsBotAi(options.skill ?? 'advanced');
    super({
      world: map.world, player: blue.actor, entities: [red.actor], seed: options.seed,
      tntProfile: { fuseTicks: BEDWARS_TNT_FUSE_TICKS, breakPlacedBlocks: true, selfDamage: 2 },
      fireballProfile: BEDWARS_FIREBALL_PROFILE,
      smartBotAi: !!macro && combatProfile, smartBotSkill: macro?.skill,
      botActive: () => !!macro?.smart && red.actor.alive && red.hp > 0,
      botSpeed: () => red.trapTicks ? .7 : 1,
      entityInput: () => macro?.movement ?? {}, followInputLook: true,
    });
    this.map = map;
    this.macro = macro;
    if (options.blueSkill) {
      this.blueMacro = new BedwarsBotAi(options.blueSkill, 'blue');
      this.blueCombat = new BotAi(combatProfile, ((options.seed ?? 1) ^ 0x156fe9ab) || 1, options.blueSkill);
    }
    this.sides = { blue, red };
    this.controls = options.readInput;
    this.generators = makeGenerators(map, options.speed ?? 'fast', options.generatorTicks);
    for (const team of TEAMS) {
      const side = this.sides[team];
      side.equip('sword');
      side.actor.mitigateDamage = (damage, bypass, source) => {
        if (source === this.sides[opponent(team)].actor) side.lastHitTick = this.tickCount;
        return side.mitigate(damage, bypass);
      };
    }
    this.world.canMine = (pos, actor) => {
      const owner = bedOwner(map, pos);
      return actor.alive && (!owner || !this.sides[owner].bedAlive || this.sides[owner].actor !== actor);
    };
    this.world.subscribe((pos, block) => {
      if (block || this.winner) return;
      const owner = bedOwner(this.map, pos);
      if (!owner || !this.sides[owner].bedAlive) return;
      this.sides[owner].bedAlive = false;
      this.sides[opponent(owner)].stats.bedBreakTick = this.tickCount;
      this.notify({ type: 'bed', team: owner });
      // A death while the bed was intact already earned its respawn.
      // Destroying the bed prevents the next one, never awards a free final.
    });
    this.subscribe(event => {
      if (event.type === 'blockPlaced') {
        const key = blue.held;
        if (key === 'wool' || key === 'wood' || key === 'ladder' || key === 'endstone') blue.inventory[key]--;
      }
      if (event.type === 'attackHit') {
        blue.stats.swings++;
        blue.stats.hits++;
      } else if (event.type === 'attackMiss' && event.reason !== 'BLOCK') blue.stats.swings++;
      if (event.type === 'tick') this.afterTick();
    });
  }

  combatFor(team: Team) {
    return team === 'red' ? this.botAi : this.blueCombat;
  }

  onMatchEvent(listener: (event: MatchEvent) => void) {
    this.observers.add(listener);
    return () => { this.observers.delete(listener); };
  }

  private notify(action: MatchAction) {
    const event = { ...action, tick: this.tickCount };
    for (const fn of this.observers) fn(event);
  }

  private finish(team: Team) {
    if (this.winner) return;
    this.winner = team;
    this.notify({ type: 'win', team });
  }

  private die(side: Fighter) {
    const { team, actor, bedAlive } = side;
    const killer = this.tickCount - side.lastHitTick <= CREDIT_TICKS ? opponent(team) : null;
    if (killer) {
      const recipient = this.sides[killer];
      recipient.stats.kills++;
      if (!bedAlive) recipient.stats.finals++;
      for (const key of RESOURCES) {
        const amount = side.inventory.resources[key];
        recipient.inventory.resources[key] += amount;
        recipient.stats.looted[key] += amount;
      }
    }
    const fell = actor.posY < VOID_Y;
    if (actor === this.player) {
      this.cancelBowDraw();
      this.leftClickCounter = this.rightClickDelayTimer = 0;
      this.breaking.blockHitDelay = 0;
      this.breaking.tick(this.world, actor, undefined, {}, false, false);
    }
    side.die();
    (team === 'red' ? this.macro : this.blueMacro)?.resetLife();
    this.combatFor(team)?.reset(actor);
    actor.damageTaken = MAX_HP;
    this.notify({ type: 'death', team, killer, final: !bedAlive, void: fell });
    if (!bedAlive) return this.finish(opponent(team));
    side.respawnAt = this.tickCount + RESPAWN_TICKS;
    // The local camera keeps rendering from above the map during the countdown.
    actor.posX = actor.prevPosX = .5;
    actor.posY = actor.prevPosY = 16;
    actor.posZ = actor.prevPosZ = team === 'blue' ? -16 : 17;
    actor.pitch = actor.prevPitch = 42;
    actor.yaw = actor.prevYaw = team === 'blue' ? 0 : 180;
    actor.motionX = actor.motionY = actor.motionZ = 0;
    actor.isBlocking = actor.isUsingItem = actor.isSneaking = false;
  }

  private afterTick() {
    // Alternate initiative on simultaneous actions, with both actors already moved.
    if (this.tickCount % 2) this.blueMacro?.act(this);
    this.macro?.act(this);
    if (!(this.tickCount % 2)) this.blueMacro?.act(this);
    for (const team of TEAMS) {
      const side = this.sides[team];
      if (side.actor.alive && (side.hp <= 0 || side.actor.posY < VOID_Y)) this.die(side);
      if (this.winner) return;
      if (side.respawnAt !== null && this.tickCount >= side.respawnAt) {
        side.resetActor(this.map.bases[team]);
        this.notify({ type: 'respawn', team });
      }
      if (side.actor.alive) tickEffects(side, this.map.bases[team]);
    }
    for (const team of TEAMS) {
      const owner = this.sides[team], enemy = this.sides[opponent(team)];
      const { actor } = enemy;
      if (owner.upgrades.trap && actor.alive && inBase(this.map.bases[team],
        { x: actor.posX, y: actor.posY, z: actor.posZ })) {
        owner.upgrades.trap = false;
        enemy.trapTicks = BLIND_TICKS;
        actor.blind = true;
        actor.setSprinting(false);
        this.notify({ type: 'trap', team });
      }
    }
    tickGenerators(this.generators, this.sides, this.tickCount);
  }

  private ownerSide(owner: typeof this.player) {
    return owner === this.player ? this.sides.blue : this.sides.red;
  }

  override placeAndPrimeTnt(time?: number, owner = this.player) {
    const side = this.ownerSide(owner);
    if (!owner.alive || !side.inventory.tnt) return null;
    const tnt = super.placeAndPrimeTnt(time, owner);
    if (tnt) side.inventory.tnt--;
    return tnt;
  }

  override launchFireball(owner = this.player, time?: number) {
    const side = this.ownerSide(owner);
    if (!owner.alive || !side.inventory.fireball) return null;
    const shot = super.launchFireball(owner, time);
    if (shot) side.inventory.fireball--;
    return shot;
  }

  override throwEnderPearl(owner = this.player, time?: number) {
    const side = this.ownerSide(owner);
    if (!owner.alive || !side.inventory.pearl) return null;
    const shot = super.throwEnderPearl(owner, time);
    if (shot) side.inventory.pearl--;
    return shot;
  }

  override releaseBow() {
    const { inventory } = this.sides.blue;
    if (!inventory.bow || !inventory.arrows) {
      this.cancelBowDraw();
      return null;
    }
    const shot = super.releaseBow();
    if (shot) inventory.arrows--;
    return shot;
  }

  override look(dx: number, dy: number, sensitivity?: number) {
    if (this.player.alive) super.look(dx, dy, sensitivity);
  }

  override stepTick(input?: TickInput) {
    if (this.winner) return;
    const controls = input ?? this.controls?.() ?? {};
    this.macro?.plan(this);
    const side = this.sides.blue;
    if (this.blueMacro && this.blueCombat) {
      this.blueMacro.plan(this);
      const actor = side.actor;
      if (actor.leftClickCounter) actor.leftClickCounter--;
      const keys = this.blueMacro.smart
        ? this.blueCombat.input(this, actor, this.sides.red.actor) : this.blueMacro.movement;
      actor.isBlocking = this.blueMacro.smart && !!keys.useItem && actor.heldItem === 'sword';
      actor.isUsingItem = !!keys.useItem;
      actor.useTicks = actor.isBlocking ? 2 : 0;
      const speed = side.trapTicks && this.blueMacro.smart ? .7 : 1;
      super.stepTick({ ...keys, moveForward: (keys.moveForward ?? 0) * speed,
        moveStrafe: (keys.moveStrafe ?? 0) * speed });
      return;
    }
    const material = blockFor(side, side.held);
    if (material) this.block = material;
    super.stepTick(side.actor.alive ? equippedInput(side, controls) : {});
  }
}
