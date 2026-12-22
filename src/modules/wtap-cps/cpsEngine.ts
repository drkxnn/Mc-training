import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager, isRestartInput } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import type {
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
} from '../../core/types';
import { useWtapCpsConfigStore } from './configStore';
import type {
  CpsClickSample,
  WtapCpsConfig,
  WtapCpsPhase,
  WtapCpsSessionMode,
  WtapCpsSnapshot,
  WtapCpsSummary,
} from './types';

const MODULE_ID: ModuleId = 'wtap-cps';
const TICK_MS = 20;
const ARENA_WIDTH = 560;
const ARENA_HEIGHT = 240;
const TARGET_RADIUS = 30;
const MAX_STORED_EVENTS = 450;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function computeStdDev(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return round1(Math.sqrt(variance));
}

function computeStabilityPercent(intervals: readonly number[]): number {
  if (intervals.length < 2) return 100;
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  if (mean <= 0) return 0;
  const stdDev = computeStdDev(intervals) ?? 0;
  const cv = stdDev / mean;
  return round1(clamp((1 - cv) * 100, 0, 100));
}

export type WtapCpsListener = (snapshot: WtapCpsSnapshot) => void;

export class WtapCpsEngine {
  private listeners = new Set<WtapCpsListener>();
  private unsubInput: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;
  private tickTimer: number | null = null;

  // Bound DOM element for CPS cursor tracking (pure TS listener, not in React)
  private targetEl: HTMLElement | null = null;

  private phase: WtapCpsPhase = 'idle';
  private activeConfig: WtapCpsConfig = { ...playlistConfig('wtap-cps', useWtapCpsConfigStore.getState().config) };

  private startedAtIso = '';
  private runStartedAtPerf = 0;
  private lastDurationMs = 0;

  // CPS Stability state
  private clickSamples: CpsClickSample[] = [];
  private peakCps = 0;
  private targetX = ARENA_WIDTH / 2;
  private targetY = ARENA_HEIGHT / 2;
  private targetVx = 145;
  private targetVy = 95;
  private lastFramePerf = 0;
  private anchorX: number | null = null;
  private anchorY: number | null = null;
  private cursorX: number | null = null;
  private cursorY: number | null = null;
  private pointerInsideTargetEl = false;

  private rawEvents: TimingEvent[] = [];
  private summary: WtapCpsSummary | null = null;
  private attached = false;

