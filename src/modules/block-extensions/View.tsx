import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { BlockExtensionsRun, needsSideWall } from './engine';

export function View() {
  const config = useModeConfig('block-extensions');
  const controller = useMemo(() => new TrainingController(read => new BlockExtensionsRun(config, read)), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'EXTENSIONS', rows: [
      ['Lücke', run.gap + ' Blöcke'], ['Saves', run.wins + '/' + run.attempts],
      ['Serie', run.streak], ['Quote', run.rate.toFixed(1) + ' %'],
    ] }}
    summary={<strong>{run.gap} Blöcke · {run.wins} Saves aus {run.attempts} Versuchen</strong>}>
    <div>{run.placed} gesetzt · {run.peakCps} CPS · Stabil {run.stable}/4</div>
    {run.confirmation ? 'Gerettet' : run.feedback || (needsSideWall(run.gap, config.heightOffset) && 'Blaue Seitenwand nutzen')}
  </TrainingViewport>;
}
