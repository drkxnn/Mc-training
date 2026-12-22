import { smartBotLabels } from '../../core/physics/mc189/botAi';
import { useMemo } from 'react';
import { useModeConfig } from '../../core/ui/gameSession';
import { TrainingController } from '../../core/render/trainingController';
import { ms, seconds, TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { CombatRun } from './engine';
import { WALL } from './arena';

export function CombatView() {
  const config = useModeConfig('combat-duel');
  const controller = useMemo(() => new TrainingController(read => new CombatRun(config, read), {
    blockColor: (_, b) => b === WALL ? 0x7ea9cc : 0xa8c0d4,
  }), [config]);
  const canvas = useTraining(controller);
  const { run } = controller;

  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'COMBAT', rows: [
      ['Zeit', seconds(run.durationMs ? run.durationMs - run.elapsed : run.elapsed), 'cyan'],
      ['Treffer', run.hits.length + (run.hitGoal ? '/' + run.hitGoal : '')], ['Combo', run.combo],
      ['W-Tap', run.wTapRate + ' %'],
      ['Bot', config.smartBotAi ? smartBotLabels[config.smartBotSkill ?? 'advanced']
        : { approach: 'Anlauf', strafe: 'Strafe', trade: 'Trade' }[config.bot]],
    ] }}
    summary={<div>{run.hits.length}{run.hitGoal ? ' / ' + run.hitGoal : ''} Treffer · Combo {run.combo} · {seconds(run.durationMs ? run.durationMs - run.elapsed : run.elapsed)}</div>}>
    <strong>{run.sim.player.serverSprintState ? 'Sprint bereit' : 'Sprint zurücksetzen'} · {run.spacing.toFixed(2)} Blöcke</strong>
    <div>Schutz <progress aria-label="Schutzzeit" max={run.hurtWindow} value={run.hurtTicks} /> {run.hurtTicks} T</div>
    {run.last && <div>{run.last.technique ?? 'Kein Tap'} · {ms(run.last.resetDelayMs)} · {run.last.distance.toFixed(2)} Blöcke</div>}
    {run.sim.player.hurtTime > 0 && <div>{run.lastFailReason}</div>}
    {run.elapsed < run.penaltyUntil && <div>Fehlschlag · {run.sim.leftClickCounter} T Sperre</div>}
  </TrainingViewport>;
}
