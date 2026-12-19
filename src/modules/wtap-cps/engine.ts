import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import type {
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
  TimingOutcome,
} from '../../core/types';
import { useWtapCpsConfigStore } from './configStore';
import type {
  CpsClickSample,
  ResetCycleOutcome,
  ResetCycleRecord,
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
  private unsubPressed: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;
  private tickTimer: number | null = null;

  // Bound DOM element for CPS cursor tracking (pure TS listener, not in React)
  private targetEl: HTMLElement | null = null;

  private phase: WtapCpsPhase = 'idle';
  private activeConfig: WtapCpsConfig = { ...useWtapCpsConfigStore.getState().config };

  private startedAtIso = '';
  private runStartedAtPerf = 0;

  // Sprint-Reset state
  private forwardHeld = false;
  private backHeld = false;
  private nextSignalAtPerf = 0;
  private lastSignalAtPerf = 0;
  private currentIntervalMs = 500;
  private hitSignalReady = false;
  private pendingHitAtPerf: number | null = null;
  private resetStartPerf: number | null = null;
  private resetCycles: ResetCycleRecord[] = [];
  private streak = 0;
  private bestStreak = 0;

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
    this.activeConfig = { ...useWtapCpsConfigStore.getState().config };
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    inputManager.start();
    this.readHoldFlags();
    this.unsubInput = inputManager.subscribe(this.handleInput);
    this.unsubPressed = inputManager.subscribePressedChange(this.handlePressedChange);
    this.unsubConfig = useWtapCpsConfigStore.subscribe((state) => {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.activeConfig = { ...state.config };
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
    this.unsubPressed?.();
    this.unsubPressed = null;
    this.unsubConfig?.();
    this.unsubConfig = null;
    this.attached = false;
    this.listeners.clear();
  }

  public getSnapshot(): WtapCpsSnapshot {
    const cfg =
      this.phase === 'idle' ? useWtapCpsConfigStore.getState().config : this.activeConfig;
    const now = performance.now();

    const cleanCycles = this.resetCycles.filter((c) => c.outcome === 'clean').length;
    const liveResetAccuracyPercent =
      this.resetCycles.length > 0 ? round1((cleanCycles / this.resetCycles.length) * 100) : 100;

    let hitCooldownProgress = 0;
    if (this.phase === 'running' && cfg.activeTab === 'sprint-reset') {
      const span = Math.max(1, this.currentIntervalMs);
      hitCooldownProgress = clamp((now - this.lastSignalAtPerf) / span, 0, 1);
    }

    const cpsDurationMs = cfg.cpsDurationSec * 1000;
    const cpsElapsedMs =
      this.phase === 'running' && cfg.activeTab === 'cps-stability'
        ? clamp(Math.round(now - this.runStartedAtPerf), 0, cpsDurationMs)
        : this.phase === 'finished' && cfg.activeTab === 'cps-stability'
          ? cpsDurationMs
          : 0;
    const cpsRemainingMs = Math.max(0, cpsDurationMs - cpsElapsedMs);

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
      technique: cfg.technique,
      hitTriggerMode: cfg.hitTriggerMode,
      forwardHeld: this.forwardHeld,
      backHeld: this.backHeld,
      cyclesCompleted: this.resetCycles.length,
      targetCycles: cfg.targetCycles,
      hitActive: this.hitSignalReady,
      awaitingReset: this.pendingHitAtPerf !== null,
      resetInProgress: this.resetStartPerf !== null,
      hitCooldownProgress,
      streak: this.streak,
      bestStreak: this.bestStreak,
      liveResetAccuracyPercent,
      lastCycle:
        this.resetCycles.length > 0 ? this.resetCycles[this.resetCycles.length - 1] : null,
      recentCycles: this.resetCycles.slice(-15),
      resetDelayMinMs: cfg.resetDelayMinMs,
      resetDelayMaxMs: cfg.resetDelayMaxMs,
      resetHoldMinMs: cfg.resetHoldMinMs,
      resetHoldMaxMs: cfg.resetHoldMaxMs,
      cpsDurationMs,
      cpsElapsedMs,
      cpsRemainingMs,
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

  public startSprintReset(): void {
    this.attach();
    this.clearTickTimer();
    this.activeConfig = { ...useWtapCpsConfigStore.getState().config, activeTab: 'sprint-reset' };
    this.resetInternalState();

    this.phase = 'running';
    this.startedAtIso = new Date().toISOString();
    this.runStartedAtPerf = performance.now();
    this.lastSignalAtPerf = this.runStartedAtPerf;
    this.currentIntervalMs = this.rollHitInterval();
    this.nextSignalAtPerf = this.runStartedAtPerf + 700;
    this.readHoldFlags();

    void soundEngine.unlock();
    inputManager.setTrainingActive(true);
    soundEngine.play('start');

    this.tickTimer = window.setInterval(this.handleSprintResetTick, TICK_MS);
    this.notify();
  }

  public prepareCpsTest(): void {
    this.attach();
    this.clearTickTimer();
    this.activeConfig = { ...useWtapCpsConfigStore.getState().config, activeTab: 'cps-stability' };
    this.resetInternalState();
    this.phase = 'ready';
    this.targetX = ARENA_WIDTH / 2;
    this.targetY = ARENA_HEIGHT / 2;
    void soundEngine.unlock();
    inputManager.setTrainingActive(true);
    this.notify();
  }

  public cancel(): void {
    if (this.phase === 'idle') return;
    this.clearTickTimer();
    inputManager.setTrainingActive(false);
    this.phase = 'idle';
    this.pendingHitAtPerf = null;
    this.resetStartPerf = null;
    this.hitSignalReady = false;
    this.notify();
  }

  public returnToSetup(): void {
    this.cancel();
  }

  private resetInternalState(): void {
    this.resetCycles = [];
    this.clickSamples = [];
    this.rawEvents = [];
    this.summary = null;
    this.streak = 0;
    this.bestStreak = 0;
    this.hitSignalReady = false;
    this.pendingHitAtPerf = null;
    this.resetStartPerf = null;
    this.peakCps = 0;
    this.anchorX = null;
    this.anchorY = null;
    this.targetX = ARENA_WIDTH / 2;
    this.targetY = ARENA_HEIGHT / 2;
    this.targetVx = 145;
    this.targetVy = 95;
  }

  private rollHitInterval(): number {
    const base = this.activeConfig.hitIntervalMs;
    if (!this.activeConfig.jitterEnabled) return base;
    const jitter = Math.round((Math.random() * 2 - 1) * 65);
    return clamp(base + jitter, 380, 640);
  }

  private readHoldFlags(): void {
    this.forwardHeld = inputManager.isActionPressed('moveForward');
    this.backHeld = inputManager.isActionPressed('moveBack');
  }

  private handlePressedChange = (): void => {
    const prevF = this.forwardHeld;
    const prevB = this.backHeld;
    this.readHoldFlags();
    if (prevF !== this.forwardHeld || prevB !== this.backHeld) {
      this.notify();
    }
  };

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
    if (event.repeat) return;

    if (event.kind === 'down' && event.code === 'Escape') {
      if (this.phase === 'ready' || this.phase === 'running') {
        this.cancel();
      }
      return;
    }

    if (event.kind === 'down' && event.code === 'Space') {
      if (this.phase === 'idle' || this.phase === 'finished') {
        const cfg = useWtapCpsConfigStore.getState().config;
        if (cfg.activeTab === 'sprint-reset') {
          this.startSprintReset();
        } else {
          this.prepareCpsTest();
        }
      }
      return;
    }

    if (this.activeConfig.activeTab === 'sprint-reset') {
      if (this.phase === 'running') {
        this.handleSprintResetInput(event);
      }
      return;
    }

    // CPS Stability mode
    if (this.phase === 'ready' || this.phase === 'running') {
      this.handleCpsInput(event);
    }
  };

  private handleSprintResetTick = (): void => {
    if (this.phase !== 'running' || this.activeConfig.activeTab !== 'sprint-reset') return;
    const now = performance.now();

    // Check timeout on an open hit waiting for reset
    if (this.pendingHitAtPerf !== null) {
      const timeoutMs = this.activeConfig.resetDelayMaxMs + this.activeConfig.resetHoldMaxMs + 140;
      if (now - this.pendingHitAtPerf > timeoutMs) {
        this.commitResetCycle(this.pendingHitAtPerf, null, null, 'missed', 'RESET FEHLT');
        this.pendingHitAtPerf = null;
        this.resetStartPerf = null;
        if (this.phase !== 'running') return;
      }
    }

    // Trigger next hit signal on the 1.8.9 invulnerability rhythm
    if (now >= this.nextSignalAtPerf) {
      if (this.pendingHitAtPerf !== null) {
        this.commitResetCycle(this.pendingHitAtPerf, null, null, 'missed', 'RESET FEHLT');
        this.pendingHitAtPerf = null;
        this.resetStartPerf = null;
        if (this.phase !== 'running') return;
      } else if (this.hitSignalReady && this.activeConfig.hitTriggerMode === 'click-hit') {
        // User never clicked the previous hit signal before next beat
        this.commitResetCycle(this.lastSignalAtPerf, null, null, 'missed', 'HIT VERPASST');
        if (this.phase !== 'running') return;
      }

      this.lastSignalAtPerf = now;
      this.currentIntervalMs = this.rollHitInterval();
      this.nextSignalAtPerf = now + this.currentIntervalMs;

      if (this.activeConfig.hitTriggerMode === 'auto-hit') {
        this.hitSignalReady = false;
        this.pendingHitAtPerf = now;
        this.resetStartPerf = null;
        soundEngine.play('tick');
      } else {
        this.hitSignalReady = true;
        soundEngine.play('tick');
      }
    }

    this.notify();
  };

  private handleSprintResetInput(event: NormalizedInputEvent): void {
    this.readHoldFlags();

    // 1. Click-Hit trigger (LMB) when hit signal is active
    if (
      this.activeConfig.hitTriggerMode === 'click-hit' &&
      event.kind === 'down' &&
      event.action === 'attack'
    ) {
      if (this.hitSignalReady && this.pendingHitAtPerf === null) {
        this.hitSignalReady = false;
        this.pendingHitAtPerf = event.timestamp;
        this.resetStartPerf = null;
        soundEngine.play('accent', { volumeScale: 0.7 });
        this.notify();
      }
      return;
    }

    // 2. W-Tap sequence: Release moveForward -> Press moveForward
    if (this.activeConfig.technique === 'wtap' && event.action === 'moveForward') {
      if (event.kind === 'up' && this.pendingHitAtPerf !== null && this.resetStartPerf === null) {
        this.resetStartPerf = event.timestamp;
        this.notify();
      } else if (
        event.kind === 'down' &&
        this.pendingHitAtPerf !== null &&
        this.resetStartPerf !== null
      ) {
        const delayMs = round1(this.resetStartPerf - this.pendingHitAtPerf);
        const holdMs = round1(event.timestamp - this.resetStartPerf);
        const hitAt = this.pendingHitAtPerf;
        this.pendingHitAtPerf = null;
        this.resetStartPerf = null;
        this.evaluateAndCommitReset(hitAt, delayMs, holdMs, event.code);
      }
      return;
    }

    // 3. S-Tap sequence: Press moveBack -> Release moveBack
    if (this.activeConfig.technique === 'stap' && event.action === 'moveBack') {
      if (event.kind === 'down' && this.pendingHitAtPerf !== null && this.resetStartPerf === null) {
        this.resetStartPerf = event.timestamp;
        this.notify();
      } else if (
        event.kind === 'up' &&
        this.pendingHitAtPerf !== null &&
        this.resetStartPerf !== null
      ) {
        const delayMs = round1(this.resetStartPerf - this.pendingHitAtPerf);
        const holdMs = round1(event.timestamp - this.resetStartPerf);
        const hitAt = this.pendingHitAtPerf;
        this.pendingHitAtPerf = null;
        this.resetStartPerf = null;
        this.evaluateAndCommitReset(hitAt, delayMs, holdMs, event.code);
      }
    }
  }

  private evaluateAndCommitReset(
    hitAtPerf: number,
    delayMs: number,
    holdDurationMs: number,
    code: string,
  ): void {
    const cfg = this.activeConfig;
    let outcome: ResetCycleOutcome = 'clean';
    let label = `OK (${Math.round(delayMs)}ms / ${Math.round(holdDurationMs)}ms)`;

    if (delayMs < cfg.resetDelayMinMs) {
      outcome = 'delay-early';
      label = `Zu früh (${Math.round(delayMs)}ms)`;
    } else if (delayMs > cfg.resetDelayMaxMs) {
      outcome = 'delay-late';
      label = `Zu spät (${Math.round(delayMs)}ms)`;
    } else if (holdDurationMs < cfg.resetHoldMinMs) {
      outcome = 'hold-short';
      label = `Zu kurz (${Math.round(holdDurationMs)}ms)`;
    } else if (holdDurationMs > cfg.resetHoldMaxMs) {
      outcome = 'hold-long';
      label = `Zu lang (${Math.round(holdDurationMs)}ms)`;
    }

    this.commitResetCycle(hitAtPerf, delayMs, holdDurationMs, outcome, label, code);
  }

  private commitResetCycle(
    hitAtPerf: number,
    delayMs: number | null,
    holdDurationMs: number | null,
    outcome: ResetCycleOutcome,
    label: string,
    code = '',
  ): void {
    const record: ResetCycleRecord = {
      index: this.resetCycles.length + 1,
      hitAtPerf,
      delayMs,
      holdDurationMs,
      outcome,
      label,
    };
    this.resetCycles.push(record);

    const isClean = outcome === 'clean';
    if (isClean) {
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      soundEngine.play('hit');
    } else {
      this.streak = 0;
      soundEngine.play('miss');
    }

    const timingOutcome: TimingOutcome =
      outcome === 'clean'
        ? 'perfect'
        : outcome === 'delay-early'
          ? 'early'
          : outcome === 'delay-late'
            ? 'late'
            : 'miss';

    this.rawEvents.push({
      id: `wt-${this.rawEvents.length + 1}`,
      timestamp: hitAtPerf,
      deltaMs: delayMs ?? 0,
      action: this.activeConfig.technique === 'wtap' ? 'moveForward' : 'moveBack',
      code,
      outcome: timingOutcome,
      meta: {
        technique: this.activeConfig.technique,
        cycleOutcome: outcome,
        ...(holdDurationMs !== null ? { holdDurationMs } : {}),
      },
    });

    if (this.resetCycles.length >= this.activeConfig.targetCycles) {
      this.finishSprintReset();
      return;
    }

    this.notify();
  }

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

    const durationMs = this.activeConfig.cpsDurationSec * 1000;
    if (now - this.runStartedAtPerf >= durationMs) {
      this.finishCpsRun();
      return;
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

  private finishSprintReset(): void {
    this.clearTickTimer();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';
    this.hitSignalReady = false;
    this.pendingHitAtPerf = null;
    this.resetStartPerf = null;

    const durationMs = Math.max(1, Math.round(performance.now() - this.runStartedAtPerf));
    const total = this.resetCycles.length;
    const cleanCycles = this.resetCycles.filter((c) => c.outcome === 'clean').length;
    const accuracyPercent = total > 0 ? round1((cleanCycles / total) * 100) : 0;

    const delays = this.resetCycles
      .map((c) => c.delayMs)
      .filter((v): v is number => v !== null);
    const holds = this.resetCycles
      .map((c) => c.holdDurationMs)
      .filter((v): v is number => v !== null);

    const avgDelayMs =
      delays.length > 0 ? round1(delays.reduce((a, b) => a + b, 0) / delays.length) : null;
    const avgHoldDurationMs =
      holds.length > 0 ? round1(holds.reduce((a, b) => a + b, 0) / holds.length) : null;

    const score = Math.max(
      0,
      Math.round(cleanCycles * 120 + this.bestStreak * 20 - (total - cleanCycles) * 30),
    );
    const sessionMode: WtapCpsSessionMode = this.activeConfig.technique;

    let savedSession: SessionResult | null = null;
    if (total > 0) {
      const session: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso,
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: avgDelayMs,
          bestStreak: this.bestStreak,
          totalAttempts: total,
          hits: cleanCycles,
          misses: total - cleanCycles,
          custom: {
            mode: sessionMode,
            hitIntervalMs: this.activeConfig.hitIntervalMs,
            jitterEnabled: this.activeConfig.jitterEnabled ? 'ja' : 'nein',
            ...(avgHoldDurationMs !== null ? { avgHoldDurationMs } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${sessionMode.toUpperCase()} · ${this.activeConfig.hitIntervalMs} ms`,
      };
      useAppStore.getState().recordSession(session);
      savedSession = session;
    }

    this.summary = {
      sessionMode,
      score,
      durationMs,
      cyclesCompleted: total,
      cleanCycles,
      accuracyPercent,
      avgDelayMs,
      avgHoldDurationMs,
      bestStreak: this.bestStreak,
      resetCycles: [...this.resetCycles],
      totalClicks: 0,
      avgCps: 0,
      peakCps: 0,
      intervalStdDevMs: null,
      stabilityScorePercent: 0,
      avgDriftPx: 0,
      maxDriftPx: 0,
      targetHitPercent: null,
      clickSamples: [],
      savedSession,
    };

    soundEngine.play('end');
    this.notify();
  }

  private finishCpsRun(): void {
    this.clearTickTimer();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';

    const durationMs = this.activeConfig.cpsDurationSec * 1000;
    const totalClicks = this.clickSamples.length;
    const avgCps = round1(totalClicks / this.activeConfig.cpsDurationSec);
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
    if (totalClicks > 0) {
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
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${sessionMode} · ${avgCps.toFixed(1)} CPS · Drift ${avgDriftPx.toFixed(1)}px`,
      };
      useAppStore.getState().recordSession(session);
      savedSession = session;
    }

    this.summary = {
      sessionMode,
      score,
      durationMs,
      cyclesCompleted: 0,
      cleanCycles: 0,
      accuracyPercent,
      avgDelayMs: null,
      avgHoldDurationMs: null,
      bestStreak: totalClicks,
      resetCycles: [],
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
