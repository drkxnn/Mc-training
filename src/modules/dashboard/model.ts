import { analyzeWeaknesses } from '../../core/analytics/weaknessAnalyzer';
import { starters, validStep, type WarmupPlaylist } from '../../core/playlists/model';
import { trainingGroups } from '../../core/registry/moduleRegistry';
import { computeGlobalStats, computeModuleStats } from '../../core/storage/appStore';
import { isTrainingSession } from '../../core/storage/sessionIdentity';
import type { ModuleStatsSummary, SessionResult } from '../../core/types';

export function overview(history: readonly SessionResult[]) {
  const sessions = history.filter(isTrainingSession);
  const groups = trainingGroups.map(group => ({
    ...group,
    modules: group.modules.map(module => ({ module, stats: computeModuleStats(sessions, module.id) })),
  }));
  const builtIn = groups.flatMap(group => group.modules.map(({ module }) => module.id));
  const { top } = analyzeWeaknesses(sessions, builtIn);
  return { groups, stats: computeGlobalStats(sessions), recent: sessions.slice(0, 15), top };
}

export function warmupFor(playlists: readonly WarmupPlaylist[], scenarios: readonly { id: string }[]) {
  const custom = playlists.find(p => p.id === 'warmup');
  if (custom?.steps.length && custom.steps.every(s => validStep(s) &&
    (s.moduleId !== 'custom-scenarios' || scenarios.some(d => d.id === s.subMode)))) return custom;
  // Deleting the preset or a referenced drill should not leave a broken shortcut.
  return starters()[0];
}

export function timeLabel(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (ms > 0 && seconds === 0) return '< 1 s';
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' min' + (seconds % 60 ? ' ' + seconds % 60 + ' s' : '');
  return Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '');
}

export const percent = (value: number | null) => value === null ? '–' :
  value.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';

export function bestLabel(stats: ModuleStatsSummary) {
  return stats.highScore === null ? percent(stats.bestAccuracyPercent) :
    stats.highScore.toLocaleString('de-DE') + ' Pkt.';
}
