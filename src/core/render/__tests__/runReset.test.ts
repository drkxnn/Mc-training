import assert from 'node:assert/strict';
import test from 'node:test';
import { PrimedTnt } from '../../physics/mc189';
import { examples } from '../../scenarios/examples';
import { readSavedReplay } from '../../storage/replayValidation';
import { TrainingController, type TrainingRun } from '../trainingController';
import { RoundRun } from '../roundRun';
import { BedwarsRun, defaults as bedwars } from '../../../modules/bedwars/engine';
import { CombatRun } from '../../../modules/combat-duel/engine';
import { defaults as combat } from '../../../modules/combat-duel/arena';
import { BridgeRun } from '../../../modules/bridge-rhythm/engine';
import { defaults as bridge } from '../../../modules/bridge-rhythm/configStore';
import { BedRun, defaults as bed } from '../../../modules/bed-break/engine';
import { BlockExtensionsRun, defaults as blocks } from '../../../modules/block-extensions/engine';
import { FightRun, defaults as fight } from '../../../modules/bridge-fight/engine';
import { ClutchRun, defaults as clutch } from '../../../modules/clutch-trainer/engine';
import { ScenarioRunner } from '../../../modules/custom-scenarios/engine';
import { JumpRun, defaults as jump } from '../../../modules/fireball-jump/engine';
import { ReduceRun, defaults as reduce } from '../../../modules/kb-reducing/engine';
import { ParkourRun, defaults as parkour } from '../../../modules/parkour-trainer/engine';

test('global restart clears the whole run independently of checkpoint and automatic retries', () => {
  const starts: ConstructorParameters<typeof TrainingController<TrainingRun>>[0][] = [
    read => new BedwarsRun(bedwars, read),
    read => new CombatRun(combat, read),
    read => new BridgeRun(bridge, read),
    read => new BedRun(bed, read),
    read => new BlockExtensionsRun(blocks, read),
    read => new FightRun(fight, read),
    read => new ClutchRun(clutch, read),
    read => new JumpRun(jump, read),
    read => new ReduceRun(reduce, read),
    read => new ParkourRun(parkour, read),
    read => new ScenarioRunner(examples[0], read),
  ];
  for (const create of starts) {
    const controller = new TrainingController(create);
    controller.phase = 'running';
    for (let i = 0; i < 3; i++) {
      const old = controller.run;
      old.advance(150);
      if (i === 0) {
        const recording = structuredClone(old.recorder.captureFullRun()!);
        const meta = { id: 'round', createdAt: new Date().toISOString(), title: old.constructor.name,
          durationTicks: recording.durationTicks, moduleId: old.constructor.name };
        assert.ok(readSavedReplay(meta, recording), meta.title);
      }
      if (old instanceof RoundRun) {
        old.streak = old.wins = old.attempts = old.bestStreak = 4;
        old.lastFailClip = old.recorder.captureClip();
      }
      if (old instanceof BridgeRun) old.streak = old.falls = 4;
      if (old instanceof BedwarsRun) old.side.stats.finals = old.side.stats.hits = 4;
      old.sim.leftClickCounter = old.sim.rightClickDelayTimer = old.sim.player.hurtTime = 6;
      old.sim.throwSnowball();
      old.sim.primedTnt.push(new PrimedTnt(123, { x: 0, y: 1, z: 0 }, () => .5));
      controller.restart();
      const fresh = controller.run;
      assert.notEqual(fresh, old, old.constructor.name);
      assert.equal(controller.phase, 'running');
      assert.deepEqual(fresh.progress, { elapsedMs: 0, hits: 0 });
      assert.equal(fresh.recorder.hasFullRun, false);
      assert.ok(!fresh.lastFailClip);
      assert.equal(fresh.sim.tickCount, 0);
      assert.equal(fresh.sim.player.hurtTime, 0);
      assert.equal(fresh.sim.leftClickCounter, 0);
      assert.equal(fresh.sim.rightClickDelayTimer, 0);
      assert.equal(fresh.sim.projectiles.length, 0);
      assert.equal(fresh.sim.primedTnt.length, 0);
      if (fresh instanceof RoundRun) assert.equal(fresh.wins + fresh.attempts + fresh.streak + fresh.bestStreak, 0);
      if (fresh instanceof BridgeRun) assert.equal(fresh.falls + fresh.streak, 0);
      if (fresh instanceof BedwarsRun) assert.equal(fresh.side.stats.finals, 0);
    }
    controller.phase = 'idle';
    controller.run.dispose();
  }
});
