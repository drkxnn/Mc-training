import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  BridgeMode,
  BridgeRhythmConfig,
  BridgeRunLength,
  BridgeStrafeSide,
} from './types';

export const BRIDGE_RHYTHM_STORAGE_KEY = 'mc-trainer:bridge-rhythm:v1';

export const DEFAULT_BRIDGE_RHYTHM_CONFIG: BridgeRhythmConfig = {
  mode: 'ninja',
  blocksPerSecond: 4.0,
  toleranceMs: 25,
  runLength: 'blocks-20',
  strafeSide: 'right',
  requireMovementHold: true,
  metronomeEnabled: true,
};

const VALID_MODES = new Set<BridgeMode>(['ninja', 'breezily', 'calibrate']);
const VALID_RUN_LENGTHS = new Set<BridgeRunLength>([
  'blocks-20',
  'blocks-40',
  'blocks-60',
  'sudden-death',
]);
const VALID_SIDES = new Set<BridgeStrafeSide>(['right', 'left']);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeConfig(raw: unknown): BridgeRhythmConfig {
  if (!isRecord(raw)) {
    return { ...DEFAULT_BRIDGE_RHYTHM_CONFIG };
  }

  return {
    mode:
      typeof raw.mode === 'string' && VALID_MODES.has(raw.mode as BridgeMode)
        ? (raw.mode as BridgeMode)
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.mode,
    blocksPerSecond:
      typeof raw.blocksPerSecond === 'number' && Number.isFinite(raw.blocksPerSecond)
        ? round1(clamp(raw.blocksPerSecond, 3.0, 6.5))
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.blocksPerSecond,
    toleranceMs:
      typeof raw.toleranceMs === 'number' && Number.isFinite(raw.toleranceMs)
        ? Math.round(clamp(raw.toleranceMs, 10, 50))
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.toleranceMs,
    runLength:
      typeof raw.runLength === 'string' && VALID_RUN_LENGTHS.has(raw.runLength as BridgeRunLength)
        ? (raw.runLength as BridgeRunLength)
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.runLength,
    strafeSide:
      typeof raw.strafeSide === 'string' && VALID_SIDES.has(raw.strafeSide as BridgeStrafeSide)
        ? (raw.strafeSide as BridgeStrafeSide)
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.strafeSide,
    requireMovementHold:
      typeof raw.requireMovementHold === 'boolean'
        ? raw.requireMovementHold
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.requireMovementHold,
    metronomeEnabled:
      typeof raw.metronomeEnabled === 'boolean'
        ? raw.metronomeEnabled
        : DEFAULT_BRIDGE_RHYTHM_CONFIG.metronomeEnabled,
  };
}

export interface BridgeRhythmConfigStoreState {
  config: BridgeRhythmConfig;
  updateConfig: (partial: Partial<BridgeRhythmConfig>) => void;
  resetConfig: () => void;
}

export const useBridgeRhythmConfigStore = create<BridgeRhythmConfigStoreState>()(
  persist(
    (set) => ({
      config: { ...DEFAULT_BRIDGE_RHYTHM_CONFIG },
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
          }),
        })),
      resetConfig: () =>
        set({
          config: { ...DEFAULT_BRIDGE_RHYTHM_CONFIG },
        }),
    }),
    {
      name: BRIDGE_RHYTHM_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ config: state.config }),
      merge: (persisted, current) => {
        const raw = isRecord(persisted) ? persisted : {};
        return {
          ...current,
          config: sanitizeConfig(raw.config),
        };
      },
    },
  ),
);
