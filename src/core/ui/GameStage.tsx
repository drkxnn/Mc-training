import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { formatInputCode, inputManager } from '../input/inputManager';
import { useAppStore } from '../storage/appStore';
import type { ModuleContract } from '../types';
import { Dialog, Icon } from './HubElements';
import { GameSession, type GameDriver, type GameStatus, type RunOutcome } from './gameSession';
import type { ModePreview, TrainingId } from './modeCatalog';
import { launchConfig, modeKey } from './modeConfig';
import { ModuleSettingsModal } from './ModuleSettingsModal';

export interface GameStageProps {
  module: ModuleContract;
  mode: ModePreview;
  onFinish: (result: RunOutcome) => void;
  onExit: () => void;
  playlist?: boolean;
  progress?: ReactNode;
  preview?: boolean;
  children?: ReactNode;
}

function requestFullscreen(stage: HTMLElement | null) {
  if (!stage || document.fullscreenElement || !useAppStore.getState().settings.autoBrowserFullscreen) return;
  // The fixed stage remains fully playable without the optional browser API.
  try { void stage.requestFullscreen?.()?.catch(() => {}); } catch { /* Unsupported browser. */ }
}

export function GameStage(props: GameStageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const [generation, restart] = useState(0);
  useLayoutEffect(() => {
    const node = stage.current!;
    const root = document.getElementById('root');
    const wasInert = root?.inert ?? false;
    const focus = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (root) root.inert = true;
    node.focus({ preventScroll: true });
    return () => {
      if (document.fullscreenElement === node) void document.exitFullscreen().catch(() => {});
      document.body.style.overflow = overflow;
      if (root) root.inert = wasInert;
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<div ref={stage} className="game-stage" tabIndex={-1} aria-label={props.mode.title}>
    {props.progress && <div className="playlist-progress">{props.progress}</div>}
    <ActiveGame key={generation} {...props} stage={stage} restart={() => restart(n => n + 1)} />
  </div>, document.body);
}

function ActiveGame({ module, mode, children, preview = false, onExit, onFinish, playlist, stage, restart }:
  GameStageProps & { stage: RefObject<HTMLDivElement | null>; restart: () => void }) {
  const driver = useRef<GameDriver | null>(null);
  const status = useRef<GameStatus>({ phase: 'idle' });
  const done = useRef(false);
  const [screen, change] = useState<'game' | 'paused' | 'settings' | 'error'>('game');
  const [error, setError] = useState('');
  const key = useAppStore(s => s.keybinds.restartRun);
  const custom = module.id === 'custom-scenarios';
  const id = module.id as TrainingId;
  const [session] = useState(() => ({
    id: module.id,
    preview,
    config: custom ? {} : launchConfig(id, mode.id, useAppStore.getState().modeOptions[modeKey(id, mode.id)] ?? {}),
    connect(game: GameDriver) {
      driver.current = game;
      if (status.current.error) return;
      game.start();
      if (!game.usesPointerLock) requestFullscreen(stage.current);
    },
    report(next: GameStatus) {
      if (done.current) return;
      const previous = status.current;
      status.current = next;
      if (next.phase === 'finished') {
        done.current = true;
        onFinish(next);
      } else if (next.error && (next.phase === 'failed' || next.phase === 'idle' || next.phase === 'paused')) {
        setError(next.error);
        change('error');
      } else if (next.replay) {
        change('game');
      } else if (next.phase === 'paused' && (previous.phase !== 'paused' || previous.replay)) {
        change('paused');
      } else if (next.phase === 'running' && previous.phase !== 'running') {
        // Fullscreen consumes the gesture, including the fallback if raw input was rejected.
        if (driver.current?.usesPointerLock) requestFullscreen(stage.current);
        change('game');
      }
    },
  }));

  useLayoutEffect(() => {
    inputManager.setOverlayActive(screen !== 'game');
    return () => inputManager.setOverlayActive(false);
  }, [screen]);

  useLayoutEffect(() => {
    function pause() {
      if (screen !== 'game' || done.current) return;
      if (status.current.replay) return driver.current?.stopFail?.();
      driver.current?.pause();
      change('paused');
    }
    function keyDown(e: KeyboardEvent) {
      if (e.repeat || e.isComposing || screen === 'settings') return;
      if (e.code === 'Escape' && screen === 'game') {
        if (status.current.replay) return;
        e.preventDefault();
        if (driver.current?.dismissMenu?.()) {
          e.stopPropagation();
          return;
        }
        pause();
      } else if (screen === 'paused' && e.code === key) {
        e.preventDefault();
        restart();
      }
    }
    function fullscreenChanged() {
      if (!document.fullscreenElement) pause();
    }
    function visibility() { if (document.hidden) pause(); }
    window.addEventListener('keydown', keyDown, true);
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => {
      window.removeEventListener('keydown', keyDown, true);
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
    };
  }, [screen, key, restart]);

  function resume() {
    if (error && status.current.phase === 'idle') return restart();
    setError('');
    change('game');
    driver.current?.resume();
    if (!driver.current?.usesPointerLock) requestFullscreen(stage.current);
  }
  function finish() {
    if (!driver.current || status.current.phase === 'idle' || status.current.phase === 'failed') onExit();
    else driver.current.finish();
  }
  const Component = module.Component;
  return <GameSession.Provider value={session}>
    {children ?? <Component module={module} />}
    {(screen === 'paused' || screen === 'error') && <Dialog title={screen === 'error' ? 'Start unterbrochen' : 'Pausiert'}
      close={resume} dismissible={false} className="pause-dialog">
      <div className="dialog-body">
        <p className="subtle">{mode.title}</p>
        {error && <p role="alert" className="hub-error">{error}</p>}
        <div className="pause-actions">
          {driver.current && status.current.phase !== 'failed' && <button className="hub-btn primary" onClick={resume}>
            <Icon name="play" />{error ? 'Erneut versuchen' : 'Fortsetzen'}</button>}
          <button className="hub-btn" onClick={restart}><Icon name="restart" />Neu starten ({formatInputCode(key)})</button>
          <button className="hub-btn" onClick={() => change('settings')}><Icon name="settings" />Einstellungen</button>
          {status.current.canReplay && <button className="hub-btn" onClick={() => driver.current?.showFail?.()}>
            <Icon name="video" />Letzten Fehler ansehen</button>}
          <button className="hub-btn quiet" onClick={finish}>{preview ? 'Zum Editor zurück' : 'Beenden & Auswerten'}</button>
          {playlist && <button className="hub-btn quiet" onClick={onExit}>Schritt überspringen</button>}
        </div>
      </div>
    </Dialog>}
    {screen === 'settings' && (custom || playlist
      ? <PauseSettings close={() => change('paused')} playlist={playlist} />
      : <ModuleSettingsModal id={id} mode={mode} close={() => change('paused')} restart={restart} />)}
  </GameSession.Provider>;
}

// Scenario rules and playlist goals belong to their respective editors.
function PauseSettings({ close, playlist }: { close: () => void; playlist?: boolean }) {
  const audio = useAppStore(s => s.settings.audio);
  const update = useAppStore(s => s.updateAudioSettings);
  return <Dialog title="Einstellungen" className="settings-dialog" close={close}>
    <div className="dialog-body">
      <p className="subtle">{playlist ? 'Die Playlist legt das Laufziel fest.' : 'Die Regeln dieses Drills legst du im Editor fest.'}
        {' '}Die Audioeinstellungen gelten für alle Trainings.</p>
      <label className="option-toggle"><input type="checkbox" checked={audio.enabled}
        onChange={e => update({ enabled: e.target.checked })} />Ton aktivieren</label>
      <label><span>Lautstärke <output>{Math.round(audio.masterVolume * 100)} %</output></span>
        <input type="range" min={0} max={100} disabled={!audio.enabled} value={Math.round(audio.masterVolume * 100)}
          onChange={e => update({ masterVolume: e.target.valueAsNumber / 100 })} /></label>
    </div>
    <footer className="dialog-actions"><button className="hub-btn" onClick={close}>Zurück zur Pause</button></footer>
  </Dialog>;
}
