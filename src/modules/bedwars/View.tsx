import { useMemo } from 'react';
import { TrainingController } from '../../core/render/trainingController';
import { useModeConfig } from '../../core/ui/gameSession';
import { useTraining } from '../../ui/TrainingViewport';
import { BedwarsRun } from './engine';
import { BedwarsHud } from './Hud';
import { MatchReport } from './MatchReport';

export function View() {
  const config = useModeConfig('bedwars');
  const controller = useMemo(() => new TrainingController(read => new BedwarsRun(config, read),
    { showHitboxes: false }), [config]);
  const canvas = useTraining(controller);
  const { run, result, rematchSeconds } = controller;
  return <div className="game-scene">
    <canvas ref={canvas} aria-label="BedWars 1v1 · 3D-Training" tabIndex={0} />
    {rematchSeconds !== null && result ? <div className="bw-intermission">
      <div className="result-dialog">
        <strong role="status">{rematchSeconds ? 'Nächstes Match in ' + rematchSeconds + ' s' : 'Replay wird gespeichert …'}</strong>
        <MatchReport session={result} />
        <p>Mit <kbd>Enter</kbd> zur Auswertung und zum Replay</p>
      </div>
    </div> : <BedwarsHud controls={run} close={controller.dismissMenu} />}
  </div>;
}
