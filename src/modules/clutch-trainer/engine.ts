import { loadout } from '../../core/ui/hotbar';
import { soundEngine } from '../../core/audio/soundEngine';
import {
  attackEntity, BEDWARS_FIREBALL_PROFILE, LivingEntityState, Mc189Simulation,
  rayTraceBlocks, SOLID_BLOCK, TICK_MS, VANILLA_189_PROFILE, VoxelWorld,
  type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, percent, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';
import type { KeybindConfig, NormalizedInputEvent, SessionResult } from '../../core/types';

export function survivalRates(sessions: readonly SessionResult[]) {
  const groups = new Map<string, { saves: number; attempts: number }>();
  for (const { moduleId, metrics } of sessions) {
    const label = metrics.custom?.kbLabel;
    if (moduleId !== 'clutch-trainer' || typeof label !== 'string') continue;
    const group = groups.get(label) ?? { saves: 0, attempts: 0 };
    group.saves += metrics.hits;
    group.attempts += metrics.totalAttempts;
    groups.set(label, group);
  }
  return Array.from(groups, ([label, group]) => ({
    label, ...group, rate: percent(group.saves, group.attempts),
  }));
}

export interface ClutchConfig {
  mode: 'single-hit' | 'double-hit' | 'fireball-splash' | 'ladder-clutch' | 'water-mlg';
  direction: 'links' | 'rechts' | 'zufällig';
  sprint: boolean;
  strength: number;
  length: number;
  height: number;
  goal: AttemptGoal;
}

export const defaults: ClutchConfig = {
  mode: 'single-hit', direction: 'zufällig', sprint: false, strength: 1,
  length: 11, height: 8, goal: 10,
};

export function retryCode(keys: KeybindConfig) {
  return ['KeyR', 'KeyT', 'KeyF', 'F8'].find(code => !Object.values(keys).includes(code)) ?? 'F8';
}
const SIGNAL = 12;
export class ClutchRun extends RoundRun {
  get hotbar() {
    if (!this.drop) return loadout(['block'], 1, [3 - this.placed]);
    if (this.config.mode === 'ladder-clutch') return loadout(['ladder']);
    return loadout([this.sim.bucketFull ? 'water_bucket' : 'empty_bucket']);
  }
  side = 1;
  placed = 0;
  stable = 0;
  reactionMs?: number;
  readonly reactions = new Average();
  readonly blocksPerSave = new Average();
  private clicks = 0;
  private activeTicks = 0;
  private impact?: number;
  private lastImpulse = 0;
  private airborne = false;
  private landed = false;
  private placedTick?: number;
  private caught = false;
  private landing?: Extract<PhysicsEvent, { type: 'mlgLanding' }>;
  readonly fallDamage = new Average();
  readonly timing = new Average();
  lastLanding = '';
  confirmation = 0;
  private pending?: () => void;

  onInput(e: Pick<NormalizedInputEvent, 'kind' | 'code'>) {
    if (!this.drop || e.kind !== 'down' || e.code !== this.retry || this.done) return;
    if (this.pending) this.completeDrop();
    else this.reset();
  }

  override advance(deltaMs: number) {
    super.advance(deltaMs);
    // Keep the landing pose still instead of interpolating the final fall step repeatedly.
    if (this.confirmation) this.sim.renderPartialTicks = 1;
  }

  private completeDrop(restart = true) {
    this.pending?.();
    this.pending = undefined;
    this.confirmation = 0;
    if (this.attempts === this.config.goal) this.done = true;
    else if (restart) this.reset();
  }

  constructor(readonly config: ClutchConfig, read: () => TickInput, readonly retry = 'KeyR') {
    super('clutch-trainer', read);
    this.reset();
  }

  get cps() { return this.clicks * 1000 / Math.max(TICK_MS, this.activeTicks * TICK_MS); }
  get ready() { return this.impact === undefined || this.sim.tickCount < this.impact; }
  get drop() { return this.config.mode === 'water-mlg' || this.config.mode === 'ladder-clutch'; }
  get dropHeight() { return Math.min(40, Math.max(15, this.config.height)); }
  get countdown() { return Math.max(0, SIGNAL - this.sim.tickCount); }
  get label() {
    if (this.drop) return this.config.mode + ' · ' + this.dropHeight + ' Blöcke';
    return this.config.mode + (this.config.mode === 'fireball-splash' ? '' : this.config.sprint ? ' Sprint' : ' Standard')
      + ' · ' + this.config.strength.toFixed(1) + '×';
  }

  protected arena() {
    const { direction, length, height, strength } = this.config;
    this.side = direction === 'zufällig' ? (Math.random() < 0.5 ? -1 : 1) : direction === 'links' ? 1 : -1;
    this.placed = this.stable = this.lastImpulse = 0;
    this.impact = this.reactionMs = undefined;
    this.airborne = this.landed = false;
    if (this.drop) {
      this.confirmation = 0;
      this.placedTick = this.landing = undefined;
      this.caught = false;
      this.impact = SIGNAL;
      const h = this.dropHeight;
      const world = new VoxelWorld().fillBox({ x: -3, y: 0, z: -3 }, { x: 3, y: 0, z: 3 }, START)
        .setBlock(0,h,0,START);
      const player = new LivingEntityState(0.5,h+1,0.5,true);
      const ladder = this.config.mode === 'ladder-clutch';
      if (ladder) world.fillBox({ x: -2, y: 1, z: 1 }, { x: 2, y: h+2, z: 1 }, START);
      player.pitch = player.prevPitch = ladder ? 70 : 90;
      return new Mc189Simulation({ world, player, profile: { simulatedPingMs: this.ping } });
    }
    const z = -Math.floor(length / 2);
    const world = new VoxelWorld().fillBox({ x: 0, y: height - 1, z }, { x: 0, y: height - 1, z: z + length - 1 }, START);
    const player = new LivingEntityState(0.5, height, 0.5, true);
    player.pitch = player.prevPitch = 30;
    return new Mc189Simulation({
      player, world,
      profile: {
        simulatedPingMs: this.ping,
        knockbackHorizontal: VANILLA_189_PROFILE.knockbackHorizontal * strength,
        knockbackExtraHorizontal: VANILLA_189_PROFILE.knockbackExtraHorizontal * strength,
      },
      fireballProfile: { ...BEDWARS_FIREBALL_PROFILE, horizontalForce: 1.4 * strength, verticalForce: 0.7 },
    });
  }

  private impulse(tick: number) {
    const { sim, side, config } = this;
    const p = sim.player;
    const source = new LivingEntityState(p.posX - side * 2, p.posY, p.posZ);
    source.prevYaw = source.yaw = -90 * side;
    if (config.mode === 'fireball-splash') {
      // Shoot into the side of the bridge, below the player's expanded hitbox.
      source.posY = source.prevPosY = p.posY + 0.4 - source.eyeHeight;
      source.pitch = source.prevPitch = 30;
      sim.entities.push(source);
      sim.launchFireball(source);
    } else {
      source.serverSprintState = source.isSprinting = config.sprint;
      sim.applyServerVelocity(p, 'set', () => attackEntity(source, p, sim.world, sim.profile));
      this.lastImpulse = tick + sim.oneWayTicks;
      this.impact ??= this.lastImpulse;
      this.stable = 0;
    }
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'fireballExploded') {
      this.impact = this.lastImpulse = e.tick + this.sim.oneWayTicks;
    }
    if (e.type === 'blockPlaced') this.placed++;
    if (e.type === 'blockPlaced' || e.type === 'waterPlaced') this.placedTick = e.tick;
    if (e.type === 'ladderGrabbed' && e.fallHeight > 0) this.caught = true;
    if (e.type === 'mlgLanding') this.landing = e;
  }

  private dropTick(keys: TickInput) {
    if (this.confirmation > 0) {
      if (--this.confirmation === 0) this.completeDrop();
      return;
    }
    const { sim } = this;
    const tick = sim.tickCount + 1;
    const ladder = this.config.mode === 'ladder-clutch';
    const active = tick > SIGNAL;
    if (tick === SIGNAL) soundEngine.play('accent');
    if (tick === SIGNAL+1) sim.world.removeBlock(0,this.dropHeight,0);
    const use = this.placedTick === undefined;
    const clicks = keys.useClicks;
    sim.stepTick(active ? { ...keys, heldItem: ladder ? 'ladder' : 'water_bucket',
      attackHeld: false, attackClicks: 0, useHeld: use && keys.useHeld,
      useClicks: !use ? 0 : typeof clicks === 'number' ? Math.min(1, clicks) : clicks?.slice(0,1) } : {});
    if (tick === SIGNAL+1) this.recorder.annotate({ plannedDrop: true });
    if (!active || (!this.caught && !sim.player.onGround && sim.player.posY > -3 && tick < SIGNAL+100)) return;
    const damage = this.landing?.fallDamage ?? sim.player.damageTaken;
    const delta = ladder ? (this.caught && this.placedTick !== undefined ? tick-this.placedTick : undefined)
      : this.landing?.timingDeltaTicks ?? undefined;
    const won = damage === 0 && (ladder ? this.caught : !!this.landing?.inWater && delta !== undefined);
    this.fallDamage.add(damage);
    this.timing.add(delta);
    this.lastLanding = (delta === undefined ? '–' : delta + ' T / ' + delta*TICK_MS + ' ms') + ' · Schaden ' + damage;
    const message = won ? ladder ? 'Leiter gegriffen' : 'MLG gelungen' : 'Fall nicht abgefangen';
    const landingTick = this.ticks;
    this.pending = () => this.record(won, message, { height: this.dropHeight, fallDamage: damage, saved: won,
      ...(delta !== undefined && { timingDeltaTicks: delta }) }, (delta ?? 0)*TICK_MS, landingTick);
    if (won) {
      this.confirmation = 20;
      this.feedback = message;
    } else this.completeDrop();
  }

  protected step(keys: TickInput) {
    if (this.drop) return this.dropTick(keys);
    const { sim, config } = this;
    const tick = sim.tickCount + 1;
    const p = sim.player;
    const active = !this.ready;
    const ray = active && rayTraceBlocks(sim.world, p);
    const sideHit = ray && ray.face === (this.side === 1 ? 'EAST' : 'WEST');
    if (sideHit) this.reactionMs ??= (tick - this.impact!) * TICK_MS;
    if (active && !this.landed) {
      this.activeTicks++;
      this.clicks += typeof keys.useClicks === 'number' ? keys.useClicks : keys.useClicks?.length ?? 0;
    }
    const canPlace = sideHit && this.placed < 3;
    sim.stepTick(active ? {
      ...keys, heldItem: 'block', attackClicks: 0, attackHeld: false,
      useClicks: canPlace ? keys.useClicks : 0, useHeld: !!canPlace && keys.useHeld,
    } : {});
    if (tick === SIGNAL) soundEngine.play('accent');
    if (tick === SIGNAL || (config.mode === 'double-hit' && tick === SIGNAL + 10)) this.impulse(tick);
    if (config.mode === 'fireball-splash' && this.impact !== undefined) sim.entities.length = 0;
    if (!active) return;

    this.airborne ||= !p.onGround;
    const finalImpulse = config.mode !== 'double-hit' || tick > SIGNAL + 10;
    if (finalImpulse && tick > this.lastImpulse && this.airborne && p.onGround) {
      this.landed = true;
      const below = sim.world.getBlock(Math.floor(p.posX), Math.floor(p.posY) - 1, Math.floor(p.posZ));
      this.stable = below === SOLID_BLOCK ? this.stable + 1 : 0;
    } else this.stable = 0;

    const saved = this.stable >= 10;
    if (!saved && p.posY >= 0 && tick < SIGNAL + 80) return;
    this.reactions.add(this.reactionMs);
    if (saved) this.blocksPerSave.add(this.placed);
    if (saved) this.recorder.annotate({ clutchBlocks: this.placed });
    this.record(saved, saved ? 'Gerettet' : p.posY < 0 ? 'Ins Void gefallen' : 'Keine stabile Extension', {
      direction: this.side === 1 ? 'links' : 'rechts', blocks: this.placed,
      ...(this.reactionMs !== undefined && { reactionMs: this.reactionMs }),
    }, this.reactionMs);
    if (this.attempts === config.goal) this.done = true;
    else this.reset();
  }

  result(startedAt: string) {
    if (this.pending) this.completeDrop(false);
    if (this.drop) return this.summary(startedAt, {
      mode: this.config.mode, height: this.dropHeight, goal: this.config.goal, endless: this.config.goal === 'endless',
      survivalPercent: this.rate, avgFallDamage: this.fallDamage.value ?? 0,
      ...(this.timing.value !== null && { avgTimingDeltaTicks: this.timing.value }),
    }, this.timing.value === null ? null : this.timing.value * TICK_MS);
    return this.summary(startedAt, {
      ...this.config, kbLabel: this.label, endless: this.config.goal === 'endless', survivalPercent: this.rate,
      placementCps: this.cps, ...(this.wins && { blocksPerSave: this.blocksPerSave.value! }),
    }, this.reactions.value);
  }
}
