import type { FireballProfile } from '../../core/physics/mc189';
import type { SessionResult } from '../../core/types';

export type ProjectileMode = 'grid-targets' | 'bridge-runner' | 'fireball-deflect';
export type ProjectileWeapon = 'bow' | 'snowball' | 'fireball' | 'mix';
export type ActiveWeapon = 'bow' | 'snowball' | 'fireball';
export type BowDrawRule = 'full' | 'half' | 'free';
export type GridVariant = 'single-flick' | 'gridshot';
export type BridgeOrientation = 'lateral' | 'straight' | 'diagonal' | 'sloped';
export type RunnerPattern = 'walk' | 'sprint' | 'sprint-jump' | 'ninja-rhythm';
export type RunGoalType = 'duration' | 'targets' | 'endless';
export type RunDurationSec = 30 | 60;
export type RunTargetGoal = 15 | 30;
export type GridTargetCount = 3 | 4;
export type FireballPresetId = 'bedwars' | 'bedwars-high-kb' | 'vanilla-throwable' | 'custom';
export type ProjectileAimPhase = 'idle' | 'running' | 'paused' | 'finished';

/**
 * Serializable, JSON-compatible configuration for [06] projectile-aim.
 * Separated from React state so custom scenarios/presets can serialize it directly.
 */
export interface ProjectileAimConfig {
  mode: ProjectileMode;
  weapon: ProjectileWeapon;
  bowDrawRule: BowDrawRule;
  fireballPreset: FireballPresetId;
  fireballProfile: FireballProfile;
  fireballCooldownEnabled: boolean;
  disableRandomSpread: boolean;

  minDistance: number;
  maxDistance: number;
  elevationOffset: number;

  allowMovement: boolean;
  showProjectileTrails: boolean;
  showHitboxes: boolean;

  goalType: RunGoalType;
  durationSec: RunDurationSec;
  targetGoal: RunTargetGoal;

  // grid-targets
  gridVariant: GridVariant;
  gridTargetCount: GridTargetCount;
  targetSize: number;
  zoneWidth: number;
  zoneHeight: number;
  zoneDepth: number;

  // bridge-runner
  bridgeOrientation: BridgeOrientation;
  runnerPattern: RunnerPattern;
  runnerBaiting: boolean;

  // fireball-deflect
  deflectIntervalMs: number;
  deflectVariableInterval: boolean;
}

export interface HitSample {
  timeMs: number;
  reactionMs: number;
  distanceBlocks: number;
  elevationDelta: number;
  kind: 'grid-hit' | 'direct-hit' | 'direct-kill' | 'splash-kill' | 'deflect';
  weapon: ActiveWeapon | 'deflect';
  returnAccuracyPercent?: number;
}

export interface ProjectileAimSummary {
  mode: ProjectileMode;
  weapon: ProjectileWeapon;
  score: number;
  durationMs: number;
  hits: number;
  kills: number;
  shotsFired: number;
  accuracyPercent: number;
  avgTimeToHitMs: number | null;
  bestStreak: number;

  // bridge-runner specifics
  voidKills: number;
  directKills: number;
  splashKills: number;
  runnersSpawned: number;
  runnersEscaped: number;
  voidKnockoffRatePercent: number | null;

  // fireball-deflect specifics
  incomingFireballs: number;
  deflectedCount: number;
  deflectMissedCount: number;
  deflectRatePercent: number | null;
  avgReturnAccuracyPercent: number | null;
  returnHits: number;

  hitSamples: HitSample[];
  savedSession: SessionResult | null;
}

export interface ProjectileAimSnapshot {
  phase: ProjectileAimPhase;
  pointerLocked: boolean;
  pointerLockError: string | null;
  config: ProjectileAimConfig;

  activeWeapon: ActiveWeapon;
  bowDrawing: boolean;
  bowChargeTicks: number;
  bowChargeNormalized: number;
  bowMinChargeTicks: number;
  bowCriticalReady: boolean;
  fireballCooldownTicks: number;
  fireballCooldownMaxTicks: number;
  underchargeNotice: string | null;
  lastFeedback: string | null;

  elapsedMs: number;
  remainingMs: number | null;
  progressCount: number;
  progressGoal: number | null;

  hits: number;
  kills: number;
  shotsFired: number;
  accuracyPercent: number;
  avgTimeToHitMs: number | null;
  streak: number;
  bestStreak: number;

  avgHitDistanceBlocks: number | null;
  targetDistanceBlocks: number;
  targetElevationDelta: number;

  // bridge-runner live stats
  voidKills: number;
  directKills: number;
  splashKills: number;

  // fireball-deflect live stats
  incomingActive: boolean;
  deflectedCount: number;
  deflectMissedCount: number;
  deflectRatePercent: number | null;
  avgReturnAccuracyPercent: number | null;
  returnHits: number;

  summary: ProjectileAimSummary | null;
}
