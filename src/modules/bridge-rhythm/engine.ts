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
import { useBridgeRhythmConfigStore } from './configStore';
import type {
  BlockQuality,
  BridgeBlockRecord,
  BridgeErrorBreakdownEntry,
  BridgeErrorReason,
  BridgePhase,
  BridgeRhythmConfig,
  BridgeRhythmSnapshot,
  BridgeRunLength,
  BridgeSummary,
  CalibrationResult,
} from './types';

const MODULE_ID: ModuleId = 'bridge-rhythm';
const COUNTDOWN_STEP_MS = 650;
const VISUAL_TICK_MS = 25;
const CALIBRATION_TARGET_CYCLES = 10;
const MIN_SNEAK_OVERLAP_MS = 10;
const MAX_STORED_EVENTS = 400;

export const BRIDGE_ERROR_LABELS: Record<BridgeErrorReason, string> = {
  KLICK_NACH_UNSNEAK: 'Klick nach Unsneak / ohne Sneak (Fall-Risiko)',
  SNEAK_ZU_FRUEH: 'Klick / Zyklus zu früh',
  SNEAK_ZU_SPAET: 'Klick / Zyklus zu spät oder Sneak-Overlap zu kurz',
  DOPPELKLICK: 'Doppelklick (ohne Unsneak / zu kurzes Intervall)',
  MOVEMENT_LOSGELASSEN: 'Bewegungs-Taste losgelassen',
  STRAFE_AUSGELASSEN: 'Kein A/D-Strafe-Wechsel (Breezily)',
};

export function parseBridgeRunLength(runLength: BridgeRunLength): {
  targetBlocks: number | null;
  suddenDeath: boolean;
  label: string;
} {
  switch (runLength) {
    case 'blocks-20':
      return { targetBlocks: 20, suddenDeath: false, label: '20 Blöcke' };
    case 'blocks-40':
      return { targetBlocks: 40, suddenDeath: false, label: '40 Blöcke' };
    case 'blocks-60':
      return { targetBlocks: 60, suddenDeath: false, label: '60 Blöcke' };
    case 'sudden-death':
      return { targetBlocks: null, suddenDeath: true, label: 'Sudden Death' };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round1(sorted[mid]);
  }
  return round1((sorted[mid - 1] + sorted[mid]) / 2);
}

export type BridgeRhythmListener = (snapshot: BridgeRhythmSnapshot) => void;

export class BridgeRhythmEngine {
  private listeners = new Set<BridgeRhythmListener>();
  private unsubInput: (() => void) | null = null;
  private unsubPressed: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;

  private countdownTimer: number | null = null;
  private visualTimer: number | null = null;
  private metronomeTimer: number | null = null;

  private phase: BridgePhase = 'idle';
  private countdownValue = 0;

  private activeConfig: BridgeRhythmConfig = { ...useBridgeRhythmConfigStore.getState().config };
  private blockIntervalMs = 250;

  private startedAtIso = '';
  private runStartedAtPerf = 0;
  private beatOriginPerf = 0;
  private beatIndex = 0;
  private beatPhase = 0;
  private firstBlockAnchored = false;
  private nextExpectedBeatPerf = 0;

  // Sneak cycle tracking
  private sneakHeld = false;
  private currentSneakDownPerf: number | null = null;
  private currentSneakClicked = false;
  private lastPlacedBlockIndexForSneak: number | null = null;
  private lastUsePerf: number | null = null;

  // Movement / Strafe tracking
  private backHeld = false;
  private leftHeld = false;
  private rightHeld = false;
  private lastStrafeKey: 'left' | 'right' | null = null;
  private blocksSinceStrafeSwitch = 0;

  // Calibration buffers
  private calibClickTimes: number[] = [];
  private calibSneakDurations: number[] = [];
  private calibOverlaps: number[] = [];

  // Run counters & history
  private blocks: BridgeBlockRecord[] = [];
  private rawEvents: TimingEvent[] = [];
  private cleanCount = 0;
  private tightCount = 0;
  private errorCount = 0;
  private streak = 0;
  private bestStreak = 0;
  private lastDeltaMs: number | null = null;
  private lastSneakDurationMs: number | null = null;
  private summary: BridgeSummary | null = null;

  private attached = false;

