import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import type {
  BedWarsSlotRole,
  ErrorMode,
  HotbarAction,
  HotbarSlotConfig,
  HotbarSlotNumber,
  HotkeyDrillConfig,
  HotkeyDrillMode,
  RunLengthPreset,
} from './types';

export const HOTKEY_DRILL_STORAGE_KEY = 'mc-trainer:hotkey-drill:v1';

export const SLOT_ROLE_OPTIONS: readonly { role: BedWarsSlotRole; label: string }[] = [
  { role: 'sword', label: 'Schwert' },
  { role: 'blocks', label: 'Blöcke' },
  { role: 'pickaxe', label: 'Pickaxe' },
  { role: 'axe', label: 'Axe' },
  { role: 'shears', label: 'Shears' },
  { role: 'projectile', label: 'Fireball/Rod' },
  { role: 'gapple', label: 'Gapple' },
  { role: 'utility', label: 'Pearl/Water' },
  { role: 'extra', label: 'Leer/Extra' },
];

export const DEFAULT_HOTBAR_SLOTS: readonly HotbarSlotConfig[] = [
  { slot: 1, action: 'hotbar1', name: 'Schwert', role: 'sword', enabled: true },
  { slot: 2, action: 'hotbar2', name: 'Blöcke', role: 'blocks', enabled: true },
  { slot: 3, action: 'hotbar3', name: 'Pickaxe', role: 'pickaxe', enabled: true },
  { slot: 4, action: 'hotbar4', name: 'Axe', role: 'axe', enabled: true },
  { slot: 5, action: 'hotbar5', name: 'Shears', role: 'shears', enabled: true },
  { slot: 6, action: 'hotbar6', name: 'Fireball/Rod', role: 'projectile', enabled: true },
  { slot: 7, action: 'hotbar7', name: 'Gapple', role: 'gapple', enabled: true },
  { slot: 8, action: 'hotbar8', name: 'Pearl/Water', role: 'utility', enabled: true },
  { slot: 9, action: 'hotbar9', name: 'Leer/Extra', role: 'extra', enabled: false },
];

export const DEFAULT_HOTKEY_DRILL_CONFIG: HotkeyDrillConfig = {
  slots: DEFAULT_HOTBAR_SLOTS.map((s) => ({ ...s })),
  mode: 'single',
  runLength: 'endless',
  errorMode: 'must-correct',
  weaknessFocus: false,
  sneakHoldRequired: false,
  showSlotHint: true,
};

const VALID_ROLES = new Set<BedWarsSlotRole>(SLOT_ROLE_OPTIONS.map((r) => r.role));
const VALID_MODES = new Set<HotkeyDrillMode>(['single', 'combo']);
const VALID_RUN_LENGTHS = new Set<RunLengthPreset>([
  'prompts-20',
  'prompts-40',
  'prompts-60',
  'time-30',
  'time-60',
  'endless',
]);
const VALID_ERROR_MODES = new Set<ErrorMode>(['must-correct', 'advance']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function slotNumberToAction(slot: HotbarSlotNumber): HotbarAction {
  return `hotbar${slot}` as HotbarAction;
}

export function actionToSlotNumber(action: string | null): HotbarSlotNumber | null {
  if (!action || !action.startsWith('hotbar')) return null;
  const num = Number(action.slice(6));
  if (Number.isInteger(num) && num >= 1 && num <= 9) {
    return num as HotbarSlotNumber;
  }
  return null;
}

export function sanitizeSlots(raw: unknown): HotbarSlotConfig[] {
  const defaults = DEFAULT_HOTBAR_SLOTS.map((s) => ({ ...s }));
  if (!Array.isArray(raw)) {
    return defaults;
  }

  return defaults.map((def) => {
    const match = raw.find((item) => isRecord(item) && item.slot === def.slot);
    if (!isRecord(match)) {
      return def;
    }
    const name =
      typeof match.name === 'string' && match.name.trim().length > 0
        ? match.name.slice(0, 32)
        : def.name;
    const role =
      typeof match.role === 'string' && VALID_ROLES.has(match.role as BedWarsSlotRole)
        ? (match.role as BedWarsSlotRole)
        : def.role;
    const enabled = typeof match.enabled === 'boolean' ? match.enabled : def.enabled;
    return {
      slot: def.slot,
      action: def.action,
      name,
      role,
      enabled,
    };
  });
}

function sanitizeConfig(raw: unknown): HotkeyDrillConfig {
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_HOTKEY_DRILL_CONFIG,
      slots: DEFAULT_HOTBAR_SLOTS.map((s) => ({ ...s })),
    };
  }

  return {
    slots: sanitizeSlots(raw.slots),
    mode:
      typeof raw.mode === 'string' && VALID_MODES.has(raw.mode as HotkeyDrillMode)
        ? (raw.mode as HotkeyDrillMode)
        : DEFAULT_HOTKEY_DRILL_CONFIG.mode,
    runLength:
      typeof raw.runLength === 'string' &&
      VALID_RUN_LENGTHS.has(raw.runLength as RunLengthPreset)
        ? (raw.runLength as RunLengthPreset)
        : DEFAULT_HOTKEY_DRILL_CONFIG.runLength,
    errorMode:
      typeof raw.errorMode === 'string' && VALID_ERROR_MODES.has(raw.errorMode as ErrorMode)
        ? (raw.errorMode as ErrorMode)
        : DEFAULT_HOTKEY_DRILL_CONFIG.errorMode,
    weaknessFocus:
      typeof raw.weaknessFocus === 'boolean'
        ? raw.weaknessFocus
        : DEFAULT_HOTKEY_DRILL_CONFIG.weaknessFocus,
    sneakHoldRequired:
      typeof raw.sneakHoldRequired === 'boolean'
        ? raw.sneakHoldRequired
        : DEFAULT_HOTKEY_DRILL_CONFIG.sneakHoldRequired,
    showSlotHint:
      typeof raw.showSlotHint === 'boolean'
        ? raw.showSlotHint
        : DEFAULT_HOTKEY_DRILL_CONFIG.showSlotHint,
  };
}

