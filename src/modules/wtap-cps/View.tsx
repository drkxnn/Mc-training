import { playlistConfig } from '../../core/playlists/runtime';
import { computeModuleStats, useAppStore } from '../../core/storage/appStore';
import type { ModuleViewProps } from '../../core/types';
import { useWtapCpsConfigStore } from './configStore';
import { CpsView } from './CpsView';
import { CombatView } from './CombatView';

export function WtapCpsView({ module }: ModuleViewProps) {
  const config = playlistConfig('wtap-cps', useWtapCpsConfigStore((s) => s.config));
  const updateConfig = useWtapCpsConfigStore((s) => s.updateConfig);
  const sessions = useAppStore((s) => s.sessions);
  const moduleStats = computeModuleStats(sessions, module.id);

  return (
    <section className="space-y-5">
      <header className="border-b border-neutral-300 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">[03] COMBAT // W-TAP &amp; CPS</h2>
            <span className="border border-neutral-500 px-2 py-0.5 text-xs uppercase">
              {module.status}
            </span>
            <span className="border border-neutral-300 px-2 py-0.5 text-xs font-mono">
              v{module.version}
            </span>
          </div>
          <div className="text-xs text-neutral-600">
            Runs: <strong className="font-mono">{moduleStats.sessionsCount}</strong> · Best Score:{' '}
            <strong className="font-mono">{moduleStats.highScore ?? '–'}</strong> · Ø Genauigkeit:{' '}
            <strong className="font-mono">
              {moduleStats.avgAccuracyPercent === null
                ? '–'
                : `${moduleStats.avgAccuracyPercent.toFixed(1)} %`}
            </strong>
          </div>
        </div>
        <p className="mt-1 text-sm text-neutral-600">{module.shortDescription}</p>
      </header>

      {/* Sub-Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-neutral-300 pb-3">
        <button
          type="button"
          onClick={(e) => {
            updateConfig({ activeTab: 'combat-3d' });
            e.currentTarget.blur();
          }}
          className={`border px-3 py-1.5 text-xs font-medium ${
            config.activeTab === 'combat-3d'
              ? 'border-neutral-900 bg-neutral-900 text-white'
              : 'border-neutral-400 bg-white hover:bg-neutral-100'
          }`}
        >
          3D-Combat · W-Tap / S-Tap / Block-Hit
        </button>
        <button
          type="button"
          onClick={(e) => {
            updateConfig({ activeTab: 'cps-stability' });
            e.currentTarget.blur();
          }}
          className={`border px-3 py-1.5 text-xs font-medium ${
            config.activeTab === 'cps-stability'
              ? 'border-neutral-900 bg-neutral-900 text-white'
              : 'border-neutral-400 bg-white hover:bg-neutral-100'
          }`}
        >
          CPS-Stabilität &amp; Cursor-Drift
        </button>
      </div>

      {config.activeTab === 'combat-3d' ? <CombatView /> : <CpsView />}
    </section>
  );
}
