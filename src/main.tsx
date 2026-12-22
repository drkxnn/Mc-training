import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './core/ui/hub.css';
import './core/ui/ingameScoreboard.css';
import './ui/layout.css';
import './modules/bedwars/bedwars.css';
import App from './App';
import { soundEngine } from './core/audio/soundEngine';
import { inputManager } from './core/input/inputManager';
import { useAppStore } from './core/storage/appStore';

function syncCoreWithStore(): void {
  const { settings, keybinds } = useAppStore.getState();
  document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  inputManager.setKeybinds(keybinds);
  inputManager.setOptions({
    ignoreKeyRepeat: settings.ignoreKeyRepeat,
    preventContextMenuDuringTraining: settings.preventContextMenuDuringTraining,
  });
  soundEngine.setSettings(settings.audio);
}

inputManager.start();
syncCoreWithStore();
useAppStore.subscribe(() => {
  syncCoreWithStore();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
