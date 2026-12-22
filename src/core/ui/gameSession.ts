import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { inputManager } from '../input/inputManager';
import type { DrillClock } from '../input/drillClock';
import type { TickRecorder } from '../physics/mc189';
import type { ReplayPlaybackState } from '../render/mc189Renderer';
import type { SessionResult } from '../types';
import type { ModeConfig } from './modeConfig';
import type { TrainingId } from './modeCatalog';

export interface RunOutcome {
  session?: SessionResult | null;
  recorder?: TickRecorder;
  error?: string | null;
  durationMs?: number;
}
export interface GameDriver {
  usesPointerLock: boolean;
  start(): void;
  pause(): void;
  resume(): void;
  finish(): void;
  dispose(): void;
  dismissMenu?(): boolean;
  showFail?(): void;
  stopFail?(): void;
}
export interface GameStatus extends RunOutcome {
  phase: string;
  replay?: boolean;
  canReplay?: boolean;
}
type Report = (status: GameStatus) => void;

interface Session {
  id: string;
  config: object;
  preview: boolean;
  connect: (driver: GameDriver) => void;
  report: Report;
}
export const GameSession = createContext<Session | null>(null);

export function useModeConfig<K extends TrainingId>(id: K) {
  const session = useContext(GameSession);
  if (!session || session.id !== id) throw new Error('Modus passt nicht zum aktiven Training.');
  return session.config as ModeConfig<K>;
}

// All drivers are mounted inside the initiating gesture. Deferring just the
// binding by one microtask skips React StrictMode's throwaway mount. Never
// request a lock or spawn a second render loop for a discarded canvas.
export function useGameDriver(bind: (report: Report) => GameDriver) {
  const session = useContext(GameSession);
  const binding = useRef(bind);
  useLayoutEffect(() => {
    if (!session) return;
    let cancelled = false, driver: GameDriver | undefined;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        driver = binding.current(status => { if (!cancelled) session.report(status); });
        session.connect(driver);
      } catch {
        session.report({ phase: 'failed', error: 'Das Training konnte nicht starten. Prüfe bei 3D-Modulen, ob WebGL 2 verfügbar ist.' });
      }
    });
    return () => {
      cancelled = true;
      driver?.dispose();
    };
  }, [session]);
}

interface Snapshot {
  phase: string;
  summary: { savedSession: SessionResult | null; durationMs: number } | null;
  validationError?: string | null;
  pointerLockError?: string | null;
  replay?: ReplayPlaybackState | null;
  canReplayLastFail?: boolean;
}
interface Engine<S extends Snapshot> {
  getSnapshot(): S;
  subscribe(listener: (s: S) => void): () => void;
  finishEarly(): void;
  dispose(): void;
  recorder?: TickRecorder;
  clock?: DrillClock;
  pause?(): void;
  resume?(): void;
  startFailReplay?(): void;
  stopFailReplay?(): void;
}

export function useDrill<S extends Snapshot>(engine: Engine<S>, setup: () => void, start: () => void) {
  const [snapshot, set] = useState(() => engine.getSnapshot());
  useGameDriver(report => {
    try { setup(); } catch (error) { engine.dispose(); throw error; }
    const unsubscribe = engine.subscribe(s => {
      set(s);
      report({
        phase: s.phase !== 'finished' && engine.clock?.paused ? 'paused' : s.phase,
        error: s.pointerLockError || s.validationError,
        session: s.summary?.savedSession,
        durationMs: s.summary?.durationMs,
        recorder: engine.recorder,
        canReplay: !!s.canReplayLastFail,
        replay: !!s.replay?.active,
      });
    });
    return {
      usesPointerLock: !engine.clock,
      start,
      pause() {
        if (engine.clock) {
          engine.clock.pause();
          inputManager.setTrainingActive(false);
        } else engine.pause?.();
      },
      resume() {
        if (engine.clock) {
          engine.clock.resume();
          inputManager.setTrainingActive(true);
        } else if (engine.getSnapshot().replay?.active) engine.stopFailReplay?.();
        else start();
      },
      finish() { engine.finishEarly(); },
      showFail: () => engine.startFailReplay?.(),
      stopFail: () => engine.stopFailReplay?.(),
      dispose() { unsubscribe(); engine.dispose(); },
    };
  });
  return snapshot;
}
