import type { SessionResult } from '../../core/types';

export type BridgeMode = 'ninja' | 'breezily' | 'calibrate';

export type BridgeRunLength = 'blocks-20' | 'blocks-40' | 'blocks-60' | 'sudden-death';

export type BridgeStrafeSide = 'right' | 'left';

export type BridgePhase = 'idle' | 'countdown' | 'running' | 'finished';

export type BridgeErrorReason =
  | 'KLICK_NACH_UNSNEAK'
  | 'SNEAK_ZU_FRUEH'
  | 'SNEAK_ZU_SPAET'
  | 'DOPPELKLICK'
  | 'MOVEMENT_LOSGELASSEN'
  | 'STRAFE_AUSGELASSEN';

export type BlockQuality = 'clean' | 'tight' | 'error';

export interface BridgeRhythmConfig {
  mode: BridgeMode;
  blocksPerSecond: number;
  toleranceMs: number;
  runLength: BridgeRunLength;
  strafeSide: BridgeStrafeSide;
  requireMovementHold: boolean;
  metronomeEnabled: boolean;
}

export interface BridgeBlockRecord {
  index: number;
  timestampPerf: number;
  deltaMs: number;
  quality: BlockQuality;
  shortLabel: string;
  errorReason: BridgeErrorReason | null;
  sneakDurationMs: number | null;
  sneakOverlapMs: number | null;
}

export interface BridgeErrorBreakdownEntry {
  reason: BridgeErrorReason;
  label: string;
  count: number;
}

export interface CalibrationResult {
  cyclesCount: number;
  medianIntervalMs: number;
  measuredBlocksPerSecond: number;
  medianSneakDurationMs: number | null;
  medianOverlapMs: number | null;
  recommendedBlocksPerSecond: number;
  recommendedToleranceMs: number;
}

export interface BridgeSummary {
  mode: BridgeMode;
  score: number;
  durationMs: number;
  totalBlocks: number;
  cleanBlocks: number;
  tightBlocks: number;
  errorBlocks: number;
  accuracyPercent: number;
  avgAbsDeltaMs: number | null;
  avgSignedDeltaMs: number | null;
  avgSneakDurationMs: number | null;
  bestStreak: number;
  errorBreakdown: BridgeErrorBreakdownEntry[];
  blocks: BridgeBlockRecord[];
  calibration: CalibrationResult | null;
  savedSession: SessionResult | null;
}

export interface BridgeRhythmSnapshot {
  phase: BridgePhase;
  countdownValue: number;
  mode: BridgeMode;
  runLength: BridgeRunLength;
  targetBlocks: number | null;
  blockIntervalMs: number;
  toleranceMs: number;
  blocksCompleted: number;
  calibrationTarget: number;
  cleanCount: number;
  tightCount: number;
  errorCount: number;
  streak: number;
  bestStreak: number;
  liveAccuracyPercent: number;
  beatPhase: number;
  lastDeltaMs: number | null;
  lastSneakDurationMs: number | null;
  lastBlock: BridgeBlockRecord | null;
  recentBlocks: BridgeBlockRecord[];
  sneakHeld: boolean;
  movementHeld: boolean;
  backHeld: boolean;
  leftHeld: boolean;
  rightHeld: boolean;
  lastStrafeKey: 'left' | 'right' | null;
  summary: BridgeSummary | null;
}
