import { loadout } from '../../core/ui/hotbar';
import { soundEngine } from '../../core/audio/soundEngine';
import {
  clamp, COMBAT, DEFAULT_ROLLING_TICKS, eyePosition, TICK_MS, TickRecorder,
  type Mc189Simulation, type PhysicsEvent, type ReplayClip, type TickInput,
} from '../../core/physics/mc189';
import { mean, type TrainingRun } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import type { SessionResult } from '../../core/types';
import { combatArena, tradeAttack, type CombatConfig, type Focus } from './arena';

type Technique = Exclude<Focus, 'free'>;
interface Hit {
  timeMs: number;
  distance: number;
  critical: boolean;
  kb: 'SPRINT-KB' | 'BASE-KB' | 'KEIN KB';
  technique?: Technique;
  resetDelayMs?: number;
  releaseMs?: number;
  sprintResetMs?: number;
}

export class CombatRun implements TrainingRun {
  get hotbar() { return loadout(['sword']); }
  sim: Mc189Simulation;
  done = false;
  elapsed = 0;
  hits: Hit[] = [];
  private wTapResets = 0;
  get wTapRate() { return this.hits.length ? Math.round(100 * this.wTapResets / this.hits.length) : 0; }
  misses = 0;
  penalties = 0;
  penaltyUntil = 0;
  incoming = 0;
  spacingHits = 0;
  combo = 0;
  bestCombo = 0;
  sprintChain = 0;
  bestChain = 0;
  readonly durationMs?: number;
  readonly hitGoal?: number;
  lastFailClip: ReplayClip | null = null;
  lastFailReason = '';
  readonly recorder: TickRecorder;
  private unsubscribe: () => void;
  private input: TickInput = {};
  private wasForward = false;
  private wasBack = false;
  private wasBlocking = false;
  private lastTrade = -Infinity;

  get hasValidAttempt() {
    return this.hits.length > 0 || this.misses > 0 || this.incoming > 0;
  }

  constructor(readonly config: CombatConfig, read: () => TickInput) {
    if (config.goal === 'endless') {
      // Unbounded run: ends only manually
    } else if (config.goal.endsWith('hits')) {
      this.hitGoal = parseInt(config.goal, 10);
    } else {
      this.durationMs = parseInt(config.goal, 10) * 1000;
    }
    this.sim = combatArena(config, () => {
      this.input = read();
      return this.input;
    });
    this.recorder = new TickRecorder({ fullRun: true, rollingBuffer: true, maxRollingTicks: DEFAULT_ROLLING_TICKS });
    this.recorder.attach(this.sim);
    this.unsubscribe = this.sim.subscribe(this.onEvent);
  }

  get last() { return this.hits.at(-1); }
  get progress() { return { elapsedMs: this.elapsed, hits: this.hits.length }; }
  get proximity() {
    const { player, entities: [bot] } = this.sim;
    return Math.hypot(player.posX - bot.posX, player.posY - bot.posY, player.posZ - bot.posZ);
  }
  get spacing() {
    const eye = eyePosition(this.sim.player);
    const box = this.sim.entities[0].boundingBox;
    return Math.hypot(
      eye.x - clamp(eye.x, box.minX, box.maxX),
      eye.y - clamp(eye.y, box.minY, box.maxY),
      eye.z - clamp(eye.z, box.minZ, box.maxZ),
    );
  }
  get hurtWindow() { return this.sim.profile.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor; }
  get hurtTicks() {
    return Math.max(0, this.sim.entities[0].hurtResistantTime - this.hurtWindow);
  }

  advance(deltaMs: number) {
    if (!this.done) this.sim.advance(deltaMs);
  }

  private onEvent = (e: PhysicsEvent) => {
    const { sim, last } = this;
    switch (e.type) {
      case 'attackHit':
        if (sim.target.type !== 'ENTITY') break;
        this.hits.push({
          timeMs: e.timeMs, distance: sim.target.distance, critical: e.critical, kb: 'KEIN KB',
        });
        this.bestCombo = Math.max(this.bestCombo, ++this.combo);
        soundEngine.play('hit');
        break;
      case 'knockbackApplied':
        if (last && e.target === sim.entities[0]) {
          last.kb = e.sprintBonus ? 'SPRINT-KB' : 'BASE-KB';
          this.sprintChain = e.sprintBonus ? this.sprintChain + 1 : 0;
          this.bestChain = Math.max(this.bestChain, this.sprintChain);
          if (!e.sprintBonus && this.hits.length > 1) {
            this.lastFailReason = 'Kein Sprint-Reset (Base-KB)';
            this.lastFailClip = this.recorder.captureClip();
          }
        }
        break;
      case 'attackMiss':
        if (e.reason === 'INVULNERABLE' || e.reason === 'COOLDOWN') break;
        this.misses++;
        this.lastFailReason = e.reason === 'MISS' ? 'Fehlschlag (10T Miss-Penalty)' : 'Fehlschlag';
        this.lastFailClip = this.recorder.captureClip();
        if (e.reason === 'MISS' && sim.leftClickCounter === sim.profile.missPenaltyTicks) {
          this.penalties++;
          this.penaltyUntil = e.timeMs + sim.leftClickCounter * TICK_MS;
        }
        break;
      case 'sprintReset':
        if (last && last.resetDelayMs !== undefined && last.sprintResetMs === undefined) {
          last.sprintResetMs = e.timeMs - last.timeMs;
          if (last.technique === 'w-tap') this.wTapResets++;
        }
        break;
      case 'tick': {
        this.elapsed = e.timeMs;
        this.trackTap();
        const close = this.config.proximityCounterHit && this.proximity <= this.config.proximityHitRange;
        const scripted = (close || this.config.bot === 'trade') && e.tick - this.lastTrade >= this.hurtWindow;
        if ((this.config.smartBotAi || scripted) && tradeAttack(sim)) {
          this.lastTrade = e.tick;
          this.incoming++;
          if (close) this.spacingHits++;
          if (close) this.recorder.annotate({ spacingHit: true });
          soundEngine.play('hit');
          this.combo = this.sprintChain = 0;
          this.lastFailReason = close ? 'Zu nah · Spacing-Hit' : 'Trade-Gegentreffer';
          this.lastFailClip = this.recorder.captureClip();
        }
        if (this.elapsed >= (this.durationMs ?? Infinity) || this.hits.length >= (this.hitGoal ?? Infinity)) {
          this.done = true;
          this.unsubscribe();
          this.recorder.dispose();
        }
      }
    }
  };

