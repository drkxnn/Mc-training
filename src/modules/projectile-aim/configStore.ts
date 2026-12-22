import { migrateLimits } from '../../core/storage/endlessMigration';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { localPersistence } from '../../core/storage/localPersistence';
import {
  BEDWARS_FIREBALL_PROFILE,
  VANILLA_FIREBALL_PROFILE,
  type FireballProfile,
} from '../../core/physics/mc189';
import type {
  BowDrawRule,
  BridgeOrientation,
  FireballPresetId,
  GridTargetCount,
  GridVariant,
  ProjectileAimConfig,
  ProjectileMode,
  ProjectileWeapon,
  RunDurationSec,
  RunGoalType,
  RunTargetGoal,
  RunnerPattern,
} from './types';

export const PROJECTILE_AIM_STORAGE_KEY = 'mc-trainer:projectile-aim:v1';

export const FIREBALL_PRESETS: Record<Exclude<FireballPresetId, 'custom'>, FireballProfile> = {
  bedwars: { ...BEDWARS_FIREBALL_PROFILE },
  'bedwars-high-kb': {
    throwFromItem: true,
    launchSpeed: 1.2,
    cooldownTicks: 10,
    blastRadius: 4.5,
    horizontalForce: 2.1,
    verticalForce: 1.4,
    selfDamage: 2,
    breakPlacedBlocks: true,
  },
  'vanilla-throwable': {
    ...VANILLA_FIREBALL_PROFILE,
    throwFromItem: true,
    launchSpeed: 0.5,
    cooldownTicks: 10,
  },
};

export const DEFAULT_PROJECTILE_AIM_CONFIG: ProjectileAimConfig = {
  mode: 'grid-targets',
  weapon: 'bow',
  bowDrawRule: 'full',
  fireballPreset: 'bedwars',
  fireballProfile: { ...BEDWARS_FIREBALL_PROFILE },
  fireballCooldownEnabled: true,
  disableRandomSpread: false,

  minDistance: 14,
  maxDistance: 24,
  elevationOffset: 0,

  allowMovement: true,
  showProjectileTrails: true,
  showHitboxes: true,

  goalType: 'endless',
  durationSec: 30,
  targetGoal: 15,

  gridVariant: 'single-flick',
  gridTargetCount: 3,
  targetSize: 0.9,
  zoneWidth: 12,
  zoneHeight: 6,
  zoneDepth: 4,

  bridgeOrientation: 'lateral',
  runnerPattern: 'sprint',
  runnerBaiting: false,

  deflectIntervalMs: 2000,
  deflectVariableInterval: true,
};

const VALID_MODES = new Set<ProjectileMode>(['grid-targets', 'bridge-runner', 'fireball-deflect']);
const VALID_WEAPONS = new Set<ProjectileWeapon>(['bow', 'snowball', 'fireball', 'mix']);
const VALID_BOW_RULES = new Set<BowDrawRule>(['full', 'half', 'free']);
const VALID_FIREBALL_PRESETS = new Set<FireballPresetId>([
  'bedwars',
  'bedwars-high-kb',
  'vanilla-throwable',
  'custom',
]);
const VALID_GOAL_TYPES = new Set<RunGoalType>(['duration', 'targets', 'endless']);
const VALID_DURATIONS = new Set<RunDurationSec>([30, 60]);
const VALID_TARGET_GOALS = new Set<RunTargetGoal>([15, 30]);
const VALID_GRID_VARIANTS = new Set<GridVariant>(['single-flick', 'gridshot']);
const VALID_GRID_COUNTS = new Set<GridTargetCount>([3, 4]);
const VALID_ORIENTATIONS = new Set<BridgeOrientation>(['lateral', 'straight', 'diagonal', 'sloped']);
const VALID_PATTERNS = new Set<RunnerPattern>(['walk', 'sprint', 'sprint-jump', 'ninja-rhythm']);

