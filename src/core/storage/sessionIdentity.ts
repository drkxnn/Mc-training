import type { ModuleId, SessionResult } from '../types';

// In v1 both modes shared an ID. Older duels sometimes have no explicit mode.
export function splitLegacyId(id: ModuleId, mode?: unknown): ModuleId {
  if (id !== 'wtap-cps') return id;
  return mode === 'cps-static' || mode === 'cps-tracking' || mode === 'cps-stability'
    ? 'cps-drift' : 'combat-duel';
}

export function sessionModuleId(session: SessionResult) {
  const c = session.metrics.custom;
  return splitLegacyId(session.moduleId, c?.mode ?? c?.sessionMode ??
    (typeof c?.stabilityScorePercent === 'number' ? 'cps-static' : undefined));
}

export function isTrainingSession(session: SessionResult) {
  return !session.diagnostic && !session.id.startsWith('diag-') && session.notes !== 'Diagnostics Test-Session';
}

export function normalizeSession(session: SessionResult): SessionResult {
  const moduleId = sessionModuleId(session);
  if (!isTrainingSession(session)) return { ...session, moduleId, diagnostic: true };
  return moduleId === session.moduleId ? session : { ...session, moduleId };
}
