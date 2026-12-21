import { create } from 'zustand';
import { useAppStore } from '../storage/appStore';
import { activeStep, type PlaylistStep } from './model';
import type { KnownModuleId } from '../types';
import type { PearlTrainerConfig } from '../../modules/pearl-trainer/types';

export function currentStep(moduleId?: KnownModuleId) {
  const s = activeStep(useAppStore.getState().playlistRun);
  return !moduleId || s?.moduleId === moduleId ? s : undefined;
}

// Transient HUD updates must never trigger writes to the persistent store.
export const useProgress = create<{ step?: PlaylistStep; seconds: number; hits: number }>(() => ({ seconds: 0, hits: 0 }));

export function reachedGoal(ms: number, hits: number) {
  const step = currentStep();
  if (!step) return false;
  const seconds = Math.floor(ms / 1000);
  const old = useProgress.getState();
  if (old.step !== step || old.seconds !== seconds || old.hits !== hits)
    useProgress.setState({ step, seconds, hits });
  return step.goalType === 'durationSec' ? seconds >= step.goalValue :
    step.goalType === 'targetCount' && hits >= step.goalValue;
}

// Use unbounded module runs. The playlist measures only active training time and successful actions.
export function playlistConfig<T extends object>(moduleId: KnownModuleId, config: T): T {
  const s = currentStep(moduleId);
  if (!s) return config;
  const mode = s.subMode;
  switch (moduleId) {
    case 'hotkey-drill': return { ...config, mode, runLength: 'endless' };
    case 'quickbuy-drill': return { ...config, orderMix: mode, ordersCount: 0 };
    case 'bridge-rhythm': return { ...config, mode, goal: 'endless', raceEndless: false };
    case 'aim-tracking': return { ...config, strafeProfile: mode, durationSec: 0, clickTracking: true };
    case 'projectile-aim': return { ...config, mode, goalType: 'endless' };
    case 'pearl-trainer': {
      const pearl: Partial<PearlTrainerConfig> = config;
      return { ...config, mode, runMode: 'score',
        progressive: { ...pearl.progressive, endless: true },
        voidClutch: { ...pearl.voidClutch, rounds: 0 },
        obstacleArc: { ...pearl.obstacleArc, rounds: 0 } };
    }
    case 'wtap-cps': return 'focus' in config ? { ...config, focus: mode, goal: 'endless' } :
      { ...config, activeTab: mode.startsWith('cps-') ? 'cps-stability' : 'combat-3d',
        cpsMovingTarget: mode === 'cps-tracking', cpsDurationSec: 0 };
    case 'bridge-fight': return { ...config, bot: mode, mode: 'endless' };
    case 'kb-reducing': return { ...config, mode, goal: 'endless' };
    case 'parkour-trainer': return { ...config, course: mode, mode: 'endless' };
    case 'bed-break': return { ...config, mode, goal: 'endless' };
    case 'block-extensions': return { ...config, goal: 'endless', progressive: mode === 'progressive',
      gapBlocks: mode === 'progressive' ? 5 : Number.parseInt(mode, 10) };
    case 'clutch-trainer':
      return { ...config, mode, goal: 'endless', ...(['water-mlg','ladder-clutch'].includes(mode) && { height: 25 }) };
    case 'fireball-jump': return { ...config, mode, goal: 'endless' };
    default: return config;
  }
}
