import type { SessionResult } from '../../core/types';

export type WtapCpsTab = 'sprint-reset' | 'cps-stability';

export type ResetTechnique = 'wtap' | 'stap';

export type HitTriggerMode = 'click-hit' | 'auto-hit';

export type CpsButtonChoice = 'attack' | 'useItem';

export type CpsDurationSec = 5 | 10 | 15 | 30;

export type WtapCpsSessionMode = 'wtap' | 'stap' | 'cps-static' | 'cps-tracking';

export type WtapCpsPhase = 'idle' | 'ready' | 'running' | 'finished';

export type ResetCycleOutcome =
  | 'clean'
  | 'delay-early'
  | 'delay-late'
  | 'hold-short'
  | 'hold-long'
  | 'missed';

export interface WtapCpsConfig {
  activeTab: WtapCpsTab;
  // Sub-mode A: W-Tap / S-Tap
  technique: ResetTechnique;
  hitTriggerMode: HitTriggerMode;
  hitIntervalMs: number;
  jitterEnabled: boolean;
  resetDelayMinMs: number;
  resetDelayMaxMs: number;
  resetHoldMinMs: number;
  resetHoldMaxMs: number;
  targetCycles: 15 | 25 | 40;
  // Sub-mode B: CPS Stability
  cpsDurationSec: CpsDurationSec;
  cpsButton: CpsButtonChoice;
  cpsMovingTarget: boolean;
}

export interface ResetCycleRecord {
  index: number;
  hitAtPerf: number;
  delayMs: number | null;
  holdDurationMs: number | null;
  outcome: ResetCycleOutcome;
  label: string;
}

export interface CpsClickSample {
  index: number;
  timestampPerf: number;
  elapsedMs: number;
  intervalMs: number | null;
  x: number;
  y: number;
  driftPx: number;
  insideTarget: boolean;
}

export interface WtapCpsSummary {
  sessionMode: WtapCpsSessionMode;
  score: number;
  durationMs: number;
  // Sprint-reset metrics
  cyclesCompleted: number;
  cleanCycles: number;
  accuracyPercent: number;
  avgDelayMs: number | null;
  avgHoldDurationMs: number | null;
  bestStreak: number;
  resetCycles: ResetCycleRecord[];
  // CPS metrics
  totalClicks: number;
  avgCps: number;
  peakCps: number;
  intervalStdDevMs: number | null;
  stabilityScorePercent: number;
  avgDriftPx: number;
  maxDriftPx: number;
  targetHitPercent: number | null;
  clickSamples: CpsClickSample[];
  savedSession: SessionResult | null;
}

export interface WtapCpsSnapshot {
  phase: WtapCpsPhase;
  activeTab: WtapCpsTab;
  // Sprint-reset live state
  technique: ResetTechnique;
  hitTriggerMode: HitTriggerMode;
  forwardHeld: boolean;
  backHeld: boolean;
  cyclesCompleted: number;
  targetCycles: number;
  hitActive: boolean;
  awaitingReset: boolean;
  resetInProgress: boolean;
  hitCooldownProgress: number;
  streak: number;
  bestStreak: number;
  liveResetAccuracyPercent: number;
  lastCycle: ResetCycleRecord | null;
  recentCycles: ResetCycleRecord[];
  resetDelayMinMs: number;
  resetDelayMaxMs: number;
  resetHoldMinMs: number;
  resetHoldMaxMs: number;
  // CPS live state
  cpsDurationMs: number;
  cpsElapsedMs: number;
  cpsRemainingMs: number;
  cpsMovingTarget: boolean;
  cpsButton: CpsButtonChoice;
  totalClicks: number;
  currentCps: number;
  avgCps: number;
  peakCps: number;
  liveStabilityPercent: number;
  liveAvgDriftPx: number;
  liveMaxDriftPx: number;
  liveTargetHitPercent: number | null;
  arenaWidth: number;
  arenaHeight: number;
  targetX: number;
  targetY: number;
  targetRadius: number;
  anchorX: number | null;
  anchorY: number | null;
  cursorX: number | null;
  cursorY: number | null;
  recentClicks: CpsClickSample[];
  summary: WtapCpsSummary | null;
}
