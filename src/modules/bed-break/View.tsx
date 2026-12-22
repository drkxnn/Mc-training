import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { BedRun } from './engine';
import { clock } from '../../core/render/roundRun';

export function View() {
  const config = useModeConfig('bed-break');
  const controller = useMemo(() => new TrainingController(read => new BedRun(config, read)), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'BED BREAK', rows: [
      ['Zeit', clock(run.elapsed), 'cyan'], ['Betten', run.wins + '/' + run.attempts],
      ['Serie', run.streak], ['Quote', run.rate.toFixed(1) + ' %'],
    ] }}
    summary={<strong>{clock(run.elapsed)} · {run.wins}/{run.attempts} Betten</strong>}>
    {!run.started && <div>{config.spawnMode === 'high_island' ? 'Zum Start herunterspringen' : 'Graue Startlinie überqueren'}</div>}
    {run.pressure && <div>{run.secured ? 'Block-In geschlossen' : 'Ungeschützt'} · {!run.started ? 'Bot wartet' :
      run.rushIn ? 'Rush in ' + (run.rushIn / 20).toFixed(1) + ' s' : 'Bot in ' + run.botDistance.toFixed(1) + ' Blöcken'}</div>}
    {run.sim.breaking.progress && <div>Abbau {Math.floor(run.sim.breaking.progress.curBlockDamageMP * 100)} %</div>}
    <div>{run.feedback}</div>
  </TrainingViewport>;
}
