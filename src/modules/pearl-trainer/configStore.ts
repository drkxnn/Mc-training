import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import type {
  FlickTimerSec,
  HotbarSlotConfig,
  ObstacleArcConfig,
  ObstacleType,
  PearlRunMode,
  PearlTrainerConfig,
  PearlTrainerMode,
  PlatformSize,
  ProgressiveLevelSpec,
  ProgressivePlatformsConfig,
  VoidClutchConfig,
  VoidClutchEntryMode,
  VoidClutchStructure,
} from './types';

export const PEARL_TRAINER_STORAGE_KEY = 'mc-trainer:pearl-trainer:v1';

/**
 * Escalating level table for Mode 1 (progressive-platforms):
 * shrinks 5x5 -> 3x3 -> 2x2 -> 1x1, varies distance (12 to ~55 blocks),
 * and varies uphill (+) and downhill (-) elevation deltas.
 * All levels are additionally validated at runtime via predictEnderPearlTrajectory.
 */
export const DEFAULT_PROGRESSIVE_LEVELS: readonly ProgressiveLevelSpec[] = [
  { level: 1, label: 'Aufwärmen (Ebene)', platformSize: 5, distanceBlocks: 14, elevationDelta: 0, lateralOffset: 0 },
  { level: 2, label: 'Leicht bergauf', platformSize: 5, distanceBlocks: 19, elevationDelta: 2, lateralOffset: 2 },
  { level: 3, label: 'Leicht bergab', platformSize: 5, distanceBlocks: 25, elevationDelta: -3, lateralOffset: -3 },
  { level: 4, label: 'Kompakt 3×3', platformSize: 3, distanceBlocks: 21, elevationDelta: 0, lateralOffset: 3 },
  { level: 5, label: 'Highground 3×3', platformSize: 3, distanceBlocks: 28, elevationDelta: 4, lateralOffset: -4 },
  { level: 6, label: 'Drop-Pearl 3×3', platformSize: 3, distanceBlocks: 35, elevationDelta: -5, lateralOffset: 4 },
  { level: 7, label: 'Präzision 2×2', platformSize: 2, distanceBlocks: 27, elevationDelta: 2, lateralOffset: -3 },
  { level: 8, label: 'Weit bergab 2×2', platformSize: 2, distanceBlocks: 38, elevationDelta: -4, lateralOffset: 5 },
  { level: 9, label: 'Weit bergauf 2×2', platformSize: 2, distanceBlocks: 44, elevationDelta: 3, lateralOffset: -5 },
  { level: 10, label: '1×1 Sniper', platformSize: 1, distanceBlocks: 31, elevationDelta: 0, lateralOffset: 3 },
  { level: 11, label: '1×1 Long-Drop', platformSize: 1, distanceBlocks: 45, elevationDelta: -6, lateralOffset: -4 },
  { level: 12, label: '1×1 Max-Range', platformSize: 1, distanceBlocks: 54, elevationDelta: -5, lateralOffset: 0 },
];

export const DEFAULT_PEARL_TRAINER_CONFIG: PearlTrainerConfig = {
  mode: 'progressive-platforms',
  runMode: 'score',
  showArcPreview: false,
  showPostThrowTrail: true,
  disableRandomSpread: true,
  hotbar: {
    swordSlot: 1,
    pearlSlot: 2,
    blocksSlot: 3,
  },
  progressive: {
    startLevel: 1,
    maxLevels: DEFAULT_PROGRESSIVE_LEVELS.length,
    livesPerLevel: 0,
    randomizeLateral: true,
    endless: true,
    levels: DEFAULT_PROGRESSIVE_LEVELS,
  },
  voidClutch: {
    entryMode: 'knockback-bridge',
    targetStructure: 'island',
    bridgeHeightOffset: 0,
    blockClutchEnabled: true,
    knockbackHorizontal: 0.68,
    knockbackVertical: 0.36,
    startFacingAway: true,
    freefallDropOffset: 3,
    rounds: 0,
  },
  obstacleArc: {
    obstacleType: 'wall',
    wallHeight: 7,
    wallDistanceRatio: 0.5,
    targetDistance: 28,
    targetElevation: 0,
    targetSize: 3,
    flickTimerSec: 2.5,
    requireHotbarSwitch: true,
    rounds: 0,
  },
};

const VALID_MODES = new Set<PearlTrainerMode>(['progressive-platforms', 'void-clutch', 'obstacle-arc']);
const VALID_RUN_MODES = new Set<PearlRunMode>(['score', 'practice']);
const VALID_ENTRY_MODES = new Set<VoidClutchEntryMode>(['knockback-bridge', 'freefall']);
const VALID_STRUCTURES = new Set<VoidClutchStructure>(['island', 'bridge']);
const VALID_OBSTACLES = new Set<ObstacleType>(['wall', 'elevated-bridge']);
const VALID_FLICK_TIMERS = new Set<FlickTimerSec>([0, 1.5, 2.5, 4]);
const VALID_SIZES = new Set<PlatformSize>([1, 2, 3, 5]);

