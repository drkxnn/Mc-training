import { loadout } from '../../core/ui/hotbar';
import {
  BEDWARS_FIREBALL_PROFILE, LivingEntityState, Mc189Simulation, MOVEMENT, TICK_MS, VoxelWorld,
  type FireballProfile, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, GOAL, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';
import type { NormalizedInputEvent } from '../../core/types';

export interface JumpConfig {
  mode: 'gap-jump' | 'highground' | 'tnt-jump';
  tntGap?: number;
  tntHeight?: number;
  goal: AttemptGoal;
  gap: number;
  height: number;
  progressive: boolean;
  requireSwitch: boolean;
  fireballProfile: FireballProfile;
}

export const defaults: JumpConfig = {
  mode: 'gap-jump', goal: 'endless', gap: 8, height: 3, progressive: false,
  requireSwitch: false, fireballProfile: { ...BEDWARS_FIREBALL_PROFILE },
};

export class JumpRun extends RoundRun {
  get hotbar() { return loadout(['sword', this.tnt ? 'tnt' : 'fireball'], this.slot === 'sword' ? 1 : 2, [, this.tnt ? 3 - this.charges : Number(this.pitch === undefined)]); }
  slot: 'sword' | 'fireball' | 'tnt' = 'fireball';
  charges = 0;
  private detonated = 0;
  jumpTick?: number;
  impactTick?: number;
  pitch?: number;
  distance = 0;
  peak = 0;
  last = '';
  readonly deltas = new Average();
  readonly pitches = new Average();
  readonly distances = new Average();
  readonly peaks = new Average();
  private origin?: { x: number; z: number };
  private throwTick?: number;
  private airborne = false;

  constructor(readonly config: JumpConfig, read: () => TickInput) {
    super('fireball-jump', read);
    this.reset();
  }

  get tnt() { return this.config.mode === 'tnt-jump'; }
  get gap() {
    if (this.tnt) return Math.min(24, Math.max(12, this.config.tntGap ?? this.config.gap) + this.level);
    return this.config.mode === 'highground' ? 3 : Math.min(18, this.config.gap + this.level);
  }
  get height() {
    if (this.tnt) return this.config.tntHeight ?? 0;
    return this.config.mode === 'gap-jump' ? 0 : Math.min(8, this.config.height + this.level);
  }
  private get level() { return this.config.progressive ? this.wins : 0; }
  get deltaTicks() {
    return this.impactTick !== undefined && this.jumpTick !== undefined ? this.impactTick - this.jumpTick : undefined;
  }
  get deltaMs() { return this.deltaTicks === undefined ? undefined : this.deltaTicks * TICK_MS; }

  protected arena() {
    this.slot = this.config.requireSwitch ? 'sword' : this.tnt ? 'tnt' : 'fireball';
    this.charges = this.detonated = 0;
    this.origin = this.throwTick = this.jumpTick = this.impactTick = this.pitch = undefined;
    this.peak = this.distance = 0;
    this.airborne = false;
    const world = new VoxelWorld()
      .fillBox({ x: -3, y: 0, z: -7 }, { x: 3, y: 0, z: 0 }, START)
      .fillBox({ x: -3, y: this.height, z: this.gap + 1 }, { x: 3, y: this.height, z: this.gap + 8 }, GOAL);
    const player = new LivingEntityState(0.5, 1, -2.5, true);
    player.pitch = player.prevPitch = this.tnt ? 28 : 15;
    return new Mc189Simulation({
      player, world, profile: { simulatedPingMs: this.ping }, fireballProfile: this.config.fireballProfile,
      tntProfile: { selfDamage: 2 },
    });
  }

  onInput(event: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (event.kind === 'up') return;
    if (event.action === 'hotbar1') this.slot = 'sword';
    if (event.action === 'hotbar2') this.slot = this.tnt ? 'tnt' : 'fireball';
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'fireballExploded') this.impactTick = e.tick;
    if (e.type === 'tntPrimed') {
      this.charges++;
      this.throwTick ??= e.tick;
      this.pitch ??= this.sim.player.pitch;
    }
    if (e.type === 'tntExploded') {
      this.detonated++;
      if (this.impactTick === undefined) {
        this.impactTick = e.tick;
        this.jumpTick = e.jumpDeltaTicks === null ? undefined : e.tick - e.jumpDeltaTicks;
      }
    }
  }

  protected step(keys: TickInput) {
    const { sim } = this;
    const p = sim.player;
    const tick = sim.tickCount + 1;
    const equipped = this.slot !== 'sword';
    const clicks = keys.useClicks;
    const available = this.tnt ? this.charges < 3 && !this.impactTick : !this.throwTick;
    const use = equipped && available && ((!this.tnt && keys.useHeld) || (typeof clicks === 'number' ? clicks : clicks?.length));
    if (use && !this.tnt) {
      this.throwTick = tick;
      this.pitch = p.pitch;
    }
    // Item use calls sim.launchFireball inside the click phase, including RTT spawn delay.
    sim.stepTick({
      ...keys, heldItem: this.slot, jump: equipped && keys.jump, attackClicks: 0, attackHeld: false,
      useClicks: use ? (Array.isArray(clicks) && clicks.length ? clicks.slice(0, 1) : 1) : 0, useHeld: false,
    });
    if (p.jumpTicks === MOVEMENT.jumpCooldownTicks && (this.tnt ? !this.impactTick || tick === this.impactTick : !this.jumpTick)) {
      this.jumpTick = tick;
      this.origin = { x: p.prevPosX, z: p.prevPosZ };
    }
    if (this.deltaMs !== undefined && (tick === this.jumpTick || tick === this.impactTick))
      this.recorder.annotate({ jumpToImpactMs: this.deltaMs });
    if (this.origin) this.distance = Math.hypot(p.posX - this.origin.x, p.posZ - this.origin.z);
    this.peak = Math.max(this.peak, p.posY - 1);
    if (this.tnt && !this.impactTick) this.airborne = false;
    else this.airborne ||= !p.onGround;
    const landed = this.airborne && p.onGround;
    const start = this.tnt ? this.impactTick : this.jumpTick ?? this.throwTick;
    const timeout = start !== undefined && tick - start >= 80;
    if (!landed && p.posY >= -6 && !timeout) return;

    // On a long TNT jump the front of the hitbox can land while its centre is still over the void.
    const target = landed && (this.tnt ? p.posY === this.height + 1 && p.boundingBox.maxZ > this.gap + 1 :
      sim.world.getBlock(Math.floor(p.posX), Math.floor(p.posY) - 1, Math.floor(p.posZ)) === GOAL);
    const won = target && this.deltaTicks !== undefined && (!this.tnt || this.detonated > 0);
    this.deltas.add(this.deltaTicks);
    this.pitches.add(this.pitch);
    this.distances.add(this.distance);
    this.peaks.add(this.peak);
    const timing = this.deltaTicks === undefined ? '–' : this.deltaTicks + ' T / ' + this.deltaMs + ' ms';
    this.last = timing + ' · ' + (this.pitch?.toFixed(1) ?? '–') + '° · Weite ' + this.distance.toFixed(2)
      + ' · Höhe ' + this.peak.toFixed(2);
    this.record(won, won ? 'Ziel erreicht' : !this.jumpTick ? 'Kein Absprung' : !this.impactTick ? 'Kein Einschlag'
      : timeout ? 'Zeit abgelaufen' : 'Ziel verfehlt', {
      gap: this.gap, height: this.height, distance: this.distance, peakHeight: this.peak,
      ...(this.tnt && { charges: this.charges, detonations: this.detonated, fuseTicks: this.sim.tntProfile.fuseTicks }),
      ...(this.pitch !== undefined && { pitch: this.pitch }),
      ...(this.deltaTicks !== undefined && { deltaTicks: this.deltaTicks, deltaMs: this.deltaMs! }),
    }, this.deltaMs);
    if (this.attempts === this.config.goal) this.done = true;
    else this.reset();
  }

  result(startedAt: string) {
    const { fireballProfile, ...settings } = this.config;
    const delta = this.deltas.value;
    return this.summary(startedAt, {
      ...settings, fireballProfile: JSON.stringify(fireballProfile), endless: settings.goal === 'endless',
      ...(this.tnt && { tntGap: this.config.tntGap ?? Math.max(12, this.config.gap), tntHeight: this.height }),
      successPercent: this.rate, avgDistance: this.distances.value ?? 0, avgPeakHeight: this.peaks.value ?? 0,
      ...(this.pitches.value !== null && { avgPitch: this.pitches.value }),
      ...(delta !== null && { avgDeltaTicks: delta }),
    }, delta === null ? null : delta * TICK_MS);
  }
}
