import { splitLegacyId } from '../storage/sessionIdentity';
import type { KnownModuleId, SessionResult } from '../types';
import { courseIds } from '../../modules/parkour-trainer/courseCatalog';

export interface PlaylistStep {
  id: string;
  moduleId: KnownModuleId;
  label: string;
  subMode: string;
  goalType: 'durationSec' | 'targetCount' | 'manual';
  goalValue: number;
}
export interface WarmupPlaylist {
  id: string;
  name: string;
  description: string;
  steps: PlaylistStep[];
}

export const modes: Record<Exclude<KnownModuleId, 'custom-scenarios'>, string[]> = {
  'hotkey-drill': ['single', 'combo'],
  'bridge-rhythm': ['free-bridge', 'paced-bridge', 'target-race'],
  'combat-duel': ['w-tap', 's-tap', 'block-hit', 'free'],
  bedwars: ['classic-rush', 'standard-arena', 'endless-duels'],
  'cps-drift': ['cps-static', 'cps-tracking'],
  'quickbuy-drill': ['mixed', 'scenarios', 'random'],
  'aim-tracking': ['long-strafes', 'fast-strafes', 'combo-circle'],
  'projectile-aim': ['grid-targets', 'bridge-runner', 'fireball-deflect'],
  'pearl-trainer': ['progressive-platforms', 'void-clutch', 'obstacle-arc'],
  'clutch-trainer': ['single-hit', 'double-hit', 'fireball-splash', 'ladder-clutch', 'water-mlg'],
  'fireball-jump': ['gap-jump', 'highground', 'tnt-jump'],
  'kb-reducing': ['cps-reduce', 'jump-reset', 'hitselect', 'stationary-infinity'],
  'parkour-trainer': [...courseIds],
  'bed-break': ['speed-break', 'block-in-pressure'],
  'block-extensions': ['5b', '7b', '9b', 'progressive'],
  'bridge-fight': ['rush', 'blocker', 'trade-hold'],
};

export function step(moduleId: KnownModuleId, label: string, subMode: string, seconds = 120): PlaylistStep {
  return { id: crypto.randomUUID(), moduleId, label, subMode, goalType: 'durationSec', goalValue: seconds };
}

export function starters(): WarmupPlaylist[] {
  return [
    { id: 'warmup', name: 'BedWars 10-Min Warmup', description: 'Je zwei Minuten pro Übung.', steps: [
      step('hotkey-drill', 'Hotkeys', 'single'), step('bridge-rhythm', 'Bridge Rhythm', 'free-bridge'),
      step('aim-tracking', 'Tracking', 'long-strafes'), step('combat-duel', 'W-Tap', 'w-tap'),
      step('bridge-fight', 'Bridge-Fight', 'rush'),
    ] },
    { id: 'focus', name: 'Clutch & Projectile Focus', description: 'Zielen, werfen, abfangen.', steps: [
      step('projectile-aim', 'Grid', 'grid-targets', 60), step('pearl-trainer', 'Perlen', 'void-clutch'),
      { ...step('clutch-trainer', 'Double-Hit', 'double-hit'), goalType: 'targetCount', goalValue: 5 },
    ] },
  ];
}

export function validStep(s: PlaylistStep) {
  return s && typeof s.id === 'string' && !!s.id && typeof s.label === 'string' && !!s.label.trim()
    && typeof s.moduleId === 'string' && typeof s.subMode === 'string'
    && (s.moduleId === 'custom-scenarios' ? !!s.subMode :
      Object.hasOwn(modes, s.moduleId) && modes[s.moduleId].includes(s.subMode))
    && ['durationSec', 'targetCount', 'manual'].includes(s.goalType)
    && Number.isInteger(s.goalValue) && s.goalValue >= (s.goalType === 'manual' ? 0 : 1)
    && s.goalValue <= (s.goalType === 'durationSec' ? 3600 : 10000);
}

export function readPlaylists(raw: unknown): WarmupPlaylist[] {
  if (!Array.isArray(raw)) return starters();
  return raw.map(p => Array.isArray(p?.steps) ? {
    ...p,
    steps: p.steps.map((s: PlaylistStep) => s && {
      ...s, moduleId: splitLegacyId(s.moduleId, s.subMode),
    }),
  } : p).filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim()
    && typeof p.description === 'string' && Array.isArray(p.steps) && p.steps.length && p.steps.every(validStep)
    && new Set(p.steps.map((s: PlaylistStep) => s.id)).size === p.steps.length);
}

export interface PlaylistRun {
  playlist: WarmupPlaylist;
  index: number;
  phase: 'active' | 'between' | 'finished';
  results: (SessionResult | null)[];
}
export function activeStep(run?: PlaylistRun | null) {
  return run?.phase === 'active' ? run.playlist.steps[run.index] : undefined;
}

export function completeStep(run: PlaylistRun | null, result: SessionResult | null): PlaylistRun | null {
  const current = activeStep(run);
  if (!run || !current || (result && result.moduleId !== current.moduleId)) return run;
  const index = run.index + 1;
  return { ...run, index, results: [...run.results, result],
    phase: index === run.playlist.steps.length ? 'finished' : 'between' };
}

export function estimate(steps: PlaylistStep[]) {
  const seconds = steps.reduce((sum, s) => sum + (s.goalType === 'durationSec' ? s.goalValue :
    s.goalType === 'targetCount' ? s.goalValue * 5 : 0), 0);
  return 'ca. ' + Math.floor(seconds / 60) + ' min ' + seconds % 60 + ' s' +
    (steps.some(s => s.goalType === 'targetCount') ? ' (5 s je Ziel geschätzt)' : '') +
    (steps.some(s => s.goalType === 'manual') ? ' + manuelle Schritte' : '');
}
