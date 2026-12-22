import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import type {
  CpsButtonChoice,
  CpsDurationSec,
  CpsConfig,
} from './types';

export const CPS_STORAGE_KEY = 'mc-trainer:wtap-cps:v1';

export const DEFAULT_CPS_CONFIG: CpsConfig = {
  cpsDurationSec: 0,
  cpsButton: 'attack',
  cpsMovingTarget: false,
};

const VALID_DURATIONS = new Set<CpsDurationSec>([5, 10, 15, 30, 0]);
const VALID_BUTTONS = new Set<CpsButtonChoice>(['attack', 'useItem']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeConfig(raw: unknown): CpsConfig {
  if (!isRecord(raw)) {
    return { ...DEFAULT_CPS_CONFIG };
  }

  return {
    cpsDurationSec:
      typeof raw.cpsDurationSec === 'number' &&
      VALID_DURATIONS.has(raw.cpsDurationSec as CpsDurationSec)
        ? (raw.cpsDurationSec as CpsDurationSec)
        : DEFAULT_CPS_CONFIG.cpsDurationSec,
    cpsButton:
      typeof raw.cpsButton === 'string' && VALID_BUTTONS.has(raw.cpsButton as CpsButtonChoice)
        ? (raw.cpsButton as CpsButtonChoice)
        : DEFAULT_CPS_CONFIG.cpsButton,
    cpsMovingTarget:
      typeof raw.cpsMovingTarget === 'boolean'
        ? raw.cpsMovingTarget
        : DEFAULT_CPS_CONFIG.cpsMovingTarget,
  };
}

export interface CpsConfigStoreState {
  config: CpsConfig;
  updateConfig: (partial: Partial<CpsConfig>) => void;
  resetConfig: () => void;
}

export const useCpsConfigStore = create<CpsConfigStoreState>()(
  persist(
    (set) => ({
      config: { ...DEFAULT_CPS_CONFIG },
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
          }),
        })),
      resetConfig: () => set({ config: { ...DEFAULT_CPS_CONFIG } }),
    }),
    {
      name: CPS_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizeConfig(migrateLimits('cps-drift', raw)) }),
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
