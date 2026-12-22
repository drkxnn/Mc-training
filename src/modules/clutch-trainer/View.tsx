import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { ms, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { useAppStore } from '../../core/storage/appStore';
import { arenaOptions } from '../../core/render/roundRun';
import { ClutchRun, retryCode } from './engine';

export function View() {
  const config = useModeConfig('clutch-trainer');
  const keys = useAppStore(s => s.keybinds);
  const retry = retryCode(keys);
  const controller = useMemo(() => new TrainingController(read => new ClutchRun(config, read, retry), arenaOptions, [retry]), [config, retry]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'CLUTCH', rows: [
      ['Saves', run.wins + '/' + run.attempts],
      ['Serie', run.streak], ['Quote', run.rate.toFixed(1) + ' %'],
    ] }}
    summary={<strong>{run.wins} Saves aus {run.attempts} Versuchen</strong>}>
    {run.drop ? <>
      <strong>{run.confirmation ? 'Geschafft' : run.countdown ? 'Start in ' + run.countdown + ' T' : 'Fall'} · {(run.sim.player.posY - 1).toFixed(2)} Blöcke</strong>
      <div>Setzen → {config.mode === 'water-mlg' ? 'Landung' : 'Griff'} {run.lastLanding || '–'}</div>
    </> : <>
      <strong>{run.ready ? 'Bereit' : 'Clutch'} · nach {run.side === 1 ? 'links' : 'rechts'}</strong>
      <div>{run.placed}/3 Blöcke · Stabil {run.stable}/10 · Reaktion {ms(run.reactionMs)}</div>
    </>}
    <div>{run.feedback}</div>
  </TrainingViewport>;
}
