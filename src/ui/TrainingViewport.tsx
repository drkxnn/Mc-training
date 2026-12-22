import { Crosshair } from './Crosshair';
import { McHotbar } from '../core/ui/McHotbar';
import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { formatInputCode } from '../core/input/inputManager';
import { useAppStore } from '../core/storage/appStore';
import { ReplaySave } from './ReplaySave';
import { FullscreenButton, useScenePhase } from './ModuleViewport';
import type { TrainingController, TrainingRun } from '../core/render/trainingController';

export function useTraining<R extends TrainingRun>(controller: TrainingController<R>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [, refresh] = useReducer(n => n + 1, 0);
  useEffect(() => controller.bind(canvas.current!, refresh), [controller]);
  return canvas;
}

export function TrainingViewport<R extends TrainingRun>({ controller, canvas, children }: {
  controller: TrainingController<R>;
  canvas: ReturnType<typeof useTraining>;
  children: ReactNode;
}) {
  const { phase, active, error, replay, run } = controller;
  const scene = useScenePhase(phase, replay?.active);
  const restartKey = useAppStore(s => s.keybinds.restartRun);
  const hasReplay = !!run.lastFailClip;
  const replayKeyLabel = formatInputCode(controller.replayShortcut);
  return <>
    <div {...scene} className="relative border border-neutral-400">
      <canvas ref={canvas} tabIndex={0} aria-label="3D-Training" className="block h-[55vh] min-h-72 w-full" />
      <div className="pointer-events-none absolute inset-0 text-xs tabular-nums">
        <Crosshair />
        {!replay?.active && <>
          <McHotbar {...run.hotbar} />
          <div className="absolute left-2 top-2 max-w-[95%] bg-white/90 p-2 leading-5">{children}</div>
          {phase === 'paused' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 text-white">
              <div className="text-sm font-semibold uppercase tracking-wide">Pausiert</div>
              <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
                <button type="button" className="border border-white bg-white px-3 py-1 text-xs font-semibold text-neutral-900 hover:bg-neutral-200" onClick={controller.start}>
                  Fortsetzen
                </button>
                <FullscreenButton />
                <button type="button" className="border border-white px-3 py-1 text-xs hover:bg-white/10" onClick={controller.finish}>
                  Beenden &amp; Auswerten
                </button>
                {hasReplay && (
                  <button type="button" className="border border-amber-300 px-3 py-1 text-xs text-amber-200 hover:bg-white/10" onClick={controller.startFailReplay}>
                    Letzte 3s in 0.25× ({replayKeyLabel})
                  </button>
                )}
              </div>
              <div className="text-[11px] text-white/75">Esc oder Ende beendet &amp; wertet aus</div>
            </div>
          )}
          {phase !== 'running' && phase !== 'paused' && <div className="absolute inset-x-0 bottom-17 text-center">
            <span className="bg-white/90 p-1">Klick zum Starten</span>
          </div>}
        </>}
        {replay?.active && <div className="absolute inset-x-2 top-2 space-y-1 border border-neutral-800 bg-black/80 p-2 font-mono text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>
              0.25× FAIL-REPLAY · Tick T{replay.currentTick} ({replay.frameIndex + 1}/{replay.totalFrames})
              {run.lastFailReason ? ` · ${run.lastFailReason}` : ''}
            </strong>
            <span>{replay.playing ? 'Läuft (0.25×)' : 'Beendet'}</span>
          </div>
          <div className="text-[11px] text-amber-200">
            {replay.eventsLine || 'Keine Tick-Events bis hier'}
          </div>
          <div className="pointer-events-auto flex flex-wrap gap-2 pt-1 font-sans">
            <button type="button" className="border border-white bg-white px-2.5 py-0.5 text-neutral-900" onClick={controller.restartFailReplay}>
              Erneut 0.25×
            </button>
            <button type="button" className="border border-white px-2.5 py-0.5 text-white hover:bg-white/10" onClick={controller.stopFailReplay}>
              Replay schließen (Esc)
            </button>
          </div>
        </div>}
      </div>
      {error && <p role="alert" className="absolute inset-x-0 bottom-2 bg-white p-2 text-center text-xs text-red-700">{error}</p>}
    </div>
    {phase === 'finished' && <ReplaySave moduleId={controller.resultModuleId} recorder={run.recorder} />}
    <div className="flex flex-wrap items-center gap-3">
      {phase !== 'running' && !replay?.active && <button className="border px-3 py-1" onClick={controller.start}>
        {phase === 'paused' ? 'Weiter' : phase === 'finished' ? 'Erneut starten' : 'Starten'}
      </button>}
      {active && !replay?.active && <button className="border px-3 py-1" onClick={controller.finish}>Beenden &amp; Auswerten</button>}
      {hasReplay && !replay?.active && <button type="button" className="border border-neutral-800 px-3 py-1" onClick={controller.startFailReplay}>
        Letzte 3s in 0.25× ({replayKeyLabel})
      </button>}
      <span>{formatInputCode(restartKey)} startet den Versuch neu. Esc pausiert und gibt die Maus frei.</span>
    </div>
  </>;
}

export function TimingGraph({ label, samples }: { label: string; samples: (number | undefined)[] }) {
  const data = samples.filter((x): x is number => x !== undefined);
  const peak = data.reduce((a, b) => Math.max(a, b), 1);
  const points = data.map((v, i) => (4 + 592 * i / Math.max(data.length - 1, 1)) + ',' + (96 - 92 * v / peak));
  return <figure>
    <figcaption>{label} · {data.length ? '0 bis ' + Math.ceil(peak) + ' ms' : 'Keine Messwerte'}</figcaption>
    {!!points.length && <svg viewBox="0 0 600 100" className="w-full max-w-2xl border border-neutral-300" role="img" aria-label={label}>
      <polyline points={points.length === 1 ? points[0] + ' ' + points[0] : points.join(' ')}
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>}
  </figure>;
}

export const ms = (value?: number | null) => value == null ? '–' : Math.round(value) + ' ms';
