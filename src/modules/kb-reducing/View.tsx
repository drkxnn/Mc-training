import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { arenaOptions } from '../../core/render/roundRun';
import { ReduceRun, jumpLabel } from './engine';

export function View() {
  const config = useModeConfig('kb-reducing');
  const controller = useMemo(() => new TrainingController(read => new ReduceRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'KB REDUCING', rows: [
      ['Ø KB', run.distances.value?.toFixed(2) ?? '–'], ['Beste Serie', run.bestStreak],
      ['Peak CPS', run.peakCps], !run.stationary && ['Erfolge', run.wins + '/' + run.attempts],
    ] }}
    summary={run.stationary ? <strong>Ø KB {run.distances.value?.toFixed(2) ?? '–'} · Beste Serie {run.bestStreak} · {run.peakCps} CPS</strong>
      : <strong>{run.wins}/{run.attempts} Erfolge</strong>}>
    {!run.stationary && <>
      <strong>{run.countdown > 0 ? config.rhythm === 'signal' ? 'Impuls in ' + run.countdown + ' T' : 'Bot im Anlauf' : 'Impuls'}</strong>
      <div>{config.mode === 'jump-reset' ? jumpLabel(run.delta) : config.mode === 'hitselect' ?
        'Combo ' + run.combo + '/3' : run.impactClicks + ' Klicks im Treffer-Tick'}</div>
    </>}
    {run.sample && <div>KB {run.sample.actual.toFixed(2)} · {run.sample.saved.toFixed(2)} Blöcke gespart</div>}
    <div>{run.feedback}</div>
  </TrainingViewport>;
}