function clampNum(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(raw: unknown, fallback: number, min: number, max: number, round = false): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const c = clampNum(raw, min, max);
  return round ? Math.round(c) : Math.round(c * 100) / 100;
}

function sanitizeHotbar(raw: unknown): HotbarSlotConfig {
  const d = DEFAULT_PEARL_TRAINER_CONFIG.hotbar;
  if (!isRecord(raw)) return { ...d };
  const swordSlot = num(raw.swordSlot, d.swordSlot, 1, 9, true);
  let pearlSlot = num(raw.pearlSlot, d.pearlSlot, 1, 9, true);
  let blocksSlot = num(raw.blocksSlot, d.blocksSlot, 1, 9, true);
  if (pearlSlot === swordSlot) pearlSlot = (swordSlot % 9) + 1;
  while (blocksSlot === swordSlot || blocksSlot === pearlSlot) {
    blocksSlot = (blocksSlot % 9) + 1;
  }
  return { swordSlot, pearlSlot, blocksSlot };
}

function sanitizeProgressive(raw: unknown): ProgressivePlatformsConfig {
  const d = DEFAULT_PEARL_TRAINER_CONFIG.progressive;
  if (!isRecord(raw)) return { ...d, levels: DEFAULT_PROGRESSIVE_LEVELS };
  const maxLevels = num(raw.maxLevels, d.maxLevels, 3, DEFAULT_PROGRESSIVE_LEVELS.length, true);
  const startLevel = num(raw.startLevel, d.startLevel, 1, maxLevels, true);
  return {
    startLevel,
    maxLevels,
    livesPerLevel: num(raw.livesPerLevel, d.livesPerLevel, 0, 10, true),
    randomizeLateral:
      typeof raw.randomizeLateral === 'boolean' ? raw.randomizeLateral : d.randomizeLateral,
    endless: typeof raw.endless === 'boolean' ? raw.endless : d.endless,
    levels: DEFAULT_PROGRESSIVE_LEVELS,
  };
}

function sanitizeVoidClutch(raw: unknown): VoidClutchConfig {
  const d = DEFAULT_PEARL_TRAINER_CONFIG.voidClutch;
  if (!isRecord(raw)) return { ...d };
  return {
    entryMode:
      typeof raw.entryMode === 'string' && VALID_ENTRY_MODES.has(raw.entryMode as VoidClutchEntryMode)
        ? (raw.entryMode as VoidClutchEntryMode)
        : d.entryMode,
    targetStructure:
      typeof raw.targetStructure === 'string' &&
      VALID_STRUCTURES.has(raw.targetStructure as VoidClutchStructure)
        ? (raw.targetStructure as VoidClutchStructure)
        : d.targetStructure,
    bridgeHeightOffset: num(raw.bridgeHeightOffset, d.bridgeHeightOffset, -10, 15, true),
    blockClutchEnabled:
      typeof raw.blockClutchEnabled === 'boolean' ? raw.blockClutchEnabled : d.blockClutchEnabled,
    knockbackHorizontal: num(raw.knockbackHorizontal, d.knockbackHorizontal, 0.4, 1.1),
    knockbackVertical: num(raw.knockbackVertical, d.knockbackVertical, 0.2, 0.55),
    startFacingAway:
      typeof raw.startFacingAway === 'boolean' ? raw.startFacingAway : d.startFacingAway,
    freefallDropOffset: num(raw.freefallDropOffset, d.freefallDropOffset, 1, 7, true),
    rounds: num(raw.rounds, d.rounds, 0, 30, true),
  };
}

function sanitizeObstacleArc(raw: unknown): ObstacleArcConfig {
  const d = DEFAULT_PEARL_TRAINER_CONFIG.obstacleArc;
  if (!isRecord(raw)) return { ...d };
  return {
    obstacleType:
      typeof raw.obstacleType === 'string' && VALID_OBSTACLES.has(raw.obstacleType as ObstacleType)
        ? (raw.obstacleType as ObstacleType)
        : d.obstacleType,
    wallHeight: num(raw.wallHeight, d.wallHeight, 4, 12, true),
    wallDistanceRatio: num(raw.wallDistanceRatio, d.wallDistanceRatio, 0.35, 0.65),
    targetDistance: num(raw.targetDistance, d.targetDistance, 16, 44, true),
    targetElevation: num(raw.targetElevation, d.targetElevation, -5, 5, true),
    targetSize:
      typeof raw.targetSize === 'number' && VALID_SIZES.has(raw.targetSize as PlatformSize)
        ? (raw.targetSize as PlatformSize)
        : d.targetSize,
    flickTimerSec:
      typeof raw.flickTimerSec === 'number' &&
      VALID_FLICK_TIMERS.has(raw.flickTimerSec as FlickTimerSec)
        ? (raw.flickTimerSec as FlickTimerSec)
        : d.flickTimerSec,
    requireHotbarSwitch:
      typeof raw.requireHotbarSwitch === 'boolean' ? raw.requireHotbarSwitch : d.requireHotbarSwitch,
    rounds: num(raw.rounds, d.rounds, 0, 30, true),
  };
}

