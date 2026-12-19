import type { SessionResult } from '../../core/types';

export type StrafeProfile = 'long-strafes' | 'fast-strafes' | 'combo-circle';

export type AimRunDurationSec = 20 | 30 | 60;

export type AimTrackingPhase = 'idle' | 'running' | 'paused' | 'finished';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AimTrackingConfig {
  strafeProfile: StrafeProfile;
  durationSec: AimRunDurationSec;
  clickTracking: boolean;
  autoSprint: boolean;
}

export interface SceneFrameState {
  playerPos: Vec3;
  eyeHeight: number;
  yawRad: number;
  pitchRad: number;
  fov: number;
  dummyPos: Vec3;
  onTarget: boolean;
  inOptimalSpacing: boolean;
  hitFlashActive: boolean;
}

export interface AimTrackingSummary {
  score: number;
  durationMs: number;
  strafeProfile: StrafeProfile;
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
  clickTracking: boolean;
  autoSprint: boolean;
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
