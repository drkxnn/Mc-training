import { inputManager } from '../../core/input/inputManager';
import { soundEngine } from '../../core/audio/soundEngine';
import type {
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
} from '../../core/types';

export interface TemplateEngineSnapshot {
  running: boolean;
  elapsedMs: number;
  hits: number;
  misses: number;
  streak: number;
  bestStreak: number;
  lastInputLabel: string | null;
  lastResult: SessionResult | null;
}

export type TemplateEngineListener = (snapshot: TemplateEngineSnapshot) => void;

/**
 * Pure TypeScript template engine demonstrating the strict separation
 * between training logic (input, audio, timing, scoring) and React views.
 */
export class TemplateEngine {
  private readonly moduleId: ModuleId;
  private running = false;
  private startedAtPerf = 0;
  private startedAtIso = '';
  private hits = 0;
  private misses = 0;
  private streak = 0;
  private bestStreak = 0;
  private lastInputLabel: string | null = null;
  private lastResult: SessionResult | null = null;
  private events: TimingEvent[] = [];

  private unsubscribeInput: (() => void) | null = null;
  private listeners = new Set<TemplateEngineListener>();

  public constructor(moduleId: ModuleId = 'template') {
    this.moduleId = moduleId;
  }

  public subscribe(listener: TemplateEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): TemplateEngineSnapshot {
    return {
      running: this.running,
      elapsedMs: this.running ? Math.round(performance.now() - this.startedAtPerf) : 0,
      hits: this.hits,
      misses: this.misses,
      streak: this.streak,
      bestStreak: this.bestStreak,
      lastInputLabel: this.lastInputLabel,
      lastResult: this.lastResult,
    };
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAtPerf = performance.now();
    this.startedAtIso = new Date().toISOString();
    this.hits = 0;
    this.misses = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.lastInputLabel = null;
    this.events = [];

    inputManager.start();
    inputManager.setTrainingActive(true);
    this.unsubscribeInput = inputManager.subscribe(this.handleInput);
    void soundEngine.unlock();
    soundEngine.play('start');
    this.notify();
  }

  public stop(): SessionResult | null {
    if (!this.running) return null;
    this.running = false;
    inputManager.setTrainingActive(false);
    this.unsubscribeInput?.();
    this.unsubscribeInput = null;

    const durationMs = Math.max(1, Math.round(performance.now() - this.startedAtPerf));
    const totalAttempts = this.hits + this.misses;
    const accuracyPercent =
      totalAttempts > 0 ? Math.round((this.hits / totalAttempts) * 1000) / 10 : 0;

    const deltas = this.events.map((e) => Math.abs(e.deltaMs));
    const avgDeltaMs =
      deltas.length > 0
        ? Math.round((deltas.reduce((sum, v) => sum + v, 0) / deltas.length) * 10) / 10
        : null;

    const result: SessionResult = {
      id: `${this.moduleId}-${Date.now()}`,
      moduleId: this.moduleId,
      startedAt: this.startedAtIso,
      endedAt: new Date().toISOString(),
      durationMs,
      score: this.hits * 100,
      metrics: {
        accuracyPercent,
        avgDeltaMs,
        bestStreak: this.bestStreak,
        totalAttempts,
        hits: this.hits,
        misses: this.misses,
      },
      events: this.events.slice(-100),
    };

    this.lastResult = result;
    soundEngine.play('end');
    this.notify();
    return result;
  }

  public dispose(): void {
    if (this.running) {
      this.running = false;
      inputManager.setTrainingActive(false);
    }
    this.unsubscribeInput?.();
    this.unsubscribeInput = null;
    this.listeners.clear();
  }

  private handleInput = (event: NormalizedInputEvent): void => {
    if (!this.running || event.kind !== 'down') {
      return;
    }

    this.lastInputLabel = event.action ? `${event.code} (${event.action})` : event.code;

    const isHit = event.action !== null;
    if (isHit) {
      this.hits += 1;
      this.streak += 1;
      if (this.streak > this.bestStreak) {
        this.bestStreak = this.streak;
      }
      soundEngine.play('hit');
    } else {
      this.misses += 1;
      this.streak = 0;
      soundEngine.play('miss');
    }

    this.events.push({
      id: `evt-${this.events.length + 1}`,
      timestamp: event.timestamp,
      deltaMs: event.deltaMs ?? 0,
      action: event.action,
      code: event.code,
      outcome: isHit ? 'good' : 'miss',
    });

    this.notify();
  };

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
