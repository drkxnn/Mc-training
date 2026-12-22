import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { useAppStore } from '../../core/storage/appStore';
import { formatInputCode } from '../../core/input/inputManager';
import { arenaOptions } from '../../core/render/roundRun';
import { ParkourRun, clock, resetKeys } from './engine';
import { TntTimer } from '../TntTimer';

export function View() {
  const config = useModeConfig('parkour-trainer');
  const keys = useAppStore(s => s.keybinds);
  const controller = useMemo(() => {
    const shortcuts = resetKeys(keys);
    return new TrainingController(read => new ParkourRun(config, read, shortcuts), arenaOptions, shortcuts);
  }, [config, keys]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}>
    <strong>{clock(run.elapsed)} · Checkpoint {run.checkpoint}/{run.course.checkpoints.length} · {run.falls} Stürze</strong>
    <div>{run.wins} Zieleinläufe · {formatInputCode(run.keys[0])} zum Checkpoint
      {run.records.bestTicks !== undefined && ' · Bestzeit ' + clock(run.records.bestTicks)}</div>
    {!run.done && <div>{run.segment.hint} {run.achieved && '✓'}</div>}
    <TntTimer charges={run.sim.primedTnt} />
    <div>{run.feedback}</div>
  </TrainingViewport>;
}
