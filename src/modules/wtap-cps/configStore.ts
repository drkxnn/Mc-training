import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CpsButtonChoice,
  CpsDurationSec,
  HitTriggerMode,
  ResetTechnique,
  WtapCpsConfig,
  WtapCpsTab,
} from './types';

export const WTAP_CPS_STORAGE_KEY = 'mc-trainer:wtap-cps:v1';

export const DEFAULT_WTAP_CPS_CONFIG: WtapCpsConfig = {
  activeTab: 'sprint-reset',
  technique: 'wtap',
  hitTriggerMode: 'click-hit',
  hitIntervalMs: 500,
  jitterEnabled: false,
  resetDelayMinMs: 30,
  resetDelayMaxMs: 110,
  resetHoldMinMs: 35,
  resetHoldMaxMs: 140,
  targetCycles: 25,
  cpsDurationSec: 10,
  cpsButton: 'attack',
  cpsMovingTarget: false,
};

const VALID_TABS = new Set<WtapCpsTab>(['sprint-reset', 'cps-stability']);
const VALID_TECHNIQUES = new Set<ResetTechnique>(['wtap', 'stap']);
const VALID_TRIGGERS = new Set<HitTriggerMode>(['click-hit', 'auto-hit']);
const VALID_DURATIONS = new Set<CpsDurationSec>([5, 10, 15, 30]);
const VALID_BUTTONS = new Set<CpsButtonChoice>(['attack', 'useItem']);
const VALID_CYCLES = new Set<number>([15, 25, 40]);

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeConfig(raw: unknown): WtapCpsConfig {
  if (!isRecord(raw)) {
    return { ...DEFAULT_WTAP_CPS_CONFIG };
  }

  const delayMin =
    typeof raw.resetDelayMinMs === 'number' && Number.isFinite(raw.resetDelayMinMs)
      ? Math.round(clamp(raw.resetDelayMinMs, 5, 150))
      : DEFAULT_WTAP_CPS_CONFIG.resetDelayMinMs;
  const delayMaxRaw =
    typeof raw.resetDelayMaxMs === 'number' && Number.isFinite(raw.resetDelayMaxMs)
      ? Math.round(clamp(raw.resetDelayMaxMs, 40, 260))
      : DEFAULT_WTAP_CPS_CONFIG.resetDelayMaxMs;

  const holdMin =
    typeof raw.resetHoldMinMs === 'number' && Number.isFinite(raw.resetHoldMinMs)
      ? Math.round(clamp(raw.resetHoldMinMs, 15, 120))
      : DEFAULT_WTAP_CPS_CONFIG.resetHoldMinMs;
  const holdMaxRaw =
    typeof raw.resetHoldMaxMs === 'number' && Number.isFinite(raw.resetHoldMaxMs)
      ? Math.round(clamp(raw.resetHoldMaxMs, 50, 300))
      : DEFAULT_WTAP_CPS_CONFIG.resetHoldMaxMs;

  return {
    activeTab:
      typeof raw.activeTab === 'string' && VALID_TABS.has(raw.activeTab as WtapCpsTab)
        ? (raw.activeTab as WtapCpsTab)
        : DEFAULT_WTAP_CPS_CONFIG.activeTab,
    technique:
      typeof raw.technique === 'string' && VALID_TECHNIQUES.has(raw.technique as ResetTechnique)
        ? (raw.technique as ResetTechnique)
        : DEFAULT_WTAP_CPS_CONFIG.technique,
    hitTriggerMode:
      typeof raw.hitTriggerMode === 'string' &&
      VALID_TRIGGERS.has(raw.hitTriggerMode as HitTriggerMode)
        ? (raw.hitTriggerMode as HitTriggerMode)
        : DEFAULT_WTAP_CPS_CONFIG.hitTriggerMode,
    hitIntervalMs:
      typeof raw.hitIntervalMs === 'number' && Number.isFinite(raw.hitIntervalMs)
        ? Math.round(clamp(raw.hitIntervalMs, 450, 550))
        : DEFAULT_WTAP_CPS_CONFIG.hitIntervalMs,
    jitterEnabled:
      typeof raw.jitterEnabled === 'boolean'
        ? raw.jitterEnabled
        : DEFAULT_WTAP_CPS_CONFIG.jitterEnabled,
    resetDelayMinMs: delayMin,
    resetDelayMaxMs: Math.max(delayMin + 20, delayMaxRaw),
    resetHoldMinMs: holdMin,
    resetHoldMaxMs: Math.max(holdMin + 25, holdMaxRaw),
    targetCycles:
      typeof raw.targetCycles === 'number' && VALID_CYCLES.has(raw.targetCycles)
        ? (raw.targetCycles as 15 | 25 | 40)
        : DEFAULT_WTAP_CPS_CONFIG.targetCycles,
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
