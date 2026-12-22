import { smartBotLabels } from '../../core/physics/mc189/botAi';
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

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'BRIDGE FIGHT', rows: [
      ['Du', run.wins, 'blue'], ['Bot', run.losses, 'red'],
      ['Void-Kills', run.voidKills], ['Sprint-KB', run.sprintRate.toFixed(1) + ' %'],
      config.mode === 'timed' && ['Zeit', run.timeLeft.toFixed(1) + ' s', 'cyan'],
      config.mode !== 'timed' && config.mode !== 'endless' && ['Ziel', run.goal],
      config.smartBotAi && ['Stufe', smartBotLabels[config.smartBotSkill ?? 'advanced']],
    ] }}
    summary={<>
      <strong>Du {run.wins} · Bot {run.losses} · {config.mode === 'timed' ? run.timeLeft.toFixed(1) + ' s übrig'
      : config.mode === 'endless' ? 'Unendlich' : 'bis ' + run.goal}</strong>
      <div>{run.voidKills} Void-Kills · {run.sprintRate.toFixed(1)} % Sprint-KB</div>
    </>}>
    <div>Abstand {run.lastDistance?.toFixed(2) ?? '–'} Blöcke</div>
    <div>{run.feedback} {run.sim.player.hurtTime > 0 && 'Gegentreffer'}</div>
  </TrainingViewport>;
}
