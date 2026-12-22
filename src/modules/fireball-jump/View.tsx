import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { ms, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { arenaOptions } from '../../core/render/roundRun';
import { JumpRun } from './engine';
import { TntTimer } from '../TntTimer';

export function View() {
  const config = useModeConfig('fireball-jump');
  const controller = useMemo(() => new TrainingController(read => new JumpRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: run.tnt ? 'TNT JUMP' : 'FIREBALL JUMP', rows: [
      ['Lücke', run.gap], ['Höhe', '+' + run.height], ['Erfolge', run.wins + '/' + run.attempts],
      ['Serie', run.streak], ['Quote', run.rate.toFixed(1) + ' %'],
    ] }}
    summary={<strong>Lücke {run.gap} · Höhe +{run.height} · {run.wins}/{run.attempts} erfolgreich</strong>}>
    <TntTimer charges={run.sim.primedTnt} />
    <div>Absprung → {run.tnt ? 'Explosion' : 'Einschlag'} {ms(run.deltaMs)} · Pitch {(run.pitch ?? run.sim.player.pitch).toFixed(1)}°</div>
    <div>Weite {run.distance.toFixed(2)} · Höhe {run.peak.toFixed(2)}</div>
    {run.last && <div>{run.feedback} · {run.last}</div>}
  </TrainingViewport>;
}