function clampNum(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(raw: unknown, fallback: number, min: number, max: number, round = false): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const clamped = clampNum(raw, min, max);
  return round ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

export function sanitizeFireballProfile(raw: unknown): FireballProfile {
  const def = BEDWARS_FIREBALL_PROFILE;
  if (!isRecord(raw)) return { ...def };
  const selfDamage =
    raw.selfDamage === null
      ? null
      : typeof raw.selfDamage === 'number' && Number.isFinite(raw.selfDamage)
        ? clampNum(raw.selfDamage, 0, 20)
        : def.selfDamage;
  return {
    throwFromItem: typeof raw.throwFromItem === 'boolean' ? raw.throwFromItem : true,
    launchSpeed: num(raw.launchSpeed, def.launchSpeed, 0.2, 2.5),
    cooldownTicks: num(raw.cooldownTicks, def.cooldownTicks, 0, 60, true),
    blastRadius: num(raw.blastRadius, def.blastRadius, 1, 8),
    horizontalForce: num(raw.horizontalForce, def.horizontalForce, 0.2, 4),
    verticalForce: num(raw.verticalForce, def.verticalForce, 0.2, 3),
    selfDamage,
    breakPlacedBlocks:
      typeof raw.breakPlacedBlocks === 'boolean' ? raw.breakPlacedBlocks : def.breakPlacedBlocks,
  };
}

export function sanitizeProjectileAimConfig(raw: unknown): ProjectileAimConfig {
  const d = DEFAULT_PROJECTILE_AIM_CONFIG;
  if (!isRecord(raw)) {
    return { ...d, fireballProfile: { ...d.fireballProfile } };
  }

  const minDistance = num(raw.minDistance, d.minDistance, 8, 45, true);
  const maxDistance = Math.max(minDistance, num(raw.maxDistance, d.maxDistance, 8, 45, true));
  const fireballPreset: FireballPresetId =
    typeof raw.fireballPreset === 'string' &&
    VALID_FIREBALL_PRESETS.has(raw.fireballPreset as FireballPresetId)
      ? (raw.fireballPreset as FireballPresetId)
      : d.fireballPreset;
  const fireballProfile =
    fireballPreset !== 'custom' && raw.fireballProfile === undefined
      ? { ...FIREBALL_PRESETS[fireballPreset] }
      : sanitizeFireballProfile(raw.fireballProfile);

  return {
    mode:
      typeof raw.mode === 'string' && VALID_MODES.has(raw.mode as ProjectileMode)
        ? (raw.mode as ProjectileMode)
        : d.mode,
    weapon:
      typeof raw.weapon === 'string' && VALID_WEAPONS.has(raw.weapon as ProjectileWeapon)
        ? (raw.weapon as ProjectileWeapon)
        : d.weapon,
    bowDrawRule:
      typeof raw.bowDrawRule === 'string' && VALID_BOW_RULES.has(raw.bowDrawRule as BowDrawRule)
        ? (raw.bowDrawRule as BowDrawRule)
        : d.bowDrawRule,
    fireballPreset,
    fireballProfile,
    fireballCooldownEnabled:
      typeof raw.fireballCooldownEnabled === 'boolean'
        ? raw.fireballCooldownEnabled
        : d.fireballCooldownEnabled,
    disableRandomSpread:
      typeof raw.disableRandomSpread === 'boolean'
        ? raw.disableRandomSpread
        : d.disableRandomSpread,

    minDistance,
    maxDistance,
    elevationOffset: num(raw.elevationOffset, d.elevationOffset, -10, 15, true),

    allowMovement: typeof raw.allowMovement === 'boolean' ? raw.allowMovement : d.allowMovement,
    showProjectileTrails:
      typeof raw.showProjectileTrails === 'boolean'
        ? raw.showProjectileTrails
        : d.showProjectileTrails,
    showHitboxes: typeof raw.showHitboxes === 'boolean' ? raw.showHitboxes : d.showHitboxes,

    goalType:
      typeof raw.goalType === 'string' && VALID_GOAL_TYPES.has(raw.goalType as RunGoalType)
        ? (raw.goalType as RunGoalType)
        : d.goalType,
    durationSec:
      typeof raw.durationSec === 'number' && VALID_DURATIONS.has(raw.durationSec as RunDurationSec)
        ? (raw.durationSec as RunDurationSec)
        : d.durationSec,
    targetGoal:
      typeof raw.targetGoal === 'number' &&
      VALID_TARGET_GOALS.has(raw.targetGoal as RunTargetGoal)
        ? (raw.targetGoal as RunTargetGoal)
        : d.targetGoal,

    gridVariant:
      typeof raw.gridVariant === 'string' && VALID_GRID_VARIANTS.has(raw.gridVariant as GridVariant)
        ? (raw.gridVariant as GridVariant)
        : d.gridVariant,
    gridTargetCount:
      typeof raw.gridTargetCount === 'number' &&
      VALID_GRID_COUNTS.has(raw.gridTargetCount as GridTargetCount)
        ? (raw.gridTargetCount as GridTargetCount)
        : d.gridTargetCount,
    targetSize: num(raw.targetSize, d.targetSize, 0.5, 1.5),
    zoneWidth: num(raw.zoneWidth, d.zoneWidth, 6, 24, true),
    zoneHeight: num(raw.zoneHeight, d.zoneHeight, 3, 12, true),
    zoneDepth: num(raw.zoneDepth, d.zoneDepth, 0, 12, true),

    bridgeOrientation:
      typeof raw.bridgeOrientation === 'string' &&
      VALID_ORIENTATIONS.has(raw.bridgeOrientation as BridgeOrientation)
        ? (raw.bridgeOrientation as BridgeOrientation)
        : d.bridgeOrientation,
    runnerPattern:
      typeof raw.runnerPattern === 'string' &&
      VALID_PATTERNS.has(raw.runnerPattern as RunnerPattern)
        ? (raw.runnerPattern as RunnerPattern)
        : d.runnerPattern,
    runnerBaiting: typeof raw.runnerBaiting === 'boolean' ? raw.runnerBaiting : d.runnerBaiting,

    deflectIntervalMs: num(raw.deflectIntervalMs, d.deflectIntervalMs, 1200, 3500, true),
    deflectVariableInterval:
      typeof raw.deflectVariableInterval === 'boolean'
        ? raw.deflectVariableInterval
        : d.deflectVariableInterval,
  };
}

export interface ProjectileAimConfigStoreState {
  config: ProjectileAimConfig;
  updateConfig: (partial: Partial<ProjectileAimConfig>) => void;
  selectFireballPreset: (preset: Exclude<FireballPresetId, 'custom'>) => void;
  updateFireballProfile: (partial: Partial<FireballProfile>) => void;
  resetConfig: () => void;
}

export const useProjectileAimConfigStore = create<ProjectileAimConfigStoreState>()(
  persist(
    (set) => ({
      config: {
        ...DEFAULT_PROJECTILE_AIM_CONFIG,
        fireballProfile: { ...DEFAULT_PROJECTILE_AIM_CONFIG.fireballProfile },
      },
      updateConfig: (partial) =>
        set((state) => ({
          config: sanitizeProjectileAimConfig({
            ...state.config,
            ...partial,
          }),
        })),
      selectFireballPreset: (preset) =>
        set((state) => ({
          config: sanitizeProjectileAimConfig({
            ...state.config,
            fireballPreset: preset,
            fireballProfile: { ...FIREBALL_PRESETS[preset] },
          }),
        })),
      updateFireballProfile: (partial) =>
        set((state) => ({
          config: sanitizeProjectileAimConfig({
            ...state.config,
            fireballPreset: 'custom',
            fireballProfile: {
              ...state.config.fireballProfile,
              ...partial,
            },
          }),
        })),
      resetConfig: () =>
        set({
          config: {
            ...DEFAULT_PROJECTILE_AIM_CONFIG,
            fireballProfile: { ...DEFAULT_PROJECTILE_AIM_CONFIG.fireballProfile },
          },
        }),
    }),
    {
      name: PROJECTILE_AIM_STORAGE_KEY,
      ...localPersistence(2),
      migrate: raw => ({ config: sanitizeProjectileAimConfig(migrateLimits('projectile-aim', raw)) }),
      partialize: (state) => ({ config: state.config }),
      merge: (persisted, current) => {
        const raw = isRecord(persisted) ? persisted : {};
        return {
          ...current,
          config: sanitizeProjectileAimConfig(raw.config),
        };
      },
    },
  ),
);