  public constructor() {
    this.activeConfig = { ...playlistConfig('wtap-cps', useWtapCpsConfigStore.getState().config) };
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    inputManager.start();
    this.unsubInput = inputManager.subscribe(this.handleInput);
    this.unsubConfig = useWtapCpsConfigStore.subscribe((state) => {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.activeConfig = { ...playlistConfig('wtap-cps', state.config) };
        this.notify();
      }
    });
  }

  public bindTargetElement(el: HTMLElement | null): void {
    if (this.targetEl === el) return;
    if (this.targetEl) {
      this.targetEl.removeEventListener('mousemove', this.handleTargetMouseMove);
      this.targetEl.removeEventListener('mouseenter', this.handleTargetMouseEnter);
      this.targetEl.removeEventListener('mouseleave', this.handleTargetMouseLeave);
    }
    this.targetEl = el;
    if (this.targetEl) {
      this.targetEl.addEventListener('mousemove', this.handleTargetMouseMove);
      this.targetEl.addEventListener('mouseenter', this.handleTargetMouseEnter);
      this.targetEl.addEventListener('mouseleave', this.handleTargetMouseLeave);
    }
  }

  public subscribe(listener: WtapCpsListener): () => void {
    this.attach();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.clearTickTimer();
    this.bindTargetElement(null);
    if (this.phase === 'running' || this.phase === 'ready') {
      inputManager.setTrainingActive(false);
    }
    this.unsubInput?.();
    this.unsubInput = null;
    this.unsubConfig?.();
    this.unsubConfig = null;
    this.attached = false;
    this.listeners.clear();
  }

  public getSnapshot(): WtapCpsSnapshot {
    const cfg =
      this.phase === 'idle' ? playlistConfig('wtap-cps', useWtapCpsConfigStore.getState().config) : this.activeConfig;
    const now = performance.now();

    const cpsEndless = cfg.cpsDurationSec === 0;
    const cpsDurationMs = cpsEndless ? 0 : cfg.cpsDurationSec * 1000;
    const cpsElapsedMs =
      this.phase === 'running' && cfg.activeTab === 'cps-stability'
        ? cpsEndless
          ? Math.max(0, Math.round(now - this.runStartedAtPerf))
          : clamp(Math.round(now - this.runStartedAtPerf), 0, cpsDurationMs)
        : this.phase === 'finished' && cfg.activeTab === 'cps-stability'
          ? this.lastDurationMs || cpsDurationMs
          : 0;
    const cpsRemainingMs = cpsEndless ? 0 : Math.max(0, cpsDurationMs - cpsElapsedMs);

    const currentCps = this.computeSlidingCps(now);
    const avgCps =
      cpsElapsedMs > 150 ? round1((this.clickSamples.length / cpsElapsedMs) * 1000) : 0;
    const intervals = this.clickSamples
      .map((s) => s.intervalMs)
      .filter((v): v is number => v !== null);
    const liveStabilityPercent = computeStabilityPercent(intervals);

    const drifts = this.clickSamples.map((s) => s.driftPx);
    const liveAvgDriftPx =
      drifts.length > 0 ? round1(drifts.reduce((a, b) => a + b, 0) / drifts.length) : 0;
    const liveMaxDriftPx = drifts.length > 0 ? round1(Math.max(...drifts)) : 0;

    const insideCount = this.clickSamples.filter((s) => s.insideTarget).length;
    const liveTargetHitPercent =
      cfg.cpsMovingTarget && this.clickSamples.length > 0
        ? round1((insideCount / this.clickSamples.length) * 100)
        : null;

    return {
      phase: this.phase,
      activeTab: cfg.activeTab,
      cpsDurationMs,
      cpsElapsedMs,
      cpsRemainingMs,
      cpsEndless,
      cpsMovingTarget: cfg.cpsMovingTarget,
      cpsButton: cfg.cpsButton,
      totalClicks: this.clickSamples.length,
      currentCps,
      avgCps,
      peakCps: this.peakCps,
      liveStabilityPercent,
      liveAvgDriftPx,
      liveMaxDriftPx,
      liveTargetHitPercent,
      arenaWidth: ARENA_WIDTH,
      arenaHeight: ARENA_HEIGHT,
      targetX: round1(this.targetX),
      targetY: round1(this.targetY),
      targetRadius: TARGET_RADIUS,
      anchorX: this.anchorX === null ? null : round1(this.anchorX),
      anchorY: this.anchorY === null ? null : round1(this.anchorY),
      cursorX: this.cursorX === null ? null : round1(this.cursorX),
      cursorY: this.cursorY === null ? null : round1(this.cursorY),
      recentClicks: this.clickSamples.slice(-40),
      summary: this.summary,
    };
  }

  public prepareCpsTest(): void {
    this.attach();
    this.clearTickTimer();
    this.activeConfig = { ...playlistConfig('wtap-cps', useWtapCpsConfigStore.getState().config), activeTab: 'cps-stability' };
    this.resetInternalState();
    this.phase = 'ready';
    this.targetX = ARENA_WIDTH / 2;
    this.targetY = ARENA_HEIGHT / 2;
    void soundEngine.unlock();
    inputManager.setTrainingActive(true);
    this.notify();
  }

  public finishEarly(): void {
    if (this.phase === 'running') {
      this.finishCpsRun(true);
    } else if (this.phase === 'ready') {
      this.finishCpsRun(true);
    }
  }

  public cancel(): void {
    if (this.phase === 'idle') return;
    this.clearTickTimer();
    inputManager.setTrainingActive(false);
    this.phase = 'idle';
    this.notify();
  }

  public returnToSetup(): void {
    this.cancel();
  }

  private resetInternalState(): void {
    this.clickSamples = [];
    this.rawEvents = [];
    this.summary = null;
    this.peakCps = 0;
    this.anchorX = null;
    this.anchorY = null;
    this.targetX = ARENA_WIDTH / 2;
    this.targetY = ARENA_HEIGHT / 2;
    this.targetVx = 145;
    this.targetVy = 95;
  }

  private handleTargetMouseEnter = (): void => {
    this.pointerInsideTargetEl = true;
  };

  private handleTargetMouseLeave = (): void => {
    this.pointerInsideTargetEl = false;
  };

  private handleTargetMouseMove = (e: MouseEvent): void => {
    if (!this.targetEl) return;
    this.pointerInsideTargetEl = true;
    const rect = this.targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.cursorX = clamp(((e.clientX - rect.left) / rect.width) * ARENA_WIDTH, 0, ARENA_WIDTH);
    this.cursorY = clamp(((e.clientY - rect.top) / rect.height) * ARENA_HEIGHT, 0, ARENA_HEIGHT);
  };

  private handleInput = (event: NormalizedInputEvent): void => {
    if (isRestartInput(event) && this.phase !== 'idle') return this.prepareCpsTest();
    if (event.repeat) return;

    if (event.kind === 'down' && event.code === 'Escape') {
      if (this.phase === 'ready' || this.phase === 'running') {
        this.finishEarly();
      }
      return;
    }

    if (event.kind === 'down' && event.code === 'Space') {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.prepareCpsTest();
      }
      return;
    }

    // CPS Stability mode
    if (this.phase === 'ready' || this.phase === 'running') {
      this.handleCpsInput(event);
    }
  };

  private handleCpsInput(event: NormalizedInputEvent): void {
    if (event.kind !== 'down' || event.action !== this.activeConfig.cpsButton) {
      return;
    }
    if (!this.pointerInsideTargetEl) {
      return;
    }

    const now = event.timestamp;
    const x = this.cursorX ?? ARENA_WIDTH / 2;
    const y = this.cursorY ?? ARENA_HEIGHT / 2;

    if (this.phase === 'ready') {
      this.phase = 'running';
      this.startedAtIso = new Date().toISOString();
      this.runStartedAtPerf = now;
      this.lastFramePerf = now;
      this.anchorX = x;
      this.anchorY = y;
      soundEngine.play('start');
      this.tickTimer = window.setInterval(this.handleCpsTick, TICK_MS);
    }

    const prevClick =
      this.clickSamples.length > 0 ? this.clickSamples[this.clickSamples.length - 1] : null;
    const intervalMs = prevClick ? round1(now - prevClick.timestampPerf) : null;

    const refX = this.activeConfig.cpsMovingTarget ? this.targetX : (this.anchorX ?? x);
    const refY = this.activeConfig.cpsMovingTarget ? this.targetY : (this.anchorY ?? y);
    const dx = x - refX;
    const dy = y - refY;
    const driftPx = round1(Math.hypot(dx, dy));
    const insideTarget = driftPx <= TARGET_RADIUS;

    const sample: CpsClickSample = {
      index: this.clickSamples.length + 1,
      timestampPerf: now,
      elapsedMs: Math.round(now - this.runStartedAtPerf),
      intervalMs,
      x: round1(x),
      y: round1(y),
      driftPx,
      insideTarget,
    };

    this.clickSamples.push(sample);

    const curCps = this.computeSlidingCps(now);
    if (curCps > this.peakCps) {
      this.peakCps = curCps;
    }

    this.rawEvents.push({
      id: `cps-${this.rawEvents.length + 1}`,
      timestamp: now,
      deltaMs: intervalMs ?? 0,
      action: this.activeConfig.cpsButton,
      code: event.code,
      outcome: insideTarget || !this.activeConfig.cpsMovingTarget ? 'good' : 'miss',
      meta: {
        driftPx,
        insideTarget,
      },
    });

    this.notify();
  }

  private handleCpsTick = (): void => {
    if (this.phase !== 'running' || this.activeConfig.activeTab !== 'cps-stability') return;
    const now = performance.now();
    if (currentStep('wtap-cps')) {
      const hits = this.activeConfig.cpsMovingTarget ? this.clickSamples.filter(c => c.insideTarget).length : this.clickSamples.length;
      if (reachedGoal(now - this.runStartedAtPerf, hits)) return this.finishCpsRun();
    }
    const dtSec = Math.min(0.1, Math.max(0, (now - this.lastFramePerf) / 1000));
    this.lastFramePerf = now;

    if (this.activeConfig.cpsMovingTarget) {
      this.targetX += this.targetVx * dtSec;
      this.targetY += this.targetVy * dtSec;

      if (this.targetX <= TARGET_RADIUS + 8) {
        this.targetX = TARGET_RADIUS + 8;
        this.targetVx = Math.abs(this.targetVx);
      } else if (this.targetX >= ARENA_WIDTH - TARGET_RADIUS - 8) {
        this.targetX = ARENA_WIDTH - TARGET_RADIUS - 8;
        this.targetVx = -Math.abs(this.targetVx);
      }

      if (this.targetY <= TARGET_RADIUS + 8) {
        this.targetY = TARGET_RADIUS + 8;
        this.targetVy = Math.abs(this.targetVy);
      } else if (this.targetY >= ARENA_HEIGHT - TARGET_RADIUS - 8) {
        this.targetY = ARENA_HEIGHT - TARGET_RADIUS - 8;
        this.targetVy = -Math.abs(this.targetVy);
      }
    }

    if (this.activeConfig.cpsDurationSec > 0) {
      const durationMs = this.activeConfig.cpsDurationSec * 1000;
      if (now - this.runStartedAtPerf >= durationMs) {
        this.finishCpsRun(false);
        return;
      }
    }

    this.notify();
  };

  private computeSlidingCps(nowPerf: number): number {
    const cutoff = nowPerf - 1000;
    let count = 0;
    for (let i = this.clickSamples.length - 1; i >= 0; i -= 1) {
      if (this.clickSamples[i].timestampPerf >= cutoff) {
        count += 1;
      } else {
        break;
      }
    }
    return count;
  }

  private finishCpsRun(manual = false): void {
    const wasRunning = this.phase === 'running';
    this.clearTickTimer();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';

    const isEndless = this.activeConfig.cpsDurationSec === 0;
    const durationMs = !wasRunning
      ? 0
      : isEndless || manual
        ? Math.max(1, Math.round(performance.now() - this.runStartedAtPerf))
        : this.activeConfig.cpsDurationSec * 1000;
    this.lastDurationMs = durationMs;
    const totalClicks = this.clickSamples.length;
    const avgCps = durationMs > 0 && totalClicks > 0 ? round1((totalClicks / durationMs) * 1000) : 0;
    const intervals = this.clickSamples
      .map((s) => s.intervalMs)
      .filter((v): v is number => v !== null);
    const intervalStdDevMs = computeStdDev(intervals);
    const stabilityScorePercent = computeStabilityPercent(intervals);

    const drifts = this.clickSamples.map((s) => s.driftPx);
    const avgDriftPx =
      drifts.length > 0 ? round1(drifts.reduce((a, b) => a + b, 0) / drifts.length) : 0;
    const maxDriftPx = drifts.length > 0 ? round1(Math.max(...drifts)) : 0;

    const hitsInside = this.clickSamples.filter((s) => s.insideTarget).length;
    const targetHitPercent =
      this.activeConfig.cpsMovingTarget && totalClicks > 0
        ? round1((hitsInside / totalClicks) * 100)
        : null;

    const accuracyPercent = targetHitPercent ?? stabilityScorePercent;
    const score = Math.max(
      0,
      Math.round(avgCps * 120 * (accuracyPercent / 100) + stabilityScorePercent * 4),
    );
    const sessionMode: WtapCpsSessionMode = this.activeConfig.cpsMovingTarget
      ? 'cps-tracking'
      : 'cps-static';

    let savedSession: SessionResult | null = null;
    if (totalClicks > 0 || currentStep('wtap-cps')) {
      const session: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso,
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: intervalStdDevMs,
          bestStreak: totalClicks,
          totalAttempts: totalClicks,
          hits: this.activeConfig.cpsMovingTarget ? hitsInside : totalClicks,
          misses: this.activeConfig.cpsMovingTarget ? totalClicks - hitsInside : 0,
          custom: {
            mode: sessionMode,
            avgCps,
            peakCps: this.peakCps,
            stabilityScorePercent,
            avgDriftPx,
            maxDriftPx,
            ...(targetHitPercent !== null ? { targetHitPercent } : {}),
            ...(isEndless ? { endless: true } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${sessionMode} · ${avgCps.toFixed(1)} CPS · Drift ${avgDriftPx.toFixed(1)}px`,
      };
      useAppStore.getState().addSession(session);
      savedSession = session;
    }

    this.summary = {
      sessionMode,
      score,
      durationMs,
      accuracyPercent,
      bestStreak: totalClicks,
      totalClicks,
      avgCps,
      peakCps: this.peakCps,
      intervalStdDevMs,
      stabilityScorePercent,
      avgDriftPx,
      maxDriftPx,
      targetHitPercent,
      clickSamples: [...this.clickSamples],
      savedSession,
    };

    soundEngine.play('end');
    this.notify();
  }

  private clearTickTimer(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
