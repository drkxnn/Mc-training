import type { SessionResult } from '../../core/types';

export type StrafeProfile = 'long-strafes' | 'fast-strafes' | 'combo-circle';

export type AimRunDurationSec = 20 | 30 | 60 | 0;

export type AimTrackingPhase = 'idle' | 'running' | 'paused' | 'finished';

export interface AimTrackingConfig {
  strafeProfile: StrafeProfile;
  durationSec: AimRunDurationSec;
  clickTracking: boolean;
  autoSprint: boolean;
  enemyKnockback: boolean;
}

export interface AimTrackingSummary {
  score: number;
  durationMs: number;
  strafeProfile: StrafeProfile;
  enemyKnockback: boolean;
  timeOnTargetPercent: number;
  spacingPercent: number;
  combinedPercent: number;
  avgDistanceBlocks: number;
  clickTrackingEnabled: boolean;
  clickHits: number;
  clickMisses: number;
  clickAccuracyPercent: number | null;
  savedSession: SessionResult | null;
}

export interface AimTrackingSnapshot {
  phase: AimTrackingPhase;
  pointerLocked: boolean;
  pointerLockError: string | null;
  strafeProfile: StrafeProfile;
  durationSec: AimRunDurationSec;
  isEndless: boolean;
  clickTracking: boolean;
  autoSprint: boolean;
  enemyKnockback: boolean;
  elapsedMs: number;
  remainingMs: number;
  distanceBlocks: number;
  onTarget: boolean;
  inOptimalSpacing: boolean;
  liveTimeOnTargetPercent: number;
  liveSpacingPercent: number;
  liveCombinedPercent: number;
  clickHits: number;
  clickMisses: number;
  hitCooldownReady: boolean;
  summary: AimTrackingSummary | null;
}
