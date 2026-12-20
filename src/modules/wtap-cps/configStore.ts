import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CpsButtonChoice,
  CpsDurationSec,
  WtapCpsConfig,
  WtapCpsTab,
} from './types';

export const WTAP_CPS_STORAGE_KEY = 'mc-trainer:wtap-cps:v1';

export const DEFAULT_WTAP_CPS_CONFIG: WtapCpsConfig = {
  activeTab: 'combat-3d',
  cpsDurationSec: 10,
  cpsButton: 'attack',
  cpsMovingTarget: false,
};

const VALID_TABS = new Set<WtapCpsTab>(['combat-3d', 'cps-stability']);
const VALID_DURATIONS = new Set<CpsDurationSec>([5, 10, 15, 30, 0]);
const VALID_BUTTONS = new Set<CpsButtonChoice>(['attack', 'useItem']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeConfig(raw: unknown): WtapCpsConfig {
  if (!isRecord(raw)) {
    return { ...DEFAULT_WTAP_CPS_CONFIG };
  }

  return {
    activeTab:
      typeof raw.activeTab === 'string' && VALID_TABS.has(raw.activeTab as WtapCpsTab)
        ? (raw.activeTab as WtapCpsTab)
        : DEFAULT_WTAP_CPS_CONFIG.activeTab,
    cpsDurationSec:
      typeof raw.cpsDurationSec === 'number' &&
      VALID_DURATIONS.has(raw.cpsDurationSec as CpsDurationSec)
        ? (raw.cpsDurationSec as CpsDurationSec)
        : DEFAULT_WTAP_CPS_CONFIG.cpsDurationSec,
    cpsButton:
      typeof raw.cpsButton === 'string' && VALID_BUTTONS.has(raw.cpsButton as CpsButtonChoice)
        ? (raw.cpsButton as CpsButtonChoice)
        : DEFAULT_WTAP_CPS_CONFIG.cpsButton,
    cpsMovingTarget:
      typeof raw.cpsMovingTarget === 'boolean'
        ? raw.cpsMovingTarget
        : DEFAULT_WTAP_CPS_CONFIG.cpsMovingTarget,
  };
}

export interface WtapCpsConfigStoreState {
  config: WtapCpsConfig;
  updateConfig: (partial: Partial<WtapCpsConfig>) => void;
  resetConfig: () => void;
}

export const useWtapCpsConfigStore = create<WtapCpsConfigStoreState>()(
  persist(
    (set) => ({
      config: { ...DEFAULT_WTAP_CPS_CONFIG },
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
          }),
        })),
      resetConfig: () => set({ config: { ...DEFAULT_WTAP_CPS_CONFIG } }),
    }),
    {
      name: WTAP_CPS_STORAGE_KEY,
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
