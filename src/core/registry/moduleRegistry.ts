import { aimTrackingModule } from '../../modules/aim-tracking';
import { bridgeFightModule } from '../../modules/bridge-fight';
import { bridgeRhythmModule } from '../../modules/bridge-rhythm';
import { clutchTrainerModule } from '../../modules/clutch-trainer';
import { customScenariosModule } from '../../modules/custom-scenarios';
import { fireballJumpModule } from '../../modules/fireball-jump';
import { hotkeyDrillModule } from '../../modules/hotkey-drill';
import { pearlTrainerModule } from '../../modules/pearl-trainer';
import { projectileAimModule } from '../../modules/projectile-aim';
import { quickbuyDrillModule } from '../../modules/quickbuy-drill';
import { combatDuelModule } from '../../modules/combat-duel';
import { cpsDriftModule } from '../../modules/cps-drift';
import { splitLegacyId } from '../storage/sessionIdentity';
import { kbReducingModule } from '../../modules/kb-reducing';
import { parkourTrainerModule } from '../../modules/parkour-trainer';
import { bedBreakModule } from '../../modules/bed-break';
import { bedwarsModule } from '../../modules/bedwars';
import { blockExtensionsModule } from '../../modules/block-extensions';
import type { ModuleContract, ModuleId, ModulePhase, ModuleStatus } from '../types';

const REGISTERED_MODULES: readonly ModuleContract[] = [
  bridgeRhythmModule,
  combatDuelModule,
  bedwarsModule,
  aimTrackingModule,
  projectileAimModule,
  pearlTrainerModule,
  clutchTrainerModule,
  fireballJumpModule,
  bridgeFightModule,
  kbReducingModule,
  parkourTrainerModule,
  bedBreakModule,
  blockExtensionsModule,
  customScenariosModule,
  hotkeyDrillModule,
  quickbuyDrillModule,
  cpsDriftModule,
];

export const trainingGroups = ([
  { dimension: '3d', title: '3D-Training' },
  { dimension: '2d', title: '2D- & Mechanik-Drills' },
] as const).map(group => ({
  ...group,
  modules: REGISTERED_MODULES.filter(m => m.dimension === group.dimension && m.id !== customScenariosModule.id),
}));

const MODULE_MAP = new Map<ModuleId, ModuleContract>(
  REGISTERED_MODULES.map((mod) => [mod.id, mod]),
);

export function getAllModules(): readonly ModuleContract[] {
  return REGISTERED_MODULES;
}

export function getModuleById(id: ModuleId): ModuleContract | undefined {
  return MODULE_MAP.get(splitLegacyId(id));
}

export function getModulesByPhase(phase: ModulePhase): readonly ModuleContract[] {
  return REGISTERED_MODULES.filter((mod) => mod.phase === phase);
}

export function getModulesByStatus(status: ModuleStatus): readonly ModuleContract[] {
  return REGISTERED_MODULES.filter((mod) => mod.status === status);
}
