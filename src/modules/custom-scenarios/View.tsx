import { useMemo } from 'react';
import { currentStep } from '../../core/playlists/runtime';
import { TrainingController } from '../../core/render/trainingController';
import type { DrillBlueprintV1 } from '../../core/scenarios/schema';
import { useAppStore } from '../../core/storage/appStore';
import { TrainingViewport, useTraining } from '../../ui/TrainingViewport';
import { fuseTime, TntTimer } from '../TntTimer';
import { scoring } from '../community/library';
import { ScenarioRunner } from './engine';

export function Play({ blueprint }: { blueprint: DrillBlueprintV1 }) {
  const controller = useMemo(() => new TrainingController(read => new ScenarioRunner(blueprint, read, true, 'advanced'),
    { showProjectileTrails: true }), [blueprint]);
  const canvas = useTraining(controller);
  const { run } = controller;
  const { rules } = blueprint;
  return <TrainingViewport controller={controller} canvas={canvas}
    scoreboard={{ title: 'SZENARIO', subtitle: scoring[rules.scoreOn], rows: [
      ['Zeit', (run.elapsedTicks / 20).toFixed(1) + ' s', 'cyan'],
      rules.mode === 'timed' && ['Limit', rules.durationSec + ' s'],
      ['Erfolge', run.wins + (rules.mode === 'target_count' ? '/' + rules.targetCount : '')],
      ['Serie', run.streak],
    ] }}
    summary={<strong>{scoring[rules.scoreOn]} · {run.wins} Erfolge {rules.mode === 'target_count' && ' / ' + rules.targetCount}
      {' · '}{(run.elapsedTicks / 20).toFixed(1)} s {rules.mode === 'timed' ? ' / ' + rules.durationSec + ' s' : rules.mode === 'endless' && ' · Unendlich'}</strong>}>
      {!run.timing && <div>{rules.timerStart === 'first_block_placed' ? 'Setze den ersten Block' : 'Verlasse das Startfeld'}</div>}
      {blueprint.loadout.items.includes('tnt') && <div>TNT · {fuseTime(run.sim.tntProfile.fuseTicks)}{' '}
        <TntTimer charges={run.sim.primedTnt} /></div>}
      {run.sim.player.isDrawingBow && run.sim.player.bowChargeTicks + ' Ticks · '}{run.feedback}
  </TrainingViewport>;
}

// Playlist goals own the duration of a custom step. The stored drill stays untouched.
export function View() {
  const id = currentStep('custom-scenarios')?.subMode;
  const drill = useAppStore(s => s.scenarios.find(item => item.id === id));
  const scenario = useMemo(() => drill && { ...drill, rules: { ...drill.rules, mode: 'endless' as const } }, [drill]);
  return scenario ? <Play blueprint={scenario} /> : <p>Szenario fehlt.</p>;
}
