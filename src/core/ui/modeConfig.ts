import { useAimTrackingConfigStore } from '../../modules/aim-tracking/configStore';
import { trainingDefaults as bed } from '../../modules/bed-break/engine';
import { defaults as bedwars } from '../../modules/bedwars/engine';
import { defaults as extensions } from '../../modules/block-extensions/engine';
import { defaults as fight } from '../../modules/bridge-fight/engine';
import { useBridgeConfig } from '../../modules/bridge-rhythm/configStore';
import { defaults as clutch } from '../../modules/clutch-trainer/engine';
import { defaults as combat } from '../../modules/combat-duel/arena';
import { useCpsConfigStore } from '../../modules/cps-drift/configStore';
import { defaults as jump } from '../../modules/fireball-jump/engine';
import { sanitizeSlots, useHotkeyDrillConfigStore } from '../../modules/hotkey-drill/configStore';
import { validateDrillConfig } from '../../modules/hotkey-drill/engine';
import { defaults as kb } from '../../modules/kb-reducing/engine';
import { defaults as parkour } from '../../modules/parkour-trainer/engine';
import { sanitizePearlTrainerConfig, usePearlTrainerConfigStore } from '../../modules/pearl-trainer/configStore';
import { FIREBALL_PRESETS, sanitizeProjectileAimConfig, useProjectileAimConfigStore } from '../../modules/projectile-aim/configStore';
import { sanitizeGrid, useQuickbuyConfigStore } from '../../modules/quickbuy-drill/configStore';
import { validateQuickbuyConfig } from '../../modules/quickbuy-drill/engine';
import { modes } from '../playlists/model';
import { currentStep, playlistConfig } from '../playlists/runtime';
import type { TrainingId } from './modeCatalog';
import { accepts, controlsFor } from './modeControls';

// Factories keep legacy preferences as a baseline. No launch writes to a config
// store, so a playlist or a timer in one variant can't modify another variant.
const defaults = {
  'aim-tracking': () => ({ ...useAimTrackingConfigStore.getState().config, showHitboxes: true, showExpanded: false }),
  'bed-break': () => bed,
  bedwars: () => bedwars,
  'block-extensions': () => extensions,
  'bridge-fight': () => ({ ...fight, limited: fight.blockLimit !== null }),
  'bridge-rhythm': () => useBridgeConfig.getState().config,
  'clutch-trainer': () => clutch,
  'combat-duel': () => combat,
  'cps-drift': () => useCpsConfigStore.getState().config,
  'fireball-jump': () => ({ tntHeight: 0, tntGap: 12, ...jump }),
  'hotkey-drill': () => useHotkeyDrillConfigStore.getState().config,
  'kb-reducing': () => kb,
  'parkour-trainer': () => ({ practiceSegment: -1, ...parkour }),
  'pearl-trainer': () => usePearlTrainerConfigStore.getState().config,
  'projectile-aim': () => useProjectileAimConfigStore.getState().config,
  'quickbuy-drill': () => useQuickbuyConfigStore.getState().config,
} satisfies Record<TrainingId, () => object>;

export type ModeConfig<K extends TrainingId> = ReturnType<typeof defaults[K]>;
export type Preferences = Record<string, unknown>;
export const modeKey = (id: TrainingId, mode: string) => id + '/' + mode;

export function readField(config: object, key: string): unknown {
  return key.split('.').reduce<unknown>((value, k) =>
    value && typeof value === 'object' ? Reflect.get(value, k) : undefined, config);
}

function baseConfig(id: TrainingId, mode: string): Preferences {
  if (!modes[id].includes(mode)) throw new Error('Unbekannter Trainingsmodus');
  const base = { ...defaults[id]() };
  switch (id) {
    case 'bedwars': return { ...base, mode, arena: mode === 'standard-arena' ? 'standard' : 'classic' };
    case 'aim-tracking': return { ...base, strafeProfile: mode };
    case 'bridge-fight': return { ...base, bot: mode };
    case 'combat-duel': return { ...base, focus: mode };
    case 'parkour-trainer': return { ...base, course: mode };
    case 'quickbuy-drill': return { ...base, orderMix: mode };
    case 'cps-drift': return { ...base, cpsMovingTarget: mode === 'cps-tracking' };
    case 'block-extensions': return { ...base, variant: mode, progressive: mode === 'progressive',
      gapBlocks: mode === 'progressive' ? 5 : Number.parseInt(mode, 10) };
    case 'clutch-trainer': return { ...base, mode, height: ['water-mlg','ladder-clutch'].includes(mode) ? 25 : clutch.height };
    default: return { ...base, mode };
  }
}

export function configuredMode<K extends TrainingId>(id: K, mode: string, preferences: Preferences = {}): ModeConfig<K> {
  const config = baseConfig(id, mode);
  for (const control of controlsFor(id, mode)) {
    const value = preferences[control.key];
    if (!accepts(control, value)) continue;
    const [group, field] = control.key.split('.');
    if (field) config[group] = { ...config[group] as object, [field]: value };
    else config[group] = value;
  }
  if (id === 'hotkey-drill' && preferences.slots) config.slots = sanitizeSlots(preferences.slots);
  if (id === 'quickbuy-drill' && preferences.grid) config.grid = sanitizeGrid(preferences.grid);
  if (id === 'bridge-fight' && !config.limited) config.blockLimit = null;
  if (id === 'projectile-aim') {
    const preset = config.fireballPreset;
    if (typeof preset === 'string' && Object.hasOwn(FIREBALL_PRESETS, preset))
      config.fireballProfile = { ...FIREBALL_PRESETS[preset as keyof typeof FIREBALL_PRESETS] };
    return sanitizeProjectileAimConfig(config) as ModeConfig<K>;
  }
  if (id === 'pearl-trainer') return sanitizePearlTrainerConfig(config) as ModeConfig<K>;
  return config as ModeConfig<K>;
}

export function launchConfig<K extends TrainingId>(id: K, mode: string, preferences: Preferences) {
  const config = configuredMode(id, mode, preferences);
  if (!currentStep(id)) return config;
  return playlistConfig(id, config);
}

export function validationMessage(id: TrainingId, mode: string, preferences: Preferences) {
  if (id === 'hotkey-drill') return validateDrillConfig(configuredMode(id, mode, preferences));
  if (id === 'quickbuy-drill') return validateQuickbuyConfig(configuredMode(id, mode, preferences));
  return null;
}

export function goalLabel(id: TrainingId, mode: string, config: object) {
  const [goal] = controlsFor(id, mode);
  const value = readField(config, goal.key);
  if (id === 'bridge-rhythm' && mode === 'target-race' && value === false) return readField(config, 'distance') + ' Blöcke';
  if (id === 'projectile-aim' && value === 'duration') return readField(config, 'durationSec') + ' s';
  if (id === 'projectile-aim' && value === 'targets') return readField(config, 'targetGoal') + ' Ziele';
  return goal.kind === 'choice' ? goal.choices.find(([v]) => v === value)?.[1] ?? '' : '';
}
