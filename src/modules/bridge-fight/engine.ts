import { loadout } from '../../core/ui/hotbar';
import { BridgeTactics } from './bridgeTactics';
import { soundEngine } from '../../core/audio/soundEngine';
import {
  type SmartBotSkill, attackEntity, clamp, getMouseOver, LivingEntityState, Mc189Simulation, onUpdateWalkingPlayer,
  smartProfile, TICK_MS, VoxelWorld, wrapAngleTo180, type MovementInput, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, GOAL, percent, RoundRun, START } from '../../core/render/roundRun';
import type { NormalizedInputEvent } from '../../core/types';

export interface FightConfig {
  smartBotAi: boolean;
  smartBotSkill?: SmartBotSkill;
  bot: 'rush' | 'blocker' | 'trade-hold';
  mode: 'first-to-5' | 'first-to-10' | 'timed' | 'endless';
  length: number;
  width: 1 | 2;
  blockLimit: number | null;
}

export const defaults: FightConfig = {
  smartBotAi: true, smartBotSkill: 'advanced',
  bot: 'rush', mode: 'endless', length: 28, width: 1, blockLimit: 16,
};

const DURATION = 60000;

export class FightRun extends RoundRun {
  get hotbar() { return loadout(['sword', 'block'], this.slot === 'sword' ? 1 : 2, [,this.remaining]); }
  slot: 'sword' | 'block' = 'sword';
  placed = 0;
  voidKills = 0;
  incoming = 0;
  knockbacks = 0;
  sprintHits = 0;
  lastDistance?: number;
  readonly hitDistances = new Average();
  readonly blocks = new Average();
  readonly durations = new Average();
  private lastAttack = -Infinity;
  private blockedTicks = 0;
  private tactics!: BridgeTactics;
  get botBlocks() { return this.tactics.placed; }

  constructor(readonly config: FightConfig, read: () => TickInput) {
    super('bridge-fight', read);
    this.reset();
  }

  get remaining() { return this.config.blockLimit === null ? Infinity : this.config.blockLimit - this.placed; }
  get sprintRate() { return percent(this.sprintHits, this.knockbacks); }
  get timeLeft() { return (DURATION - this.ticks * TICK_MS) / 1000; }
  get goal() {
    return this.config.mode === 'first-to-5' ? 5 : this.config.mode === 'first-to-10' ? 10 : Infinity;
  }
  get hasValidAttempt() { return this.attempts > 0 || this.incoming > 0 || this.knockbacks > 0 || this.placed > 0; }

  protected arena() {
    const { length, width, bot } = this.config;
    const world = new VoxelWorld()
      .fillBox({ x: -2, y: 0, z: -5 }, { x: 2, y: 0, z: -1 }, START)
      .fillBox({ x: 0, y: 0, z: 0 }, { x: width - 1, y: 0, z: length - 1 }, START)
      .fillBox({ x: -2, y: 0, z: length }, { x: 2, y: 0, z: length + 4 }, GOAL);
    const middle = length / 2;
    const holding = bot === 'trade-hold';
    const player = new LivingEntityState(0.5, 1, holding ? middle - 2 : 0.5, true);
    player.pitch = player.prevPitch = holding ? 9 : 3;
    const opponent = new LivingEntityState(0.5, 1, holding ? middle + 2 : length - 0.5, true);
    opponent.isPlayer = true;
    opponent.yaw = opponent.prevYaw = 180;
    opponent.heldItem = 'sword';
    this.placed = this.blockedTicks = 0;
    this.slot = 'sword';
    this.lastAttack = -Infinity;
    this.lastDistance = undefined;
    const tactics = new BridgeTactics(this.config.smartBotSkill ?? 'advanced', this.config.blockLimit);
    this.tactics = tactics;
    const sim: Mc189Simulation = new Mc189Simulation({
      world, player, entities: [opponent], smartBotAi: this.config.smartBotAi && {
        ...smartProfile, obstacleDelay: bot === 'blocker' ? 10 : 2,
      },
      smartBotSkill: this.config.smartBotSkill, profile: { simulatedPingMs: this.ping },
      entityInput: (entity, tick) => this.steer(entity, tick),
      botSteering: (entity, input, tick) => tactics.steer(sim, entity, input, tick),
    });
    if (sim.botAi) sim.subscribe(e => {
      if (e.type === 'tick') tactics.act(sim, opponent);
    });
    return sim;
  }

  onInput(e: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (e.kind === 'up') return;
    if (e.action === 'hotbar1') this.slot = 'sword';
    if (e.action === 'hotbar2') {
      this.slot = 'block';
      const p = this.sim.player;
      p.isUsingItem = p.isBlocking = false;
      p.useTicks = 0;
    }
  }

