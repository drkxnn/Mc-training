import { isTrainingSession } from '../core/storage/sessionIdentity';
import { getAllModules, getModuleById, trainingGroups } from '../core/registry/moduleRegistry';
import {
  computeGlobalStats,
  computeModuleStats,
  useAppStore,
} from '../core/storage/appStore';
import type { ModuleId } from '../core/types';
import { analyzeWeaknesses } from '../core/analytics/weaknessAnalyzer';

export interface DashboardPageProps {
  onOpenModule: (moduleId: ModuleId) => void;
}

function formatDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}s`;
  }
  return `${minutes}m ${seconds}s`;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('de-DE', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function DashboardPage({ onOpenModule }: DashboardPageProps) {
  const sessions = useAppStore((s) => s.sessions).filter(isTrainingSession);
  const deleteSession = useAppStore((s) => s.deleteSession);
  const clearSessions = useAppStore((s) => s.clearSessions);

  const modules = getAllModules();
  const globalStats = computeGlobalStats(sessions);
  const recentSessions = sessions.slice(0, 15);
  const analysis = analyzeWeaknesses(sessions, modules.map(m => m.id));

  return (
    <section className="space-y-6">
      <header className="border-b border-neutral-300 pb-3">
        <h2 className="text-lg font-semibold">Dashboard</h2>
        <p className="text-sm text-neutral-600">
          Übersicht aller registrierten Trainingsmodule sowie lokal gespeicherter Statistiken und
          Highscores.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="border border-neutral-300 p-3">
          <p className="text-xs uppercase text-neutral-500">Gesamte Sessions</p>
          <p className="mt-1 text-xl font-semibold">{globalStats.totalSessions}</p>
        </div>
        <div className="border border-neutral-300 p-3">
          <p className="text-xs uppercase text-neutral-500">Trainingszeit gesamt</p>
          <p className="mt-1 text-xl font-semibold">
            {formatDuration(globalStats.totalDurationMs)}
          </p>
        </div>
        <div className="border border-neutral-300 p-3">
          <p className="text-xs uppercase text-neutral-500">Ø Genauigkeit</p>
          <p className="mt-1 text-xl font-semibold">
            {globalStats.avgAccuracyPercent === null
              ? '–'
              : `${globalStats.avgAccuracyPercent.toFixed(1)} %`}
          </p>
        </div>
      </div>

      <section className="space-y-2 text-sm">
        <h3 className="font-semibold">Trainingsbedarf</h3>
        {analysis.top.length === 0 && <p>Aus den bisherigen Messwerten lässt sich noch keine Schwachstelle ableiten.</p>}
        <div className="grid gap-3 lg:grid-cols-3">
          {analysis.top.map(w => <article key={w.moduleId} className="space-y-2 border border-neutral-300 p-3">
            <p className="text-xs text-neutral-600">{getModuleById(w.moduleId)?.name}</p>
            <strong>{w.metric}</strong>
            <p>{w.detail}</p>
            <button type="button" className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
              onClick={() => onOpenModule(w.moduleId)}>Jetzt trainieren</button>
          </article>)}
        </div>
        {!!analysis.missing.length && <p className="text-xs text-neutral-600">Bis zur Analyse fehlen noch{' '}
          {analysis.missing.map(({ moduleId, count }) => count + (count === 1 ? ' Session in ' : ' Sessions in ') +
            getModuleById(moduleId)?.name).join(' · ')}
        </p>}
      </section>

      {trainingGroups.map(group => <div key={group.dimension} className="space-y-2">
        <h3 className="text-sm font-semibold">{group.title}</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-neutral-300 text-sm">
            <thead>
              <tr className="bg-neutral-100 text-left text-xs uppercase text-neutral-600">
                <th className="border border-neutral-300 px-3 py-2">Modul</th>
                <th className="border border-neutral-300 px-3 py-2">Kategorie</th>
                <th className="border border-neutral-300 px-3 py-2">Phase</th>
                <th className="border border-neutral-300 px-3 py-2">Status</th>
                <th className="border border-neutral-300 px-3 py-2">Runs</th>
                <th className="border border-neutral-300 px-3 py-2">Best Score</th>
                <th className="border border-neutral-300 px-3 py-2">Ø Genauigkeit</th>
                <th className="border border-neutral-300 px-3 py-2">Ø Reaktionszeit / Delta</th>
                <th className="border border-neutral-300 px-3 py-2">Aktion</th>
              </tr>
            </thead>
            <tbody>
              {group.modules.map((mod) => {
                const stats = computeModuleStats(sessions, mod.id);
                return (
                  <tr key={mod.id} className="border-t border-neutral-200">
                    <td className="border border-neutral-300 px-3 py-2">
                      <div className="font-medium">{mod.name}</div>
                      <div className="text-xs text-neutral-600">{mod.shortDescription}</div>
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 text-xs">{mod.category}</td>
                    <td className="border border-neutral-300 px-3 py-2 text-xs">
                      Phase {mod.phase}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 text-xs uppercase">
                      {mod.status}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 font-mono text-xs">
                      {stats.sessionsCount}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 font-mono text-xs">
                      {stats.highScore ?? '–'}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 font-mono text-xs">
                      {stats.avgAccuracyPercent === null
                        ? '–'
                        : `${stats.avgAccuracyPercent.toFixed(1)} %`}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2 font-mono text-xs">
                      {stats.avgDeltaMs === null ? '–' : `${stats.avgDeltaMs.toFixed(1)} ms`}
                    </td>
                    <td className="border border-neutral-300 px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onOpenModule(mod.id)}
                        className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
                      >
                        Öffnen
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>)}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Letzte Sessions</h3>
          {sessions.length > 0 && (
            <button
              type="button"
              onClick={() => clearSessions()}
              className="border border-neutral-400 px-2.5 py-1 text-xs hover:bg-neutral-100"
            >
              Alle Sessions löschen
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-neutral-300 text-xs">
            <thead>
              <tr className="bg-neutral-100 text-left uppercase text-neutral-600">
                <th className="border border-neutral-300 px-2.5 py-1.5">Datum</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Modul</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Score</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Genauigkeit</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Ø RT / Delta</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Dauer</th>
                <th className="border border-neutral-300 px-2.5 py-1.5">Aktion</th>
              </tr>
            </thead>
            <tbody>
              {recentSessions.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="border border-neutral-300 px-3 py-4 text-center text-neutral-500"
                  >
                    Noch keine Trainingssessions gespeichert.
                  </td>
                </tr>
              ) : (
                recentSessions.map((session) => {
                  const mod = getModuleById(session.moduleId);
                  return (
                    <tr key={session.id} className="border-t border-neutral-200">
                      <td className="border border-neutral-300 px-2.5 py-1.5">
                        {formatDateTime(session.endedAt)}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5">
                        {mod ? mod.name : session.moduleId}
                        {session.metrics.custom?.endless === true && (
                          <span className="ml-1.5 border border-neutral-400 px-1 text-[10px]">
                            Unendlich
                          </span>
                        )}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {session.score}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {session.metrics.accuracyPercent.toFixed(1)} %
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {session.metrics.avgDeltaMs === null
                          ? '–'
                          : `${session.metrics.avgDeltaMs.toFixed(1)} ms`}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5 font-mono">
                        {formatDuration(session.durationMs)}
                      </td>
                      <td className="border border-neutral-300 px-2.5 py-1.5">
                        <button
                          type="button"
                          onClick={() => deleteSession(session.id)}
                          className="border border-neutral-400 px-2 py-0.5 hover:bg-neutral-100"
                        >
                          Löschen
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
