import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { trainingGroups } from '../core/registry/moduleRegistry';
import { useAppStore } from '../core/storage/appStore';
import type { AppPageId, NavigationTarget } from '../core/types';

export interface ShellProps {
  activeTarget: NavigationTarget;
  onNavigate: (target: NavigationTarget) => void;
  children: ReactNode;
}

const MAIN_PAGES: readonly { id: AppPageId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'playlists', label: 'Warmup-Playlists' },
  { id: 'replays', label: 'Gespeicherte Replays' },
  { id: 'diagnostics', label: 'Diagnostics (Live-Test)' },
  { id: 'settings', label: 'Einstellungen' },
];

function isPageActive(target: NavigationTarget, pageId: AppPageId): boolean {
  return target.type === 'page' && target.pageId === pageId;
}

function isModuleActive(target: NavigationTarget, moduleId: string): boolean {
  return target.type === 'module' && target.moduleId === moduleId;
}

export function Shell({ activeTarget, onNavigate, children }: ShellProps) {
  const developerMode = useAppStore(s => s.settings.developerMode);

  return (
    <div className="flex min-h-screen bg-[var(--page)] text-neutral-900">
      <aside className="w-64 shrink-0 border-r border-neutral-300 bg-neutral-50 p-4">
        <div className="border-b border-neutral-300 pb-3">
          <h1 className="text-base font-bold">MC 1.8.9 Trainer</h1>
          <p className="text-xs text-neutral-600">Phase 1 · Core &amp; Fundament</p>
          <div className="mt-2"><ThemeToggle /></div>
        </div>

        <nav className="mt-4 space-y-5 text-sm" aria-label="Hauptnavigation">
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Seiten
            </p>
            <ul className="space-y-1">
              {MAIN_PAGES.filter(p => p.id !== 'diagnostics' || developerMode).map((page) => {
                const active = isPageActive(activeTarget, page.id);
                return (
                  <li key={page.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate({ type: 'page', pageId: page.id })}
                      className={`w-full border px-2.5 py-1.5 text-left ${
                        active
                          ? 'border-neutral-500 bg-neutral-200 font-semibold'
                          : 'border-transparent hover:bg-neutral-100'
                      }`}
                    >
                      {page.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {trainingGroups.map(({ dimension, title, modules }) => <div key={dimension}>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              {title}
            </p>
            <ul className="space-y-1">
              {modules.map((mod) => {
                const active = isModuleActive(activeTarget, mod.id);
                return (
                  <li key={mod.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate({ type: 'module', moduleId: mod.id })}
                      className={`flex w-full items-center justify-between gap-2 border px-2.5 py-1.5 text-left ${
                        active
                          ? 'border-neutral-500 bg-neutral-200 font-semibold'
                          : 'border-transparent hover:bg-neutral-100'
                      }`}
                    >
                      <span className="truncate">{mod.name}</span>
                      <span className="shrink-0 text-[11px] uppercase text-neutral-500">
                        {mod.status}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>)}
        </nav>
      </aside>

      <main className="min-w-0 flex-1 p-6">{children}</main>
    </div>
  );
}
