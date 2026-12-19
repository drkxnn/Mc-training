import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';

export function AimTrackingView({ module }: ModuleViewProps) {
  const sessions = useAppStore((s) => s.sessions);
  const stats = computeModuleStats(sessions, module.id);

  return (
    <section className="space-y-4">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{module.name}</h2>
          <span className="border border-neutral-400 px-2 py-0.5 text-xs uppercase">
            {module.status}
          </span>
          <span className="border border-neutral-300 px-2 py-0.5 text-xs">
            Phase {module.phase}
          </span>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      <div className="border border-neutral-300 bg-neutral-50 p-3 text-sm">
        <p className="font-medium">Phase-2-Stub (geplant)</p>
        <p className="mt-1 text-neutral-700">
          Dieses Modul wird in Phase 2 um eine 3D-Ansicht mit Pointer-Lock-Kamera und eigener{' '}
          <code>engine.ts</code> erweitert.
        </p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Geplante Kernfunktionen</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-neutral-800">
          {module.plannedFeatures.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      </div>

      <div className="text-xs text-neutral-600">
        Gespeicherte Sessions: {stats.sessionsCount} | Highscore: {stats.highScore ?? '–'} |
        Version: {module.version}
      </div>
    </section>
  );
}
