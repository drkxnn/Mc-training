import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { ms, seconds, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { useAppStore } from '../../core/storage/appStore';
import { BridgeRun, GOAL, resetCode, START } from './engine';

export function BridgeRhythmView() {
  const config = useModeConfig('bridge-rhythm');
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => new TrainingController(read => new BridgeRun(config, read), {
    blockColor: (_, b) => b === GOAL ? 0x3fa85b : b === START ? 0xa8c0d4 : 0x7ea9cc,
  }, [resetCode(keys)]), [config, keys]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'BRIDGING', rows: [
      ['Blöcke', run.streak], ['Tempo', run.liveSpeed.toFixed(2) + ' B/s'],
      ['Zeit', seconds(run.raceStart === undefined ? run.elapsed : run.raceMs), 'cyan'],
      config.mode === 'target-race' && !config.raceEndless && ['Ziel', config.distance + ' Blöcke'],
      ['Bestzeit', run.bestMs ? seconds(run.bestMs) : '–', 'gold'],
    ] }}
    summary={<>
      <strong>{run.streak} Blöcke · {run.liveSpeed.toFixed(2)} Blöcke/s · {seconds(run.elapsed)}</strong>
      {config.mode === 'target-race' && !config.raceEndless && <div>Ziel {config.distance} Blöcke · Bestzeit {run.bestMs ? seconds(run.bestMs) : '–'}</div>}
    </>}>
    <div>Yaw {run.sim.player.yaw.toFixed(1)}° · Pitch {run.sim.player.pitch.toFixed(1)}°</div>
    {run.raceStart === undefined ? <div>Ersten Block setzen · {config.axis === 'straight' ? '0° / 81°' : '45° / 78°'}</div>
      : <div>Block → Loslassen {ms(run.last?.placeToUnsneakMs)} {config.mode === 'paced-bridge' && '· Takt ' + ms(run.last?.beatDeltaMs)}</div>}
    {run.timeline < run.bannerUntil && <div>{run.lastFall || run.lastError}</div>}
  </TrainingViewport>;
}
