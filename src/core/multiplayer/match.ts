import { BedwarsMatch, createBedwarsMap, teamWool, type Team } from '../physics/mc189/bedwars';
import { bridgeArena, duelArena } from '../physics/mc189/duelArenas';
import { Mc189Simulation, type TickInput } from '../physics/mc189/simulation';
import type { LobbyConfig, PlayerInputFrame, PlayerInputSource } from './types';

function duel(config: LobbyConfig) {
  return config.mode === 'bridge-fight-1v1'
    ? bridgeArena(config.options?.length ?? 28, config.options?.width ?? 1) : duelArena();
}

function arena(config: LobbyConfig) {
  if (config.mapId !== 'classic' && config.mapId !== 'standard') throw new RangeError('Expected a BedWars map');
  return config.mapId;
}

/** The map travels as a lobby seed and rules, never as a list of terrain blocks. */
export function clientWorld(config: LobbyConfig) {
  return config.mode === 'bedwars-1v1' ? createBedwarsMap(arena(config), config.options?.defense).world : duel(config).world;
}

export class DuelMatch extends Mc189Simulation {
  winner: Team | null = null;
  readonly remaining: Record<Team, number>;
  private readonly length: number;
  private readonly bridge: boolean;

  constructor(config: LobbyConfig, secondInput?: PlayerInputSource) {
    const { world, player, opponent } = duel(config);
    super({ world, player, entities: [opponent], seed: config.seed, secondInput,
      smartBotAi: !secondInput, smartBotSkill: config.options?.skill });
    this.bridge = config.mode === 'bridge-fight-1v1';
    this.length = config.options?.length ?? 28;
    const blocks = this.bridge ? config.options?.blockLimit ?? 16 : 0;
    this.remaining = { blue: blocks, red: blocks };
    player.heldItem = 'sword';
    player.attackDamage = opponent.attackDamage = 5;
    this.subscribe(event => {
      if (event.type === 'blockPlaced') this.remaining[event.actorId === opponent.id ? 'red' : 'blue']--;
      if (event.type !== 'tick') return;
      if (this.botAi && opponent.alive && opponent.damageTaken < 20) this.botAi.attack(this, opponent);
      const lost = (actor: typeof player) => this.bridge ? actor.posY < -5 : actor.damageTaken >= 20;
      const crossed = (actor: typeof player, blue: boolean) => this.bridge && actor.onGround && actor.posY === 1
        && actor.posX >= -2 && actor.posX < 3 && (blue ? actor.posZ >= this.length : actor.posZ < 0);
      if (lost(player) || crossed(opponent, false)) this.winner = 'red';
      else if (lost(opponent) || crossed(player, true)) this.winner = 'blue';
      if (lost(player)) player.alive = false;
      if (lost(opponent)) opponent.alive = false;
    });
  }

  protected override selectFrame(actor: typeof this.player, frame: PlayerInputFrame, keys: TickInput): TickInput {
    const team = actor === this.player ? 'blue' : 'red';
    const blocks = frame.selectedSlot === 2 && this.remaining[team] > 0;
    if (blocks) this.selectBlock(actor, teamWool(team));
    actor.heldItem = frame.selectedSlot === 1 ? 'sword' : blocks ? 'wool' : 'hand';
    actor.attackDamage = actor.heldItem === 'sword' ? 5 : 1;
    return { ...keys, heldItem: blocks ? 'block' : actor.heldItem === 'sword' ? 'sword' : 'hand' };
  }

  override stepTick(input?: TickInput) {
    if (!this.winner) super.stepTick(input);
  }
}

export function createMatch(config: LobbyConfig, secondInput?: PlayerInputSource) {
  if (config.mode !== 'bedwars-1v1') return new DuelMatch(config, secondInput);
  return new BedwarsMatch({ arena: arena(config), speed: config.generatorSpeed, defense: config.options?.defense,
    skill: config.options?.skill, seed: config.seed, secondInput });
}
export type Match = ReturnType<typeof createMatch>;
