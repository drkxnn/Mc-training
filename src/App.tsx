import { useState } from 'react';
import { getModuleById } from './core/registry/moduleRegistry';
import type { NavigationTarget } from './core/types';
import { DashboardPage } from './pages/DashboardPage';
import { PlaylistsPage } from './pages/PlaylistsPage';
import { Replays } from './modules/replays/View';
import { OpenReplay } from './ui/ReplaySave';
import { useAppStore } from './core/storage/appStore';
import { SettingsPage } from './pages/SettingsPage';
import { DiagnosticsView } from './ui/DiagnosticsView';
import { Shell } from './ui/Shell';
import { ModuleHubShell } from './core/ui/ModuleHubShell';

if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dev') === '1') {
  useAppStore.getState().updateSettings({ developerMode: true });
}

export function App() {
  const developerMode = useAppStore(s => s.settings.developerMode);
  const [activeTarget, setActiveTarget] = useState<NavigationTarget>({
    type: 'page',
    pageId: 'dashboard',
  });

  const renderContent = () => {
    if (activeTarget.type === 'page') {
      switch (activeTarget.pageId) {
        case 'replays':
          return <Replays initialId={activeTarget.replayId} />;
        case 'playlists':
          return <PlaylistsPage />;
        case 'dashboard':
          return (
            <DashboardPage
              onOpenModule={(moduleId) => setActiveTarget({ type: 'module', moduleId })}
            />
          );
        case 'diagnostics':
          return developerMode ? <DiagnosticsView /> : <SettingsPage />;
        case 'settings':
          return <SettingsPage />;
      }
    }

    const activeModule = getModuleById(activeTarget.moduleId);
    if (!activeModule) {
      return (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Modul nicht gefunden</h2>
          <p className="text-sm text-neutral-600">
            Kein Modul mit der ID <code>{activeTarget.moduleId}</code> registriert.
          </p>
        </section>
      );
    }

    if (activeModule.id === 'custom-scenarios') return <activeModule.Component module={activeModule} />;
    return <ModuleHubShell key={activeModule.id} module={activeModule} />;
  };

  return (
    <Shell activeTarget={activeTarget} onNavigate={target => {
      if (useAppStore.getState().playlistRun) useAppStore.getState().stopPlaylist();
      setActiveTarget(target);
    }}>
      <OpenReplay.Provider value={replayId => {
        if (useAppStore.getState().playlistRun) useAppStore.getState().stopPlaylist();
        setActiveTarget({ type: 'page', pageId: 'replays', replayId });
      }}>
        {renderContent()}
      </OpenReplay.Provider>
    </Shell>
  );
}

export default App;
