import { soundEngine } from '../audio/soundEngine';
import {
  SOLID_BLOCK, TICK, TICK_MS, TickRecorder, type Mc189Simulation,
  type PhysicsEvent, type ReplayClip, type TickInput,
} from '../physics/mc189';
import { useAppStore } from '../storage/appStore';
import type { KnownModuleId, SessionResult, TimingEvent } from '../types';
import type { TrainingRun } from './trainingController';

export const START = Object.freeze({ ...SOLID_BLOCK, surface: 'buildable_all' as const });
export const GOAL = Object.freeze({ ...SOLID_BLOCK, goal: true });
export const arenaOptions = {
  blockColor: (_: unknown, block: typeof SOLID_BLOCK) =>
    block === START ? 0xa8c0d4 : block === GOAL ? 0x3fa85b : 0x7ea9cc,
  showProjectileTrails: true,
};

export type AttemptGoal = 10 | 20 | 'endless';
export type Metrics = Record<string, number | boolean | string>;
export const percent = (hits: number, total: number) => total ? 100 * hits / total : 0;

export function clock(ticks: number) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(Math.floor(ticks / 1200)) + ':' + pad(Math.floor(ticks / 20) % 60) + '.' + pad(ticks % 20 * 5);
}

export class Average {
  private total = 0;
  private count = 0;
  add(value: number | undefined) {
    if (value !== undefined) {
      this.total += value;
      this.count++;
    }
  }
  get value() { return this.count ? this.total / this.count : null; }
}

// The controller owns pointer lock. Swap only the simulation between attempts,
// including its pending server packets, world and rolling recorder subscription.
export abstract class RoundRun implements TrainingRun {
  abstract readonly hotbar: import('../ui/hotbar').Hotbar;
  sim!: Mc189Simulation;
  done = false;
  ticks = 0;
  attempts = 0;
  wins = 0;
  streak = 0;
  bestStreak = 0;
  feedback = '';
  lastFailReason = '';
  lastFailClip: ReplayClip | null = null;
  readonly ping = useAppStore.getState().settings.simulatedPingMs;
  getTargetBoxes?(): readonly import('./mc189Renderer').RenderTargetBox[];
  readonly recorder = new TickRecorder({ fullRun: true, targetBoxes: () => this.getTargetBoxes?.() ?? [] });
  private unsubscribe?: () => void;
  private remainder = 0;
  private events: TimingEvent[] = [];

  constructor(private moduleId: KnownModuleId, private read: () => TickInput) {}
  protected abstract arena(): Mc189Simulation;
  protected abstract step(input: TickInput): void;
  protected abstract event(event: PhysicsEvent): void;
  abstract result(startedAt: string): SessionResult;

  get rate() { return percent(this.wins, this.attempts); }
  get progress() { return { elapsedMs: this.ticks * TICK_MS, hits: this.wins }; }
  get losses() { return this.attempts - this.wins; }

  protected reset() {
    this.unsubscribe?.();
    this.sim = this.arena();
    this.recorder.attach(this.sim);
    this.unsubscribe = this.sim.subscribe(e => this.event(e));
  }

  restartAttempt() {
    this.remainder = 0;
    this.feedback = '';
    this.reset();
  }

  advance(deltaMs: number) {
    // Preserve fractional frames and stop exactly at the final tick, even on a slow frame.
    this.remainder = Math.min(this.remainder + deltaMs, TICK.maxTicksPerFrame * TICK_MS);
    while (!this.done && this.remainder >= TICK_MS) {
      this.remainder -= TICK_MS;
      this.ticks++;
      this.step(this.read());
    }
    this.sim.renderPartialTicks = this.done ? 1 : this.remainder / TICK_MS;
  }

  protected record(won: boolean, message: string, meta: Metrics, deltaMs = 0, eventTick = this.ticks) {
    this.feedback = message;
    this.attempts++;
    if (won) {
      this.wins++;
      this.bestStreak = Math.max(this.bestStreak, ++this.streak);
    } else {
      this.streak = 0;
      this.lastFailReason = message;
      this.lastFailClip = this.recorder.captureClip();
    }
    soundEngine.play(won ? 'hit' : 'miss');
    this.events.push({
      id: 'round-' + this.attempts, timestamp: eventTick * TICK_MS,
      action: null, code: '', outcome: won ? 'perfect' : 'miss', deltaMs, meta,
    });
    if (this.events.length > 200) this.events.shift();
  }

  protected summary(startedAt: string, custom: Metrics, avgDeltaMs: number | null): SessionResult {
    return {
      id: this.moduleId + '-' + Date.now(), moduleId: this.moduleId, startedAt,
      endedAt: new Date().toISOString(), durationMs: this.ticks * TICK_MS,
      score: Math.round(this.wins * this.rate), events: this.events.slice(),
      metrics: {
        hits: this.wins, misses: this.losses, totalAttempts: this.attempts,
        accuracyPercent: this.rate, bestStreak: this.bestStreak, avgDeltaMs,
        custom: { simulatedPingMs: this.ping, ...custom },
      },
    };
  }

  dispose() {
    this.unsubscribe?.();
    this.recorder.dispose();
  }
}
