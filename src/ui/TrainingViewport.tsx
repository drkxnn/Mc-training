import { useContext, useReducer, useRef, type ReactNode, type RefObject } from 'react';
import { Crosshair } from './Crosshair';
import { McHotbar } from '../core/ui/McHotbar';
import { IngameScoreboard, useIngameScoreboard, type ScoreboardData } from '../core/ui/IngameScoreboard';
import { GameSession, useGameDriver } from '../core/ui/gameSession';
import type { Hotbar } from '../core/ui/hotbar';
import type { ReplayPlaybackState } from '../core/render/mc189Renderer';
import type { TrainingController, TrainingRun } from '../core/render/trainingController';

export function useTraining<R extends TrainingRun>(controller: TrainingController<R>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, refresh] = useReducer(n => n + 1, 0);
  const session = useContext(GameSession);
  useGameDriver(report => {
    controller.persistResult = !session?.preview;
    const dispose = controller.bind(canvas.current!, () => {
      refresh();
      report({
        phase: controller.phase,
        session: controller.result ?? null,
        durationMs: controller.run.progress.elapsedMs,
        error: controller.error,
        recorder: controller.run.recorder,
        replay: controller.replay?.active,
        canReplay: !!controller.run.lastFailClip,
      });
    });
    return { usesPointerLock: true, start: controller.start, pause: controller.pause, resume: controller.start,
      finish: controller.finish, dismissMenu: controller.dismissMenu,
      showFail: controller.startFailReplay, stopFail: controller.stopFailReplay, dispose };
  });
  return canvas;
}

interface SceneProps {
  canvas: RefObject<HTMLCanvasElement | null>;
  children: ReactNode;
  scoreboard: ScoreboardData;
  summary: ReactNode;
  hotbar: Hotbar;
  replay?: ReplayPlaybackState | null;
  repeat?: () => void;
  close?: () => void;
}

export function GameCanvas({ canvas, hotbar, children, scoreboard, summary, replay, repeat, close }: SceneProps) {
  const showBoard = useIngameScoreboard();
  return <div className="game-scene">
    <canvas ref={canvas} aria-label="3D-Training" tabIndex={0} />
    <div className="pointer-events-none absolute inset-0 text-xs tabular-nums">
      <Crosshair />
      {replay?.active ? <div className="game-hud pointer-events-auto">
        <strong>Zeitlupe · 0,25× · Tick {replay.currentTick}</strong>
        <div>{replay.eventsLine}</div>
        <div className="mt-2 flex gap-2">
          <button type="button" className="hub-btn small" onClick={repeat}>Wiederholen</button>
          <button type="button" className="hub-btn small" onClick={close}>Zurück zur Pause</button>
        </div>
      </div> : <>
        <McHotbar {...hotbar} />
        {showBoard && <IngameScoreboard {...scoreboard} />}
        <div className="game-hud">{!showBoard && summary}{children}</div>
      </>}
    </div>
  </div>;
}

export function TrainingViewport<R extends TrainingRun>({ controller, canvas, children, scoreboard, summary }: {
  controller: TrainingController<R>;
  canvas: ReturnType<typeof useTraining>;
} & Pick<SceneProps, 'children' | 'scoreboard' | 'summary'>) {
  return <GameCanvas canvas={canvas} hotbar={controller.run.hotbar} replay={controller.replay}
    scoreboard={scoreboard} summary={summary}
    repeat={controller.restartFailReplay} close={controller.stopFailReplay}>{children}</GameCanvas>;
}

export const ms = (value?: number | null) => value == null ? '–' : Math.round(value) + ' ms';
export const seconds = (value: number) => (Math.max(0, value) / 1000).toFixed(1) + ' s';
