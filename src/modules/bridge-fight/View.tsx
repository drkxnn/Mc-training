import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { arenaOptions } from '../../core/render/roundRun';
import { FightRun } from './engine';

export function View() {
  const config = useModeConfig('bridge-fight');
  const controller = useMemo(() => new TrainingController(read => new FightRun(config, read), arenaOptions), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}>
    <strong>Du {run.wins} · Bot {run.losses} · {config.mode === 'timed' ? run.timeLeft.toFixed(1) + ' s übrig'
      : config.mode === 'endless' ? 'Unendlich' : 'bis ' + run.goal}</strong>
    <div>{run.voidKills} Void-Kills · {run.sprintRate.toFixed(1)} % Sprint-KB · {run.lastDistance?.toFixed(2) ?? '–'} Blöcke</div>
    <div>{run.feedback} {run.sim.player.hurtTime > 0 && 'Gegentreffer'}</div>
  </TrainingViewport>;
}
