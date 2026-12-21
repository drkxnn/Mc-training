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
import { wtapCpsModule } from '../../modules/wtap-cps';
import { kbReducingModule } from '../../modules/kb-reducing';
import { parkourTrainerModule } from '../../modules/parkour-trainer';
import { bedBreakModule } from '../../modules/bed-break';
import { blockExtensionsModule } from '../../modules/block-extensions';
import type { ModuleContract, ModuleId, ModulePhase, ModuleStatus } from '../types';

const REGISTERED_MODULES: readonly ModuleContract[] = [
  hotkeyDrillModule,
  bridgeRhythmModule,
  wtapCpsModule,
  quickbuyDrillModule,
  aimTrackingModule,
  projectileAimModule,
  pearlTrainerModule,
  clutchTrainerModule,
  fireballJumpModule,
  bridgeFightModule,
  customScenariosModule,
  kbReducingModule,
  parkourTrainerModule,
  bedBreakModule,
  blockExtensionsModule,
];

const MODULE_MAP = new Map<ModuleId, ModuleContract>(
  REGISTERED_MODULES.map((mod) => [mod.id, mod]),
);

export function getAllModules(): readonly ModuleContract[] {
  return REGISTERED_MODULES;
}

export function getModuleById(id: ModuleId): ModuleContract | undefined {
  return MODULE_MAP.get(id);
}

export function getModulesByPhase(phase: ModulePhase): readonly ModuleContract[] {
  return REGISTERED_MODULES.filter((mod) => mod.phase === phase);
}

export function getModulesByStatus(status: ModuleStatus): readonly ModuleContract[] {
  return REGISTERED_MODULES.filter((mod) => mod.status === status);
}
