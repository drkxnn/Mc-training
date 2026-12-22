import type { SessionResult } from '../../core/types';

export type CpsButtonChoice = 'attack' | 'useItem';

export type CpsDurationSec = 5 | 10 | 15 | 30 | 0;

export type CpsSessionMode = 'cps-static' | 'cps-tracking';

export type CpsPhase = 'idle' | 'ready' | 'running' | 'finished';

export interface CpsConfig {
  cpsDurationSec: CpsDurationSec;
  cpsButton: CpsButtonChoice;
  cpsMovingTarget: boolean;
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

export interface CpsSummary {
  sessionMode: CpsSessionMode;
  score: number;
  durationMs: number;
  accuracyPercent: number;
  bestStreak: number;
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

export interface CpsSnapshot {
  phase: CpsPhase;
  // CPS live state
  cpsDurationMs: number;
  cpsElapsedMs: number;
  cpsRemainingMs: number;
  cpsEndless: boolean;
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
  summary: CpsSummary | null;
}
