import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import type { AimRunDurationSec, AimTrackingConfig, StrafeProfile } from './types';

export const AIM_TRACKING_STORAGE_KEY = 'mc-trainer:aim-tracking:v1';

export const DEFAULT_AIM_TRACKING_CONFIG: AimTrackingConfig = {
  strafeProfile: 'long-strafes',
  durationSec: 0,
  clickTracking: true,
  autoSprint: true,
  enemyKnockback: false,
};

const VALID_PROFILES = new Set<StrafeProfile>(['long-strafes', 'fast-strafes', 'combo-circle']);
const VALID_DURATIONS = new Set<AimRunDurationSec>([20, 30, 60, 0]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeConfig(raw: unknown): AimTrackingConfig {
  if (!isRecord(raw)) {
    return { ...DEFAULT_AIM_TRACKING_CONFIG };
  }
  return {
    strafeProfile:
      typeof raw.strafeProfile === 'string' &&
      VALID_PROFILES.has(raw.strafeProfile as StrafeProfile)
        ? (raw.strafeProfile as StrafeProfile)
        : DEFAULT_AIM_TRACKING_CONFIG.strafeProfile,
    durationSec:
      typeof raw.durationSec === 'number' &&
      VALID_DURATIONS.has(raw.durationSec as AimRunDurationSec)
        ? (raw.durationSec as AimRunDurationSec)
        : DEFAULT_AIM_TRACKING_CONFIG.durationSec,
    clickTracking:
      typeof raw.clickTracking === 'boolean'
        ? raw.clickTracking
        : DEFAULT_AIM_TRACKING_CONFIG.clickTracking,
    autoSprint:
      typeof raw.autoSprint === 'boolean'
        ? raw.autoSprint
        : DEFAULT_AIM_TRACKING_CONFIG.autoSprint,
    enemyKnockback:
      typeof raw.enemyKnockback === 'boolean'
        ? raw.enemyKnockback
        : DEFAULT_AIM_TRACKING_CONFIG.enemyKnockback,
  };
}

export interface AimTrackingConfigStoreState {
  config: AimTrackingConfig;
  updateConfig: (partial: Partial<AimTrackingConfig>) => void;
  resetConfig: () => void;
}

export const useAimTrackingConfigStore = create<AimTrackingConfigStoreState>()(
  persist(
    (set) => ({
      config: { ...DEFAULT_AIM_TRACKING_CONFIG },
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
          }),
        })),
      resetConfig: () => set({ config: { ...DEFAULT_AIM_TRACKING_CONFIG } }),
    }),
    {
      name: AIM_TRACKING_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizeConfig(migrateLimits('aim-tracking', raw)) }),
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