  private steer(bot: LivingEntityState, tick: number): MovementInput {
    const { player } = this.sim;
    const profile = this.config.bot;
    const dz = player.posZ - bot.posZ;
    // The blocker contests the lane instead of following a lateral bypass into the void.
    const lane = clamp(player.posX, 0.5, this.config.width - 0.5);
    const dx = (profile === 'rush' && Math.abs(dz) < 3 ? player.posX : lane) - bot.posX;
    const yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
    bot.yaw += wrapAngleTo180(yaw - bot.yaw);
    this.blockedTicks = bot.isCollidedHorizontally ? this.blockedTicks + 1 : 0;
    const afterHit = tick - this.lastAttack;
    const distance = Math.hypot(dx, dz);
    const standOff = profile === 'trade-hold' ? 2.1 : profile === 'blocker' ? 1.4 : 0.45;
    const forward = afterHit === 1 ? 0 : clamp((distance - standOff) * 2, -1, 1);
    return {
      moveForward: forward, sprint: forward > 0.8 && this.blockedTicks === 0,
      jump: this.blockedTicks >= (profile === 'blocker' ? 10 : 2),
    };
  }

  private counter() {
    const { sim } = this;
    const { player, entities: [bot], tickCount } = sim;
    if (sim.botAi) {
      if (bot.heldItem !== 'sword' || (this.config.bot === 'blocker' && bot.isCollidedHorizontally)) return;
      if (sim.botAi.attack(sim, bot)) {
        this.incoming++;
        soundEngine.play('miss');
      }
      return;
    }
    onUpdateWalkingPlayer(bot);
    const blocker = this.config.bot === 'blocker';
    // A frontal obstruction buys time to pass the blocker as it prepares to jump.
    if (blocker && (bot.isCollidedHorizontally || this.blockedTicks > 0)) return;
    if (tickCount - this.lastAttack < (this.config.bot === 'rush' ? 13 : 10)) return;
    const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
    const yaw = Math.atan2(-x, z) * 180 / Math.PI;
    const turn = wrapAngleTo180(yaw - bot.yaw);
    bot.yaw += blocker ? clamp(turn, -12, 12) : turn;
    bot.pitch = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1.1, Math.hypot(x, z)) * 180 / Math.PI;
    if (getMouseOver(sim.world, bot, [player], false, sim.profile).type !== 'ENTITY') return;
    const attack = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, sim.world, sim.profile));
    if (attack.type !== 'attackHit') return;
    this.lastAttack = tickCount;
    this.incoming++;
    soundEngine.play('miss');
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'blockPlaced') this.placed++;
    if (e.type === 'attackHit') {
      this.lastDistance = e.hitDistance;
      this.hitDistances.add(e.hitDistance);
      soundEngine.play('hit');
    }
    if (e.type === 'knockbackApplied') {
      this.knockbacks++;
      if (e.sprintBonus) this.sprintHits++;
    }
  }

  protected step(keys: TickInput) {
    const { sim } = this;
    const { player, entities: [bot] } = sim;
    const empty = this.slot === 'block' && this.remaining <= 0;
    const clicks = keys.useClicks;
    // Cap the whole press queue as well as held use, even on a burst in one tick.
    const useClicks = this.slot === 'sword' ? clicks : typeof clicks === 'number'
      ? Math.min(clicks, this.remaining) : clicks?.slice(0, this.remaining);
    sim.stepTick({ ...keys, heldItem: this.slot, useClicks, useHeld: !empty && keys.useHeld });
    const lost = player.posY < -5;
    const killed = bot.posY < -5;
    const crossed = player.onGround &&
      sim.world.getBlock(Math.floor(player.posX), Math.floor(player.posY) - 1, Math.floor(player.posZ)) === GOAL;
    const expired = this.config.mode === 'timed' && this.timeLeft <= 0;

    if (lost || killed || crossed) {
      const won = !lost;
      if (won && killed) this.voidKills++;
      const durationMs = sim.tickCount * TICK_MS;
      this.blocks.add(this.placed);
      this.durations.add(durationMs);
      this.record(won, lost ? 'Ins Void gefallen' : killed ? 'Void-Kill' : 'Ziel erreicht', {
        voidKill: won && killed, blocks: this.placed, durationMs,
      });
      this.done = expired || Math.max(this.wins, this.losses) >= this.goal;
      if (!this.done) this.reset();
    } else if (expired) {
      this.done = true;
    } else {
      this.counter();
    }
  }

  result(startedAt: string) {
    const { blockLimit, ...config } = this.config;
    return this.summary(startedAt, {
      ...config, blockLimit: blockLimit ?? 'unlimited', endless: config.mode === 'endless',
      winRate: this.rate, voidKills: this.voidKills, sprintKbPercent: this.sprintRate,
      knockbacks: this.knockbacks, incoming: this.incoming, avgBypassBlocks: this.blocks.value ?? 0,
      avgRoundMs: this.durations.value ?? 0,
      ...(this.hitDistances.value !== null && { avgHitDistance: this.hitDistances.value }),
    }, null);
  }
}