export interface HotkeyDrillConfigStoreState {
  config: HotkeyDrillConfig;
  setSlotName: (slot: HotbarSlotNumber, name: string) => void;
  setSlotRole: (slot: HotbarSlotNumber, role: BedWarsSlotRole) => void;
  setSlotEnabled: (slot: HotbarSlotNumber, enabled: boolean) => void;
  applySlotPreset: (preset: 'all' | 'bedwars-8' | 'combat-5') => void;
  resetLoadout: () => void;
  updateSettings: (partial: Partial<Omit<HotkeyDrillConfig, 'slots'>>) => void;
}

export const useHotkeyDrillConfigStore = create<HotkeyDrillConfigStoreState>()(
  persist(
    (set) => ({
      config: {
        ...DEFAULT_HOTKEY_DRILL_CONFIG,
        slots: DEFAULT_HOTBAR_SLOTS.map((s) => ({ ...s })),
      },

      setSlotName: (slot, name) =>
        set((state) => ({
          config: {
            ...state.config,
            slots: state.config.slots.map((item) =>
              item.slot === slot ? { ...item, name: name.slice(0, 32) } : item,
            ),
          },
        })),

      setSlotRole: (slot, role) =>
        set((state) => ({
          config: {
            ...state.config,
            slots: state.config.slots.map((item) =>
              item.slot === slot ? { ...item, role } : item,
            ),
          },
        })),

      setSlotEnabled: (slot, enabled) =>
        set((state) => ({
          config: {
            ...state.config,
            slots: state.config.slots.map((item) =>
              item.slot === slot ? { ...item, enabled } : item,
            ),
          },
        })),

      applySlotPreset: (preset) =>
        set((state) => ({
          config: {
            ...state.config,
            slots: state.config.slots.map((item) => {
              if (preset === 'all') {
                return { ...item, enabled: true };
              }
              if (preset === 'bedwars-8') {
                return { ...item, enabled: item.slot <= 8 };
              }
              // combat-5: Schwert, Blöcke, Pickaxe, Fireball/Rod, Gapple (or slots 1,2,3,6,7)
              return {
                ...item,
                enabled:
                  item.role === 'sword' ||
                  item.role === 'blocks' ||
                  item.role === 'pickaxe' ||
                  item.role === 'projectile' ||
                  item.role === 'gapple',
              };
            }),
          },
        })),

      resetLoadout: () =>
        set((state) => ({
          config: {
            ...state.config,
            slots: DEFAULT_HOTBAR_SLOTS.map((s) => ({ ...s })),
          },
        })),

      updateSettings: (partial) =>
        set((state) => ({
          config: sanitizeConfig({
            ...state.config,
            ...partial,
            slots: state.config.slots,
          }),
        })),
    }),
    {
      name: HOTKEY_DRILL_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizeConfig(migrateLimits('hotkey-drill', raw)) }),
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