  private trackTap() {
    const forward = this.input.forwardHeld ?? ((this.input.moveForward ?? 0) > 0);
    const back = this.input.backHeld ?? ((this.input.moveForward ?? 0) < 0);
    const blocking = this.sim.player.isBlocking;
    const hit = this.last;
    if (hit && hit.releaseMs === undefined) {
      // The hit is resolved before movement. A simultaneous tap has delay zero.
      const technique = blocking && !this.wasBlocking ? 'block-hit'
        : back && !this.wasBack ? 's-tap'
        : this.wasForward && !forward ? 'w-tap' : undefined;
      if (!hit.technique && technique) {
        hit.technique = technique;
        hit.resetDelayMs = this.elapsed - hit.timeMs;
      }
      if (hit.resetDelayMs !== undefined) {
        const released = hit.technique === 'block-hit' ? !blocking
          : hit.technique === 's-tap' ? !back : forward;
        if (released) hit.releaseMs = this.elapsed - hit.timeMs - hit.resetDelayMs;
      }
    }
    this.wasForward = forward;
    this.wasBack = back;
    this.wasBlocking = blocking;
  }

  get stats() {
    const total = this.hits.length;
    const knockbacks = this.hits.filter(h => h.kb !== 'KEIN KB');
    const sprint = knockbacks.filter(h => h.kb === 'SPRINT-KB').length;
    const focused = this.hits.filter(h => h.sprintResetMs !== undefined
      && (this.config.focus === 'free' || h.technique === this.config.focus)).length;
    const accuracy = 100 * total / Math.max(1, total + this.misses);
    return {
      score: Math.max(0, Math.round((total * 10 + sprint * 20 + focused * 10) * accuracy / 100 - this.incoming * 5)),
      accuracy, sprintPercent: 100 * sprint / Math.max(1, knockbacks.length),
      avgDelayMs: mean(this.hits.map(h => h.resetDelayMs)),
      avgReleaseMs: mean(this.hits.map(h => h.releaseMs)),
      avgDistance: mean(this.hits.map(h => h.distance)),
      critical: this.hits.filter(h => h.critical).length, focused,
    };
  }

  result(startedAt: string): SessionResult {
    const stats = this.stats;
    const hits = this.hits.length;
    return {
      id: 'combat-duel-' + Date.now(), moduleId: 'combat-duel', startedAt,
      endedAt: new Date().toISOString(), durationMs: this.elapsed, score: stats.score,
      metrics: {
        accuracyPercent: stats.accuracy, avgDeltaMs: stats.avgDelayMs, bestStreak: this.bestCombo,
        hits, misses: this.misses, totalAttempts: hits + this.misses,
        custom: {
          mode: 'combat-3d', smartBotAi: this.config.smartBotAi, smartBotSkill: this.config.smartBotSkill ?? 'advanced',
          bot: this.config.bot, focus: this.config.focus, goal: this.config.goal,
          ...this.config.profile, sprintKbPercent: stats.sprintPercent, criticalHits: stats.critical,
          penalties: this.penalties, incoming: this.incoming, bestSprintChain: this.bestChain,
          knockbacks: this.hits.filter(h => h.kb !== 'KEIN KB').length,
          proximityCounterHit: this.config.proximityCounterHit, proximityHitRange: this.config.proximityHitRange,
          spacingHits: this.spacingHits,
          focusedResets: stats.focused,
          ...(stats.avgDelayMs !== null && { avgResetDelayMs: stats.avgDelayMs }),
          ...(stats.avgReleaseMs !== null && { avgReleaseMs: stats.avgReleaseMs }),
          ...(stats.avgDistance !== null && { avgHitDistance: stats.avgDistance }),
          ...(this.config.goal === 'endless' ? { endless: true } : {}),
        },
      },
      events: this.hits.slice(-200).map((hit, i) => ({
        id: 'hit-' + i, timestamp: hit.timeMs, action: 'attack', code: useAppStore.getState().keybinds.attack,
        deltaMs: hit.resetDelayMs ?? 0, outcome: hit.kb === 'SPRINT-KB' ? 'perfect' : 'good',
        meta: { ...hit },
      })),
    };
  }

  dispose() {
    this.unsubscribe();
    this.recorder.dispose();
  }
}
