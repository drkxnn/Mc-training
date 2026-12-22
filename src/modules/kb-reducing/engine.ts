import { loadout } from '../../core/ui/hotbar';
import { soundEngine } from '../../core/audio/soundEngine';
import {
  type SmartBotSkill, AxisAlignedBB, HITBOX, smartProfile, attackEntity, clamp, getMouseOver, LivingEntityState, Mc189Simulation, onUpdateWalkingPlayer,
  TICK_MS, VoxelWorld, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, percent, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';

export interface ReduceConfig {
  smartBotAi: boolean;
  smartBotSkill?: SmartBotSkill;
  mode: 'cps-reduce' | 'jump-reset' | 'hitselect' | 'stationary-infinity';
  threshold: number;
  goal: AttemptGoal;
  width: 1 | 2;
  hit: 'normal' | 'sprint' | 'stick';
  weapon: 'sword' | 'kb_stick';
  rhythm: 'signal' | 'variable';
  server: 'unlimited' | 'capped';
}

export const defaults: ReduceConfig = {
  smartBotAi: true, smartBotSkill: 'advanced', threshold: 1,
  mode: 'cps-reduce', goal: 'endless', width: 1, hit: 'sprint', weapon: 'kb_stick',
  rhythm: 'signal', server: 'unlimited',
};

export function jumpLabel(delta?: number) {
  return delta === undefined ? 'Kein Sprung' : delta === 0 ? '0 PERFECT'
    : delta < 0 ? delta + ' T zu früh' : '+' + delta + ' T zu spät';
}

// Compare peak displacement along the hit direction over the first ten movement ticks.
// Both simulations see the same bridge, initial velocity, look and movement keys.
class KnockbackSample {
  actual = 0;
  baseline = 0;
  private reference: Mc189Simulation;
  private x: number;
  private z: number;
  private dx: number;
  private dz: number;

  constructor({ player, entities: [bot], world, profile }: Mc189Simulation) {
    this.x = player.posX;
    this.z = player.posZ;
    const angle = Math.atan2(this.x - bot.posX, this.z - bot.posZ);
    this.dx = Math.sin(angle);
    this.dz = Math.cos(angle);
    this.reference = new Mc189Simulation({
      player: Object.assign(new LivingEntityState(0, 0, 0), player), world, profile,
    });
  }

  update(p: LivingEntityState, keys: TickInput) {
    const ref = this.reference.player;
    ref.yaw = p.yaw;
    this.reference.stepTick({ moveForward: keys.moveForward, moveStrafe: keys.moveStrafe,
      sprint: keys.sprint, sneak: keys.sneak });
    const distance = (e: LivingEntityState) => (e.posX - this.x) * this.dx + (e.posZ - this.z) * this.dz;
    this.actual = Math.max(this.actual, distance(p));
    this.baseline = Math.max(this.baseline, distance(ref));
  }

  get saved() { return this.baseline - this.actual; }
  get reduction() { return percent(this.saved, this.baseline); }
}

// Low rails and a cap hug the actual 0.6 × 1.8 hitbox. Normal collision resolution
// holds the training partner in place even during a sprint hit or incoming knockback.
function stationaryArena() {
  const world = new VoxelWorld().fillBox({ x: -8, y: 0, z: -16 }, { x: 9, y: 0, z: 10 }, START);
  const half = HITBOX.playerWidth / 2;
  const rail = (x: number, z: number, bounds: AxisAlignedBB) =>
    world.setBlock(x, 1, z, { ...START, bounds });
  rail(1, 3, new AxisAlignedBB(half, 0, 0, 1, .5, 1));
  rail(0, 2, new AxisAlignedBB(0, 0, 0, 1-half, .5, 1));
  rail(0, 3, new AxisAlignedBB(0, 0, half, 1, .5, 1));
  rail(1, 2, new AxisAlignedBB(0, 0, 0, 1, .5, 1-half));
  return world.fillBox({x:0, y:2, z:2}, {x:1, y:2, z:3},
    { ...START, bounds: new AxisAlignedBB(0, HITBOX.playerHeight-1, 0, 1, 1, 1) });
}

export class ReduceRun extends RoundRun {
  get hotbar() { return loadout([this.config.weapon]); }
  readonly distances = new Average();
  readonly reductions = new Average();
  readonly clicks = new Average();
  readonly timing = new Average();
  peakCps = 0;
  perfect = 0;
  selected = 0;
  received = 0;
  survived = 0;
  longest = 0;
  combo = 0;
  delta?: number;
  impactClicks = 0;
  sample?: KnockbackSample;
  private due = 0;
  private hitTick?: number;
  private lastPress?: number;
  private jumping = false;
  private resetTriggered = false;
  private counter = false;
  private premature = false;
  private lastHit = 0;
  private slowed = new Set<number>();
  private window: number[] = [];

  constructor(readonly config: ReduceConfig, read: () => TickInput) {
    super('kb-reducing', read);
    this.reset();
  }

  get stationary() { return this.config.mode === 'stationary-infinity'; }
  get signalTick() { return this.config.rhythm === 'signal' && !this.stationary ? this.due : 0; }
  get locked() { return this.sim.tickCount < this.signalTick; }
  get hasValidAttempt() { return this.attempts > 0 || (this.stationary && this.ticks > 0); }
  get countdown() { return (this.hitTick ?? this.due + 1 + this.sim.oneWayTicks) - this.sim.tickCount; }
  get perfectRate() { return percent(this.perfect, this.received); }
  get selectRate() { return percent(this.selected, this.received); }

  protected arena() {
    this.jumping = false;
    this.due = this.stationary ? 1 : this.config.rhythm === 'signal' ? 23 : 15 + Math.floor(Math.random() * 14);
    this.hitTick = this.lastPress = this.delta = this.sample = undefined;
    this.resetTriggered = this.premature = this.counter = false;
    this.combo = this.lastHit = this.impactClicks = 0;
    this.slowed.clear();
    const x = this.stationary ? 1 : this.config.width / 2;
    const bot = new LivingEntityState(x, 1, this.stationary ? 3 : 5, true);
    bot.isPlayer = true;
    bot.yaw = bot.prevYaw = 180;
    const player = new LivingEntityState(x, 1, 0.5, true);
    player.pitch = player.prevPitch = 9;
    const sprint = this.config.hit === 'sprint' || (!this.stationary && this.config.mode !== 'cps-reduce');
    bot.knockbackLevel = !sprint && this.config.hit === 'stick' ? 1 : 0;
    bot.heldItem = bot.knockbackLevel ? 'kb_stick' : 'sword';
    return new Mc189Simulation({
      player, entities: [bot],
      smartBotAi: !this.stationary && this.config.smartBotAi && { ...smartProfile, sprint }, smartBotSkill: this.config.smartBotSkill,
      botActive: (_, tick) => tick > this.due - (sprint ? 6 : 8),
      world: this.stationary ? stationaryArena() : new VoxelWorld().fillBox({ x: 0, y: 0, z: -3 }, { x: this.config.width - 1, y: 0, z: 32 }, START),
      profile: { simulatedPingMs: this.ping, maxAttackClicksPerTick: this.config.server === 'capped' ? 1 : 0 },
      entityInput: (_, tick) => {
        if (!this.stationary && this.config.smartBotAi) return {};
        const dx = player.posX - bot.posX, dz = player.posZ - bot.posZ;
        const distance = Math.hypot(dx, dz);
        bot.yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
        bot.pitch = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1, distance) * 180 / Math.PI;
        if (this.stationary) {
          const press = sprint && tick >= this.due && !bot.isCollidedHorizontally;
          return { moveForward: Number(press), sprint: press };
        }
        const approaching = tick > this.due - (sprint ? 10 : 13);
        const forward = this.hitTick ? clamp(distance - 1.6, -1, 1) : approaching ? 1 : 0;
        return { moveForward: forward, sprint: sprint && forward === 1 };
      },
    });
  }

  private strike() {
    const { sim } = this;
    const { entities: [bot], player } = sim;
    if (!sim.botAi) onUpdateWalkingPlayer(bot);
    if (sim.tickCount < this.due) return;
    if (this.stationary && this.config.hit === 'sprint' && !bot.serverSprintState) return;
    if (sim.botAi) {
      if (!sim.botAi.attack(sim, bot)) return;
    } else {
      if (getMouseOver(sim.world, bot, [player], false, sim.profile).type !== 'ENTITY') return;
      const hit = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, sim.world, sim.profile));
      if (hit.type !== 'attackHit') return;
    }
    // Server velocity is delivered post-movement. Tick zero is the first tick that can consume it.
    this.hitTick = sim.tickCount + sim.oneWayTicks + 1;
    if (this.stationary) this.due = sim.tickCount + 14;
    this.received++;
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'jumpResetTriggered' && e.entity === this.sim.player) this.resetTriggered = true;
    if (this.stationary) return;
    if (e.type === 'kbReduceSlowdownApplied') this.slowed.add(e.tick);
    if (e.type === 'attackHit' && e.fullHit) {
      const click = e.tick - this.sim.rttTicks;
      if (!this.hitTick || click < this.hitTick) this.premature = true;
      else if (this.counter && e.tick - this.lastHit <= 22) this.combo++;
      this.lastHit = e.tick;
    }
    if (e.type === 'hitSelectWindowHit' && this.config.mode === 'hitselect' && !this.counter &&
        !this.premature && this.slowed.has(e.tick - this.sim.rttTicks)) {
      this.counter = true;
      this.selected++;
      this.combo = 1;
      this.recorder.annotate({ hitselect: true });
    }
  }

  protected step(keys: TickInput) {
    const { sim, config } = this;
    const { player: p, entities: [bot] } = sim;
    const tick = sim.tickCount + 1;
    const jump = config.mode === 'jump-reset';
    const select = config.mode === 'hitselect';
    const clicks = keys.attackClicks ?? keys.attackClicksThisTick ?? 0;
    this.window.push(typeof clicks === 'number' ? clicks : clicks.length);
    if (this.window.length > 20) this.window.shift();
    this.peakCps = Math.max(this.peakCps, this.window.reduce((a,b) => a + b, 0));
    if (keys.jump && !this.jumping) this.lastPress = tick;
    this.jumping = !!keys.jump;
    // Measure early key presses for feedback, but never feed them into movement.
    // The start accent coincides with the strike. Velocity is consumed on the next client tick.
    if (tick < this.signalTick) {
      if ([8, 4].includes(this.signalTick - tick)) soundEngine.play('tick');
      keys = { ...keys, moveForward: 0, moveStrafe: 0, forwardHeld: false, backHeld: false,
        sprint: false, jump: false, sneak: false };
    } else if (tick === this.signalTick) soundEngine.play('accent');
    if (tick === this.hitTick) this.sample = new KnockbackSample(sim);
    sim.stepTick({ ...keys, heldItem: config.weapon, useClicks: 0, useHeld: false,
      attackClicks: jump ? 0 : clicks, attackHeld: !jump && keys.attackHeld });
    if (!this.hitTick) this.strike();
    const elapsed = this.hitTick === undefined ? -1 : tick - this.hitTick;
    if (this.sample && elapsed >= 0 && elapsed < 10) {
      this.sample.update(p, keys);
      if (elapsed === 0) {
        this.impactClicks = sim.attackClicksThisTick;
        this.clicks.add(this.impactClicks);
        this.recorder.annotate({ impactClicks: this.impactClicks });
      }
      if (jump && this.delta === undefined && this.lastPress !== undefined && this.hitTick !== undefined) {
        const delta = this.lastPress - this.hitTick;
        if (delta >= -6 && delta <= 6 && (delta !== 0 || this.resetTriggered)) {
          this.delta = delta;
          this.timing.add(delta * TICK_MS);
          if (!delta) this.perfect++;
          this.recorder.annotate({ jumpResetDelta: delta });
        }
      }
      if (elapsed === 9) {
        this.distances.add(this.sample.actual);
        this.reductions.add(this.sample.reduction);
        this.recorder.annotate({ reductionPercent: this.sample.reduction });
      }
    }
    const fell = p.posY < -2;
    if (this.stationary) {
      if (elapsed === 9 && this.sample) {
        const kb = this.sample.actual;
        this.record(kb < config.threshold && !fell, kb.toFixed(2) + ' Blöcke', {
          knockback: kb, reductionPercent: this.sample.reduction, impactClicks: this.impactClicks,
          jumpReset: this.resetTriggered,
        });
        this.hitTick = undefined;
        this.resetTriggered = false;
      }
      if (fell) {
        this.streak = 0;
        this.reset();
      }
      return;
    }
    const missed = !this.hitTick && (bot.posY < -2 || tick > this.due + 25);
    const finished = select ? this.combo >= 3 || elapsed >= 55 || (elapsed >= 10 && !this.counter)
      || (this.counter && tick - this.lastHit > 22) : elapsed >= 16;
    if (!fell && !missed && !finished) return;
    const alive = !fell && !!this.sample && p.posY >= 1;
    this.survived = alive ? this.survived + 1 : 0;
    this.longest = Math.max(this.longest, this.survived);
    const success = alive && (jump ? this.resetTriggered && this.delta === 0 : select ? this.combo >= 3 : this.slowedInWindow());
    const detail = jump ? jumpLabel(this.delta) : select ? this.combo + '/3 Combo' : this.impactClicks + ' Klicks im Treffer-Tick';
    this.record(success, fell ? 'Ins Void gefallen' : missed ? 'Kein Bot-Treffer' :
      detail + ' · ' + (this.sample?.saved ?? 0).toFixed(2) + ' Blöcke gespart', {
      combo: this.combo, counter: this.counter, survived: alive, impactClicks: this.impactClicks,
      knockback: this.sample?.actual ?? 0, reductionPercent: this.sample?.reduction ?? 0,
      jumpDeltaTicks: this.delta ?? 'none',
    }, (this.delta ?? 0) * TICK_MS);
    if (this.attempts === config.goal) this.done = true;
    else this.reset();
  }

  private slowedInWindow() {
    return [...this.slowed].some(t => this.hitTick !== undefined && t >= this.hitTick && t < this.hitTick + 10);
  }

  result(startedAt: string) {
    return this.summary(startedAt, {
      ...this.config, endless: this.stationary || this.config.goal === 'endless', received: this.received,
      avgKnockback: this.distances.value ?? 0, reductionPercent: this.reductions.value ?? 0,
      avgImpactClicks: this.clicks.value ?? 0, peakCps: this.peakCps, perfectPercent: this.perfectRate,
      hitselectPercent: this.selectRate, survivalStreak: this.longest,
    }, this.timing.value);
  }
}
