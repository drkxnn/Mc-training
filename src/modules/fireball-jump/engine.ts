import {
  BEDWARS_FIREBALL_PROFILE, LivingEntityState, Mc189Simulation, MOVEMENT, TICK_MS, VoxelWorld,
  type FireballProfile, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, GOAL, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';
import type { NormalizedInputEvent } from '../../core/types';

export interface JumpConfig {
  mode: 'gap-jump' | 'highground';
  goal: AttemptGoal;
  gap: number;
  height: number;
  progressive: boolean;
  requireSwitch: boolean;
  fireballProfile: FireballProfile;
}

export const defaults: JumpConfig = {
  mode: 'gap-jump', goal: 10, gap: 8, height: 3, progressive: false,
  requireSwitch: false, fireballProfile: { ...BEDWARS_FIREBALL_PROFILE },
};

export class JumpRun extends RoundRun {
  slot: 'sword' | 'fireball' = 'fireball';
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

  get gap() { return this.config.mode === 'highground' ? 3 : Math.min(18, this.config.gap + this.level); }
  get height() { return this.config.mode === 'gap-jump' ? 0 : Math.min(8, this.config.height + this.level); }
  private get level() { return this.config.progressive ? this.wins : 0; }
  get deltaTicks() {
    return this.impactTick !== undefined && this.jumpTick !== undefined ? this.impactTick - this.jumpTick : undefined;
  }
  get deltaMs() { return this.deltaTicks === undefined ? undefined : this.deltaTicks * TICK_MS; }

  protected arena() {
    this.slot = this.config.requireSwitch ? 'sword' : 'fireball';
    this.origin = this.throwTick = this.jumpTick = this.impactTick = this.pitch = undefined;
    this.peak = this.distance = 0;
    this.airborne = false;
    const world = new VoxelWorld()
      .fillBox({ x: -3, y: 0, z: -7 }, { x: 3, y: 0, z: 0 }, START)
      .fillBox({ x: -3, y: this.height, z: this.gap + 1 }, { x: 3, y: this.height, z: this.gap + 8 }, GOAL);
    const player = new LivingEntityState(0.5, 1, -2.5, true);
    player.pitch = player.prevPitch = 15;
    return new Mc189Simulation({
      player, world, profile: { simulatedPingMs: this.ping }, fireballProfile: this.config.fireballProfile,
    });
  }

  onInput(event: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (event.kind === 'up') return;
    if (event.action === 'hotbar1') this.slot = 'sword';
    if (event.action === 'hotbar2') this.slot = 'fireball';
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'fireballExploded') this.impactTick = e.tick;
  }

  protected step(keys: TickInput) {
    const { sim } = this;
    const p = sim.player;
    const tick = sim.tickCount + 1;
    const equipped = this.slot === 'fireball';
    const clicks = keys.useClicks;
    const use = equipped && !this.throwTick && (keys.useHeld || (typeof clicks === 'number' ? clicks : clicks?.length));
    if (use) {
      this.throwTick = tick;
      this.pitch = p.pitch;
    }
    // Item use calls sim.launchFireball inside the click phase, including RTT spawn delay.
    sim.stepTick({
      ...keys, heldItem: this.slot, jump: equipped && keys.jump, attackClicks: 0, attackHeld: false,
      useClicks: use ? (Array.isArray(clicks) && clicks.length ? clicks.slice(0, 1) : 1) : 0, useHeld: false,
    });
    if (!this.jumpTick && p.jumpTicks === MOVEMENT.jumpCooldownTicks) {
      this.jumpTick = tick;
      this.origin = { x: p.prevPosX, z: p.prevPosZ };
    }
    if (this.deltaMs !== undefined && (tick === this.jumpTick || tick === this.impactTick))
      this.recorder.annotate({ jumpToImpactMs: this.deltaMs });
    if (this.origin) this.distance = Math.hypot(p.posX - this.origin.x, p.posZ - this.origin.z);
    this.peak = Math.max(this.peak, p.posY - 1);
    this.airborne ||= !p.onGround;
    const landed = this.airborne && p.onGround;
    const start = this.jumpTick ?? this.throwTick;
    const timeout = start !== undefined && tick - start >= 80;
    if (!landed && p.posY >= -6 && !timeout) return;

    const target = landed && sim.world.getBlock(Math.floor(p.posX), Math.floor(p.posY) - 1, Math.floor(p.posZ)) === GOAL;
    const won = target && this.deltaTicks !== undefined;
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
      successPercent: this.rate, avgDistance: this.distances.value ?? 0, avgPeakHeight: this.peaks.value ?? 0,
      ...(this.pitches.value !== null && { avgPitch: this.pitches.value }),
      ...(delta !== null && { avgDeltaTicks: delta }),
    }, delta === null ? null : delta * TICK_MS);
  }
}