export function sanitizePearlTrainerConfig(raw: unknown): PearlTrainerConfig {
  const d = DEFAULT_PEARL_TRAINER_CONFIG;
  if (!isRecord(raw)) return cloneDefaultConfig();

  const runMode: PearlRunMode =
    typeof raw.runMode === 'string' && VALID_RUN_MODES.has(raw.runMode as PearlRunMode)
      ? (raw.runMode as PearlRunMode)
      : d.runMode;

  return {
    mode:
      typeof raw.mode === 'string' && VALID_MODES.has(raw.mode as PearlTrainerMode)
        ? (raw.mode as PearlTrainerMode)
        : d.mode,
    runMode,
    // Arc preview can only be active in practice mode; forced off in score mode.
    showArcPreview:
      runMode === 'practice' && typeof raw.showArcPreview === 'boolean'
        ? raw.showArcPreview
        : false,
    showPostThrowTrail:
      typeof raw.showPostThrowTrail === 'boolean' ? raw.showPostThrowTrail : d.showPostThrowTrail,
    disableRandomSpread:
      typeof raw.disableRandomSpread === 'boolean'
        ? raw.disableRandomSpread
        : d.disableRandomSpread,
    hotbar: sanitizeHotbar(raw.hotbar),
    progressive: sanitizeProgressive(raw.progressive),
    voidClutch: sanitizeVoidClutch(raw.voidClutch),
    obstacleArc: sanitizeObstacleArc(raw.obstacleArc),
  };
}

function cloneDefaultConfig(): PearlTrainerConfig {
  return {
    ...DEFAULT_PEARL_TRAINER_CONFIG,
    hotbar: { ...DEFAULT_PEARL_TRAINER_CONFIG.hotbar },
    progressive: { ...DEFAULT_PEARL_TRAINER_CONFIG.progressive },
    voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch },
    obstacleArc: { ...DEFAULT_PEARL_TRAINER_CONFIG.obstacleArc },
  };
}

export interface PearlTrainerConfigStoreState {
  config: PearlTrainerConfig;
  updateConfig: (partial: Partial<PearlTrainerConfig>) => void;
  updateHotbar: (partial: Partial<HotbarSlotConfig>) => void;
  updateProgressive: (partial: Partial<ProgressivePlatformsConfig>) => void;
  updateVoidClutch: (partial: Partial<VoidClutchConfig>) => void;
  updateObstacleArc: (partial: Partial<ObstacleArcConfig>) => void;
  resetConfig: () => void;
}

export const usePearlTrainerConfigStore = create<PearlTrainerConfigStoreState>()(
  persist(
    (set) => ({
      config: cloneDefaultConfig(),
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizePearlTrainerConfig({
            ...state.config,
            ...partial,
          }),
        })),
      updateHotbar: (partial) =>
        set((state) => ({
          config: sanitizePearlTrainerConfig({
            ...state.config,
            hotbar: { ...state.config.hotbar, ...partial },
          }),
        })),
      updateProgressive: (partial) =>
        set((state) => ({
          config: sanitizePearlTrainerConfig({
            ...state.config,
            progressive: { ...state.config.progressive, ...partial },
          }),
        })),
      updateVoidClutch: (partial) =>
        set((state) => ({
          config: sanitizePearlTrainerConfig({
            ...state.config,
            voidClutch: { ...state.config.voidClutch, ...partial },
          }),
        })),
      updateObstacleArc: (partial) =>
        set((state) => ({
          config: sanitizePearlTrainerConfig({
            ...state.config,
            obstacleArc: { ...state.config.obstacleArc, ...partial },
          }),
        })),
      resetConfig: () => set({ config: cloneDefaultConfig() }),
    }),
    {
      name: PEARL_TRAINER_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizePearlTrainerConfig(migrateLimits('pearl-trainer', raw)) }),
      partialize: (state) => ({ config: state.config }),
      merge: (persisted, current) => {
        const raw = isRecord(persisted) ? persisted : {};
        return {
          ...current,
          config: sanitizePearlTrainerConfig(raw.config),
        };
      },
    },
  ),
);