  public constructor() {
    this.syncConfig(useBridgeRhythmConfigStore.getState().config);
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    inputManager.start();
    this.readPressedFlags();
    this.unsubInput = inputManager.subscribe(this.handleInput);
    this.unsubPressed = inputManager.subscribePressedChange(this.handlePressedChange);
    this.unsubConfig = useBridgeRhythmConfigStore.subscribe((state) => {
      this.syncConfig(state.config);
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.notify();
      }
    });
  }

  public subscribe(listener: BridgeRhythmListener): () => void {
    this.attach();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.clearTimers();
    if (this.phase === 'countdown' || this.phase === 'running') {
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

  public getSnapshot(): BridgeRhythmSnapshot {
    const cfg = this.phase === 'idle' ? useBridgeRhythmConfigStore.getState().config : this.activeConfig;
    const intervalMs = round1(1000 / cfg.blocksPerSecond);
    const parsedRun = parseBridgeRunLength(cfg.runLength);
    const total = this.cleanCount + this.tightCount + this.errorCount;
    const okCount = this.cleanCount + this.tightCount;
    const liveAccuracyPercent = total > 0 ? round1((okCount / total) * 100) : 100;

    return {
      phase: this.phase,
      countdownValue: this.countdownValue,
      mode: cfg.mode,
      runLength: cfg.runLength,
      targetBlocks: cfg.mode === 'calibrate' ? CALIBRATION_TARGET_CYCLES : parsedRun.targetBlocks,
      blockIntervalMs: intervalMs,
      toleranceMs: cfg.toleranceMs,
      blocksCompleted: this.blocks.length,
      calibrationTarget: CALIBRATION_TARGET_CYCLES,
      cleanCount: this.cleanCount,
      tightCount: this.tightCount,
      errorCount: this.errorCount,
      streak: this.streak,
      bestStreak: this.bestStreak,
      liveAccuracyPercent,
      beatPhase: this.beatPhase,
      lastDeltaMs: this.lastDeltaMs,
      lastSneakDurationMs: this.lastSneakDurationMs,
      lastBlock: this.blocks.length > 0 ? this.blocks[this.blocks.length - 1] : null,
      recentBlocks: this.blocks.slice(-24),
      sneakHeld: this.sneakHeld,
      movementHeld: this.isMovementConditionMet(cfg),
      backHeld: this.backHeld,
      leftHeld: this.leftHeld,
      rightHeld: this.rightHeld,
      lastStrafeKey: this.lastStrafeKey,
      summary: this.summary,
    };
  }

  public start(): void {
    if (this.phase === 'countdown' || this.phase === 'running') return;

    this.attach();
    this.clearTimers();
    this.activeConfig = { ...useBridgeRhythmConfigStore.getState().config };
    this.blockIntervalMs = 1000 / this.activeConfig.blocksPerSecond;

    this.resetRunState();
    this.readPressedFlags();

    void soundEngine.unlock();
    inputManager.setTrainingActive(true);

    if (this.activeConfig.mode === 'calibrate') {
      // Calibration starts immediately with a brief 1-beat ready start cue (no strict rhythm countdown needed)
      this.beginRunning();
      return;
    }

    this.phase = 'countdown';
    this.countdownValue = 3;
    soundEngine.play('countdown');
    this.notify();

    this.countdownTimer = window.setInterval(() => {
      if (this.phase !== 'countdown') {
        this.clearCountdownTimer();
        return;
      }
      this.countdownValue -= 1;
      if (this.countdownValue > 0) {
        soundEngine.play('countdown');
        this.notify();
      } else {
        this.clearCountdownTimer();
        this.beginRunning();
      }
    }, COUNTDOWN_STEP_MS);
  }

  public cancel(): void {
    if (this.phase === 'idle') return;
    this.clearTimers();
    inputManager.setTrainingActive(false);
    this.phase = 'idle';
    this.countdownValue = 0;
    this.beatPhase = 0;
    this.notify();
  }

  public finishEarly(): void {
    if (this.phase !== 'running') return;
    this.finishRun();
  }

  public returnToSetup(): void {
    if (this.phase === 'countdown' || this.phase === 'running') {
      this.cancel();
      return;
    }
    this.phase = 'idle';
    this.notify();
  }

  public applyCalibrationTarget(): void {
    const cal = this.summary?.calibration;
    if (!cal) return;
    useBridgeRhythmConfigStore.getState().updateConfig({
      mode: 'ninja',
      blocksPerSecond: cal.recommendedBlocksPerSecond,
      toleranceMs: cal.recommendedToleranceMs,
    });
    this.phase = 'idle';
    this.notify();
  }

  private syncConfig(config: BridgeRhythmConfig): void {
    if (this.phase === 'idle' || this.phase === 'finished') {
      this.activeConfig = { ...config };
      this.blockIntervalMs = 1000 / config.blocksPerSecond;
    }
  }

  private resetRunState(): void {
    this.blocks = [];
    this.rawEvents = [];
    this.cleanCount = 0;
    this.tightCount = 0;
    this.errorCount = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.lastDeltaMs = null;
    this.lastSneakDurationMs = null;
    this.summary = null;
    this.firstBlockAnchored = false;
    this.beatIndex = 0;
    this.beatPhase = 0;
    this.currentSneakDownPerf = null;
    this.currentSneakClicked = false;
    this.lastPlacedBlockIndexForSneak = null;
    this.lastUsePerf = null;
    this.lastStrafeKey = null;
    this.blocksSinceStrafeSwitch = 0;
    this.calibClickTimes = [];
    this.calibSneakDurations = [];
    this.calibOverlaps = [];
  }

  private beginRunning(): void {
    this.phase = 'running';
    this.countdownValue = 0;
    this.startedAtIso = new Date().toISOString();
    this.runStartedAtPerf = performance.now();
    this.beatOriginPerf = this.runStartedAtPerf;
    this.nextExpectedBeatPerf = this.runStartedAtPerf + this.blockIntervalMs;
    this.readPressedFlags();

    if (this.sneakHeld) {
      this.currentSneakDownPerf = this.runStartedAtPerf;
      this.currentSneakClicked = false;
    }

    soundEngine.play('start');

    if (this.activeConfig.mode !== 'calibrate' && this.activeConfig.metronomeEnabled) {
      this.startMetronomeLoop();
    }

    this.visualTimer = window.setInterval(() => {
      if (this.phase !== 'running') return;
      const now = performance.now();
      const elapsed = Math.max(0, now - this.beatOriginPerf);
      this.beatPhase = (elapsed % this.blockIntervalMs) / this.blockIntervalMs;
      this.notify();
    }, VISUAL_TICK_MS);

    this.notify();
  }

  private startMetronomeLoop(): void {
    this.clearMetronomeTimer();
    const interval = this.blockIntervalMs;
    this.beatIndex = 0;
    this.beatOriginPerf = performance.now();

    const scheduleNext = () => {
      if (this.phase !== 'running') return;
      this.beatIndex += 1;
      const targetTime = this.beatOriginPerf + this.beatIndex * interval;
      const delay = Math.max(1, targetTime - performance.now());
      this.metronomeTimer = window.setTimeout(() => {
        if (this.phase !== 'running') return;
        const isAccent = this.beatIndex % 4 === 0;
        soundEngine.play(isAccent ? 'accent' : 'tick');
        scheduleNext();
      }, delay);
    };

    scheduleNext();
  }

  private readPressedFlags(): void {
    this.sneakHeld = inputManager.isActionPressed('sneak');
    this.backHeld = inputManager.isActionPressed('moveBack');
    this.leftHeld = inputManager.isActionPressed('moveLeft');
    this.rightHeld = inputManager.isActionPressed('moveRight');
  }

  private isMovementConditionMet(cfg: BridgeRhythmConfig): boolean {
    if (!cfg.requireMovementHold) return true;
    if (cfg.mode === 'breezily') {
      return this.backHeld;
    }
    const sideHeld = cfg.strafeSide === 'right' ? this.rightHeld : this.leftHeld;
    return this.backHeld && sideHeld;
  }

  private handlePressedChange = (): void => {
    const prevSneak = this.sneakHeld;
    const prevMove = this.isMovementConditionMet(this.activeConfig);
    this.readPressedFlags();
    const nextMove = this.isMovementConditionMet(this.activeConfig);
    if (prevSneak !== this.sneakHeld || prevMove !== nextMove) {
      this.notify();
    }
  };

  private handleInput = (event: NormalizedInputEvent): void => {
    if (event.repeat) return;

    if (event.kind === 'down' && event.code === 'Escape') {
      if (this.phase === 'countdown' || this.phase === 'running') {
        this.cancel();
      }
      return;
    }

    if (event.kind === 'down' && event.code === 'Space') {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.start();
      }
      return;
    }

    if (this.phase !== 'running') return;

    this.readPressedFlags();

    // Track strafe switches for Breezily mode
    if (event.kind === 'down' && (event.action === 'moveLeft' || event.action === 'moveRight')) {
      const side: 'left' | 'right' = event.action === 'moveLeft' ? 'left' : 'right';
      if (this.lastStrafeKey !== side) {
        this.lastStrafeKey = side;
        this.blocksSinceStrafeSwitch = 0;
      }
      return;
    }

    // Track Sneak Down / Sneak Up for Ninja & Calibration modes
    if (event.action === 'sneak') {
      if (event.kind === 'down') {
        this.sneakHeld = true;
        this.currentSneakDownPerf = event.timestamp;
        this.currentSneakClicked = false;
        this.lastPlacedBlockIndexForSneak = null;
        this.notify();
      } else if (event.kind === 'up') {
        this.sneakHeld = false;
        if (this.currentSneakDownPerf !== null) {
          const sneakDuration = round1(event.timestamp - this.currentSneakDownPerf);
          this.lastSneakDurationMs = sneakDuration;

          if (this.lastPlacedBlockIndexForSneak !== null) {
            const targetBlock = this.blocks[this.lastPlacedBlockIndexForSneak];
            if (targetBlock && targetBlock.sneakDurationMs === null) {
              targetBlock.sneakDurationMs = sneakDuration;
            }
          }

          if (this.activeConfig.mode === 'calibrate' && this.currentSneakClicked) {
            this.calibSneakDurations.push(sneakDuration);
            if (this.blocks.length >= CALIBRATION_TARGET_CYCLES) {
              this.finishRun();
              return;
            }
          }
        }
        this.currentSneakDownPerf = null;
        this.currentSneakClicked = false;
        this.lastPlacedBlockIndexForSneak = null;
        this.notify();
      }
      return;
    }

    // Block placement (useItem)
    if (event.kind === 'down' && event.action === 'useItem') {
      if (this.activeConfig.mode === 'calibrate') {
        this.handleCalibrationClick(event);
      } else if (this.activeConfig.mode === 'ninja') {
        this.handleNinjaClick(event);
      } else {
        this.handleBreezilyClick(event);
      }
    }
  };

  private handleCalibrationClick(event: NormalizedInputEvent): void {
    if (!this.sneakHeld || this.currentSneakDownPerf === null) {
      soundEngine.play('miss');
      this.notify();
      return;
    }
    if (this.currentSneakClicked) {
      soundEngine.play('miss');
      return;
    }

    const overlapMs = round1(event.timestamp - this.currentSneakDownPerf);
    const intervalDelta =
      this.calibClickTimes.length > 0
        ? round1(event.timestamp - this.calibClickTimes[this.calibClickTimes.length - 1])
        : 0;

    this.calibClickTimes.push(event.timestamp);
    this.calibOverlaps.push(overlapMs);
    this.currentSneakClicked = true;

    const record: BridgeBlockRecord = {
      index: this.blocks.length + 1,
      timestampPerf: event.timestamp,
      deltaMs: intervalDelta,
      quality: 'clean',
      shortLabel: this.blocks.length === 0 ? 'START' : `${Math.round(intervalDelta)}ms`,
      errorReason: null,
      sneakDurationMs: null,
      sneakOverlapMs: overlapMs,
    };

    this.blocks.push(record);
    this.lastPlacedBlockIndexForSneak = this.blocks.length - 1;
    this.cleanCount += 1;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.lastDeltaMs = intervalDelta;
    soundEngine.play('hit');
    this.notify();
  }

  private computeRhythmDelta(nowPerf: number): number {
    if (!this.firstBlockAnchored) {
      this.firstBlockAnchored = true;
      if (this.activeConfig.metronomeEnabled) {
        // Snap first click to nearest metronome beat
        const beatNum = Math.max(1, Math.round((nowPerf - this.beatOriginPerf) / this.blockIntervalMs));
        const expected = this.beatOriginPerf + beatNum * this.blockIntervalMs;
        this.nextExpectedBeatPerf = expected + this.blockIntervalMs;
        return round1(nowPerf - expected);
      }
      // Without metronome, anchor beat origin on the first click (delta = 0)
      this.beatOriginPerf = nowPerf;
      this.nextExpectedBeatPerf = nowPerf + this.blockIntervalMs;
      return 0;
    }

    const delta = round1(nowPerf - this.nextExpectedBeatPerf);
    // Advance expected beat cleanly; if user paused for > 1.5 beats, resync to avoid runaway drift
    if (delta > this.blockIntervalMs * 1.5) {
      if (this.activeConfig.metronomeEnabled) {
        const beatNum = Math.round((nowPerf - this.beatOriginPerf) / this.blockIntervalMs);
        this.nextExpectedBeatPerf = this.beatOriginPerf + (beatNum + 1) * this.blockIntervalMs;
      } else {
        this.nextExpectedBeatPerf = nowPerf + this.blockIntervalMs;
      }
    } else {
      this.nextExpectedBeatPerf += this.blockIntervalMs;
    }
    return delta;
  }

  private handleNinjaClick(event: NormalizedInputEvent): void {
    const now = event.timestamp;
    const tol = this.activeConfig.toleranceMs;
    const innerTol = tol * 0.55;
    const minDoubleClickMs = this.blockIntervalMs * 0.42;

    let errorReason: BridgeErrorReason | null = null;
    let shortLabel = '';
    let sneakOverlapMs: number | null = null;

    // 1. Double-click check (clicked twice during same sneak or far too fast)
    if (
      this.currentSneakClicked ||
      (this.lastUsePerf !== null && now - this.lastUsePerf < minDoubleClickMs)
    ) {
      errorReason = 'DOPPELKLICK';
      shortLabel = '2×KLICK';
    } else if (!this.sneakHeld || this.currentSneakDownPerf === null) {
      // 2. Clicked without holding sneak (would fall in MC)
      errorReason = 'KLICK_NACH_UNSNEAK';
      shortLabel = 'FALL';
    } else if (!this.isMovementConditionMet(this.activeConfig)) {
      // 3. Movement keys not held
      errorReason = 'MOVEMENT_LOSGELASSEN';
      shortLabel = 'MOVE';
    } else {
      sneakOverlapMs = round1(now - this.currentSneakDownPerf);
      if (sneakOverlapMs < MIN_SNEAK_OVERLAP_MS) {
        errorReason = 'SNEAK_ZU_SPAET';
        shortLabel = `OVL ${Math.round(sneakOverlapMs)}ms`;
      }
    }

    const deltaMs = errorReason === 'DOPPELKLICK' ? 0 : this.computeRhythmDelta(now);
    this.lastUsePerf = now;

    if (this.sneakHeld) {
      this.currentSneakClicked = true;
    }

    let quality: BlockQuality = 'clean';

    if (errorReason !== null) {
      quality = 'error';
    } else if (Math.abs(deltaMs) <= innerTol) {
      quality = 'clean';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    } else if (Math.abs(deltaMs) <= tol) {
      quality = 'tight';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    } else {
      quality = 'error';
      errorReason = deltaMs < 0 ? 'SNEAK_ZU_FRUEH' : 'SNEAK_ZU_SPAET';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    }

    this.recordBlock({
      timestampPerf: now,
      deltaMs,
      quality,
      shortLabel,
      errorReason,
      sneakOverlapMs,
      code: event.code,
      linkToCurrentSneak: this.sneakHeld && errorReason !== 'DOPPELKLICK',
    });
  }

  private handleBreezilyClick(event: NormalizedInputEvent): void {
    const now = event.timestamp;
    const tol = this.activeConfig.toleranceMs;
    const innerTol = tol * 0.55;
    const minDoubleClickMs = this.blockIntervalMs * 0.42;

    let errorReason: BridgeErrorReason | null = null;
    let shortLabel = '';

    this.blocksSinceStrafeSwitch += 1;

    if (this.lastUsePerf !== null && now - this.lastUsePerf < minDoubleClickMs) {
      errorReason = 'DOPPELKLICK';
      shortLabel = '2×KLICK';
    } else if (!this.isMovementConditionMet(this.activeConfig)) {
      errorReason = 'MOVEMENT_LOSGELASSEN';
      shortLabel = 'MOVE';
    } else if (this.blocks.length >= 2 && this.blocksSinceStrafeSwitch > 3) {
      errorReason = 'STRAFE_AUSGELASSEN';
      shortLabel = 'STRAFE';
    }

    const deltaMs = errorReason === 'DOPPELKLICK' ? 0 : this.computeRhythmDelta(now);
    this.lastUsePerf = now;

    let quality: BlockQuality = 'clean';

    if (errorReason !== null) {
      quality = 'error';
    } else if (Math.abs(deltaMs) <= innerTol) {
      quality = 'clean';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    } else if (Math.abs(deltaMs) <= tol) {
      quality = 'tight';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    } else {
      quality = 'error';
      errorReason = deltaMs < 0 ? 'SNEAK_ZU_FRUEH' : 'SNEAK_ZU_SPAET';
      shortLabel = `${deltaMs >= 0 ? '+' : ''}${Math.round(deltaMs)}ms`;
    }

    this.recordBlock({
      timestampPerf: now,
      deltaMs,
      quality,
      shortLabel,
      errorReason,
      sneakOverlapMs: null,
      code: event.code,
      linkToCurrentSneak: false,
    });
  }

  private recordBlock(params: {
    timestampPerf: number;
    deltaMs: number;
    quality: BlockQuality;
    shortLabel: string;
    errorReason: BridgeErrorReason | null;
    sneakOverlapMs: number | null;
    code: string;
    linkToCurrentSneak: boolean;
  }): void {
    const block: BridgeBlockRecord = {
      index: this.blocks.length + 1,
      timestampPerf: params.timestampPerf,
      deltaMs: params.deltaMs,
      quality: params.quality,
      shortLabel: params.shortLabel,
      errorReason: params.errorReason,
      sneakDurationMs: null,
      sneakOverlapMs: params.sneakOverlapMs,
    };

    this.blocks.push(block);
    if (params.linkToCurrentSneak) {
      this.lastPlacedBlockIndexForSneak = this.blocks.length - 1;
    }

    this.lastDeltaMs = params.deltaMs;

    let outcome: TimingOutcome = 'perfect';
    if (params.quality === 'clean') {
      this.cleanCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      outcome = 'perfect';
      soundEngine.play('hit');
    } else if (params.quality === 'tight') {
      this.tightCount += 1;
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      outcome = 'good';
      soundEngine.play('hit', { volumeScale: 0.75 });
    } else {
      this.errorCount += 1;
      this.streak = 0;
      outcome =
        params.errorReason === 'SNEAK_ZU_FRUEH'
          ? 'early'
          : params.errorReason === 'SNEAK_ZU_SPAET'
            ? 'late'
            : 'miss';
      soundEngine.play('miss');
    }

    this.rawEvents.push({
      id: `br-${this.rawEvents.length + 1}`,
      timestamp: params.timestampPerf,
      deltaMs: params.deltaMs,
      action: 'useItem',
      code: params.code,
      outcome,
      meta: {
        mode: this.activeConfig.mode,
        quality: params.quality,
        ...(params.errorReason ? { errorReason: params.errorReason } : {}),
        ...(params.sneakOverlapMs !== null ? { sneakOverlapMs: params.sneakOverlapMs } : {}),
      },
    });

    const parsedRun = parseBridgeRunLength(this.activeConfig.runLength);
    if (parsedRun.suddenDeath && params.quality === 'error') {
      this.finishRun();
      return;
    }
    if (parsedRun.targetBlocks !== null && this.blocks.length >= parsedRun.targetBlocks) {
      this.finishRun();
      return;
    }

    this.notify();
  }

  private finishRun(): void {
    this.clearTimers();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';

    const durationMs = Math.max(1, Math.round(performance.now() - this.runStartedAtPerf));
    const totalBlocks = this.blocks.length;
    const okBlocks = this.cleanCount + this.tightCount;
    const accuracyPercent = totalBlocks > 0 ? round1((okBlocks / totalBlocks) * 100) : 0;

    // Calibration calculation
    let calibration: CalibrationResult | null = null;
    if (this.activeConfig.mode === 'calibrate') {
      const intervals: number[] = [];
      for (let i = 1; i < this.calibClickTimes.length; i += 1) {
        const diff = this.calibClickTimes[i] - this.calibClickTimes[i - 1];
        if (diff > 50 && diff < 2000) {
          intervals.push(diff);
        }
      }
      const medianIntervalMs = computeMedian(intervals) ?? 250;
      const measuredBps = round1(1000 / medianIntervalMs);
      const recommendedBps = round1(clamp(measuredBps * 1.05, 3.0, 6.5));
      const recommendedTol = Math.round(clamp(this.activeConfig.toleranceMs * 0.95, 10, 50));

      calibration = {
        cyclesCount: this.blocks.length,
        medianIntervalMs,
        measuredBlocksPerSecond: measuredBps,
        medianSneakDurationMs: computeMedian(this.calibSneakDurations),
        medianOverlapMs: computeMedian(this.calibOverlaps),
        recommendedBlocksPerSecond: recommendedBps,
        recommendedToleranceMs: recommendedTol,
      };
    }

    // Deviation stats (exclude double clicks with synthetic 0)
    const timedDeltas = this.blocks
      .filter((b) => b.errorReason !== 'DOPPELKLICK')
      .map((b) => b.deltaMs);
    const avgAbsDeltaMs =
      timedDeltas.length > 0
        ? round1(timedDeltas.reduce((acc, v) => acc + Math.abs(v), 0) / timedDeltas.length)
        : null;
    const avgSignedDeltaMs =
      timedDeltas.length > 0
        ? round1(timedDeltas.reduce((acc, v) => acc + v, 0) / timedDeltas.length)
        : null;

    const sneakDurations = this.blocks
      .map((b) => b.sneakDurationMs)
      .filter((v): v is number => v !== null);
    const avgSneakDurationMs =
      sneakDurations.length > 0
        ? round1(sneakDurations.reduce((acc, v) => acc + v, 0) / sneakDurations.length)
        : null;

    // Error breakdown
    const errCounts = new Map<BridgeErrorReason, number>();
    for (const block of this.blocks) {
      if (block.errorReason) {
        errCounts.set(block.errorReason, (errCounts.get(block.errorReason) ?? 0) + 1);
      }
    }
    const errorBreakdown: BridgeErrorBreakdownEntry[] = Array.from(errCounts.entries())
      .map(([reason, count]) => ({
        reason,
        label: BRIDGE_ERROR_LABELS[reason],
        count,
      }))
      .sort((a, b) => b.count - a.count);

    // Score formula: clean = 120, tight = 80, speed multiplier, streak bonus, error penalty
    const speedFactor = 0.8 + (this.activeConfig.blocksPerSecond - 3.0) * 0.15;
    const rawScore =
      (this.cleanCount * 120 + this.tightCount * 80) * speedFactor +
      this.bestStreak * 15 -
      this.errorCount * 40;
    const score = Math.max(0, Math.round(rawScore));

    let savedSession: SessionResult | null = null;
    if (this.activeConfig.mode !== 'calibrate' && totalBlocks > 0) {
      const session: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso,
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: avgAbsDeltaMs,
          bestStreak: this.bestStreak,
          totalAttempts: totalBlocks,
          hits: okBlocks,
          misses: this.errorCount,
          custom: {
            mode: this.activeConfig.mode,
            blocksPerSecond: this.activeConfig.blocksPerSecond,
            toleranceMs: this.activeConfig.toleranceMs,
            runLength: this.activeConfig.runLength,
            cleanBlocks: this.cleanCount,
            tightBlocks: this.tightCount,
            ...(avgSneakDurationMs !== null ? { avgSneakDurationMs } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${this.activeConfig.mode} · ${this.activeConfig.blocksPerSecond.toFixed(1)} Bl/s · ±${this.activeConfig.toleranceMs} ms`,
      };
      useAppStore.getState().recordSession(session);
      savedSession = session;
    }

    this.summary = {
      mode: this.activeConfig.mode,
      score,
      durationMs,
      totalBlocks,
      cleanBlocks: this.cleanCount,
      tightBlocks: this.tightCount,
      errorBlocks: this.errorCount,
      accuracyPercent,
      avgAbsDeltaMs,
      avgSignedDeltaMs,
      avgSneakDurationMs,
      bestStreak: this.bestStreak,
      errorBreakdown,
      blocks: [...this.blocks],
      calibration,
      savedSession,
    };

    soundEngine.play('end');
    this.notify();
  }

  private clearCountdownTimer(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private clearMetronomeTimer(): void {
    if (this.metronomeTimer !== null) {
      window.clearTimeout(this.metronomeTimer);
      this.metronomeTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearCountdownTimer();
    this.clearMetronomeTimer();
    if (this.visualTimer !== null) {
      window.clearInterval(this.visualTimer);
      this.visualTimer = null;
    }
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
