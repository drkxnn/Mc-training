import type { BlockFace, Vec3 } from '../../core/physics/mc189';
import type { ReplayPlaybackState } from '../../core/render/mc189Renderer';
import type { SessionResult } from '../../core/types';

export type PearlTrainerMode = 'progressive-platforms' | 'void-clutch' | 'obstacle-arc';
export type PearlRunMode = 'score' | 'practice';
export type PearlTrainerPhase = 'idle' | 'running' | 'paused' | 'finished';

export type VoidClutchEntryMode = 'knockback-bridge' | 'freefall';
export type VoidClutchStructure = 'island' | 'bridge';
export type ObstacleType = 'wall' | 'elevated-bridge';
export type FlickTimerSec = 0 | 1.5 | 2.5 | 4;
export type PlatformSize = 1 | 2 | 3 | 5;
export type HotbarRole = 'sword' | 'pearl' | 'blocks';

export type PearlThrowOutcome =
  | 'CLEAN_LANDING'
  | 'CLUTCH_SUCCESS'
  | 'SIDE_WALL_HIT'
  | 'MISS';

export interface ProgressiveLevelSpec {
  readonly level: number;
  readonly label: string;
  readonly platformSize: PlatformSize;
  readonly distanceBlocks: number;
  readonly elevationDelta: number;
  readonly lateralOffset: number;
}

export interface ProgressivePlatformsConfig {
  readonly startLevel: number;
  readonly maxLevels: number;
  readonly livesPerLevel: number; // 0 = unlimited retries
  readonly randomizeLateral: boolean;
  readonly endless?: boolean;
  readonly levels: readonly ProgressiveLevelSpec[];
}

export interface VoidClutchConfig {
  readonly entryMode: VoidClutchEntryMode;
  readonly targetStructure: VoidClutchStructure;
  readonly bridgeHeightOffset: number; // bridge surface minus island surface, in blocks
  readonly blockClutchEnabled: boolean;
  readonly knockbackHorizontal: number;
  readonly knockbackVertical: number;
  readonly startFacingAway: boolean;
  readonly freefallDropOffset: number;
  readonly rounds: number; // 0 = endless
}

export interface ObstacleArcConfig {
  readonly obstacleType: ObstacleType;
  readonly wallHeight: number;
  readonly wallDistanceRatio: number;
  readonly targetDistance: number;
  readonly targetElevation: number;
  readonly targetSize: PlatformSize;
  readonly flickTimerSec: FlickTimerSec;
  readonly requireHotbarSwitch: boolean;
  readonly rounds: number; // 0 = endless
}

export interface HotbarSlotConfig {
  readonly swordSlot: number; // 1..9
  readonly pearlSlot: number; // 1..9
  readonly blocksSlot: number; // 1..9
}

/**
 * Fully serializable, data-driven configuration for [07] pearl-trainer.
 */
export interface PearlTrainerConfig {
  readonly mode: PearlTrainerMode;
  readonly runMode: PearlRunMode;
  readonly showArcPreview: boolean;
  readonly showPostThrowTrail: boolean;
  readonly disableRandomSpread: boolean;
  readonly hotbar: HotbarSlotConfig;
  readonly progressive: ProgressivePlatformsConfig;
  readonly voidClutch: VoidClutchConfig;
  readonly obstacleArc: ObstacleArcConfig;
}

export interface ThrowDiagnosis {
  readonly outcome: PearlThrowOutcome;
  readonly headline: string;
  readonly detail: string;
  readonly telemetryLine: string;
  readonly throwPitchDeg: number;
  readonly throwYawDeg: number;
  readonly flightTimeSec: number;
  readonly missDistanceBlocks: number;
  readonly reactionMs: number;
  readonly switchToThrowMs: number | null;
  readonly blocksPlaced: number;
  readonly impactFace: BlockFace | null;
}

export interface ThrowRecord {
  readonly attemptIndex: number;
  readonly level: number;
  readonly outcome: PearlThrowOutcome;
  readonly headline: string;
  readonly telemetryLine: string;
  readonly missDistanceBlocks: number;
  readonly reactionMs: number;
  readonly switchToThrowMs: number | null;
  readonly flightTimeSec: number;
  readonly throwPitchDeg: number;
  readonly blocksPlaced: number;
  readonly timestampMs: number;
}

export interface PostThrowTrail {
  readonly points: readonly Vec3[];
  readonly impactPos: Vec3 | null;
  readonly outcome: PearlThrowOutcome;
  readonly expiresAtMs: number;
}

export interface PearlTrainerSummary {
  readonly mode: PearlTrainerMode;
  readonly runMode: PearlRunMode;
  readonly arcPreviewUsed: boolean;
  readonly score: number;
  readonly practiceScore: number;
  readonly durationMs: number;
  readonly reachedLevel: number;
  readonly maxLevels: number;
  readonly totalAttempts: number;
  readonly successes: number;
  readonly successRatePercent: number;
  readonly cleanLandings: number;
  readonly sideWallHits: number;
  readonly blockClutchSaves: number;
  readonly misses: number;
  readonly bestStreak: number;
  readonly avgReactionMs: number | null;
  readonly avgSwitchToThrowMs: number | null;
  readonly avgMissDeviationBlocks: number | null;
  readonly throws: readonly ThrowRecord[];
  readonly savedSession: SessionResult | null;
}

export interface PearlTrainerSnapshot {
  readonly phase: PearlTrainerPhase;
  readonly pointerLocked: boolean;
  readonly pointerLockError: string | null;
  readonly config: PearlTrainerConfig;
  readonly effectiveArcPreview: boolean;
  readonly arcPreviewUsedInRun: boolean;

  readonly level: number;
  readonly maxLevels: number;
  readonly roundIndex: number;
  readonly totalRounds: number | null;
  readonly levelLivesRemaining: number | null;

  readonly platformSizeLabel: string;
  readonly targetDistanceBlocks: number;
  readonly targetElevationDelta: number;

  readonly activeSlot: number; // 1..9
  readonly activeRole: HotbarRole;
  readonly switchRequiredPending: boolean;
  readonly clutchWindowActive: boolean;
  readonly blocksPlacedInAttempt: number;
  readonly pearlInFlight: boolean;

  readonly flickTimerRemainingMs: number | null;
  readonly flickTimerTotalMs: number | null;

  readonly elapsedMs: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly cleanLandings: number;
  readonly sideWallHits: number;
  readonly blockClutchSaves: number;
  readonly misses: number;
  readonly totalAttempts: number;
  readonly successRatePercent: number;

  readonly lastDiagnosis: ThrowDiagnosis | null;
  readonly statusBanner: string | null;
  readonly canReplayLastFail: boolean;
  readonly lastFailReason: string | null;
  readonly replay: ReplayPlaybackState | null;
  readonly summary: PearlTrainerSummary | null;
}
