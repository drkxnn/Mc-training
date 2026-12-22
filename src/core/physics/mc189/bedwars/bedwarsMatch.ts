import type { SmartBotSkill } from '../botAi';
import { BEDWARS_FIREBALL_PROFILE } from '../constants';
import { Mc189Simulation, type TickInput } from '../simulation';
import { BEDWARS_TNT_FUSE_TICKS } from '../tnt';
import { bedOwner, createBedwarsMap, opponent, TEAMS, VOID_Y, type ArenaId, type BedwarsMap, type Team } from './bedwarsMap';
import {
  CREDIT_TICKS, Fighter, makeGenerators, MAX_HP, RESOURCES, RESPAWN_TICKS, spawn, tickGenerators,
  type ForgeSpeed, type Generator, type Wallet,
} from './bedwarsState';

export interface MatchOptions {
  arena?: ArenaId;
  speed?: ForgeSpeed;
  defense?: boolean;
  skill?: SmartBotSkill;
  seed?: number;
  generatorTicks?: Partial<Wallet>;
  readInput?: () => TickInput;
}

type MatchAction =
  | { type: 'bed'; team: Team }
  | { type: 'death'; team: Team; killer: Team | null; final: boolean; void: boolean }
  | { type: 'respawn'; team: Team }
  | { type: 'win'; team: Team };
export type MatchEvent = MatchAction & { tick: number };

/** A single physics clock drives input, both actors, match rules and the replay. */
export class BedwarsMatch extends Mc189Simulation {
  readonly map: BedwarsMap;
  readonly sides: Record<Team, Fighter>;
  readonly generators: Generator[];
  winner: Team | null = null;
  private readonly controls?: () => TickInput;
  private readonly observers = new Set<(event: MatchEvent) => void>();

  constructor(options: MatchOptions = {}) {
    const map = createBedwarsMap(options.arena, options.defense);
    const blue = new Fighter('blue', spawn(map.bases.blue));
    const red = new Fighter('red', spawn(map.bases.red));
    super({
      world: map.world, player: blue.actor, entities: [red.actor], seed: options.seed,
      tntProfile: { fuseTicks: BEDWARS_TNT_FUSE_TICKS, breakPlacedBlocks: true, selfDamage: 2 },
      fireballProfile: BEDWARS_FIREBALL_PROFILE,
      smartBotSkill: options.skill, botActive: () => false,
    });
    this.map = map;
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
      if (this.sides[owner].respawnAt !== null) this.finish(opponent(owner));
    });
    this.subscribe(event => {
      if (event.type === 'attackHit') {
        blue.stats.swings++;
        blue.stats.hits++;
      } else if (event.type === 'attackMiss' && event.reason !== 'BLOCK') blue.stats.swings++;
      if (event.type === 'tick') this.afterTick();
    });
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
    for (const team of TEAMS) {
      const side = this.sides[team];
      if (side.actor.alive && (side.hp <= 0 || side.actor.posY < VOID_Y)) this.die(side);
      if (this.winner) return;
      if (side.respawnAt !== null && this.tickCount >= side.respawnAt && side.bedAlive) {
        side.resetActor(this.map.bases[team]);
        this.notify({ type: 'respawn', team });
      }
    }
    tickGenerators(this.generators, this.sides, this.tickCount);
  }

  override stepTick(input?: TickInput) {
    if (this.winner) return;
    const controls = input ?? this.controls?.() ?? {};
    const side = this.sides.blue;
    side.equip('sword');
    super.stepTick(side.actor.alive ? { ...controls, heldItem: 'sword', hasteLevel: side.upgrades.haste } : {});
  }
}
