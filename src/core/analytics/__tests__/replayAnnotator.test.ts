import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBridgePlatform, LivingEntityState, MAX_FULL_TICKS, Mc189Simulation,
  reconstructWorldAtTick, TickRecorder, VoxelWorld, type RecordedEventKind,
} from '../../physics/mc189';
import { analyzeReplayAnnotations } from '../replayAnnotator';
import { ScenarioRunner } from '../../../modules/custom-scenarios/engine';
import { examples } from '../../scenarios/examples';
import { DEFAULT_PROJECTILE_AIM_CONFIG } from '../../../modules/projectile-aim/configStore';
import { ProjectileAimRun } from '../../../modules/projectile-aim/engine';

function start() {
  const recorder = new TickRecorder({ fullRun: true });
  const sim = new Mc189Simulation({ world: createBridgePlatform(1,1), player: new LivingEntityState(0.5, 1, 0.5, true) });
  recorder.attach(sim);
  return { recorder, sim };
}

test('reconstructWorldAtTick handles forward, backward, removal, reset and IndexedDB-style cloning', () => {
  const { recorder, sim } = start();
  sim.world.setBlock(1,0,0);
  sim.stepTick();
  sim.world.removeBlock(0,0,0);
  sim.stepTick();
  const next = new Mc189Simulation({ world: new VoxelWorld().setBlock(7,0,0) });
  recorder.attach(next);
  next.stepTick();
  next.world.setBlock(8,0,0);
  next.stepTick();
  const replay = structuredClone(recorder.captureFullRun()!);
  assert.equal(replay.frames[2].arenaReset, true);
  assert.deepEqual(replay.frames.map(f => f.tick), [1,2,3,4]);
  const cells = (tick: number) => {
    const world = reconstructWorldAtTick(replay, tick);
    const xs: number[] = [];
    world.forEachBlock((pos, block) => {
      xs.push(pos.x);
      assert.equal(typeof block.bounds.offset, 'function');
    });
    return xs;
  };
  assert.deepEqual([0,1,2,4,3,1,4,0].map(cells), [[0],[0,1],[1],[7,8],[7],[0,1],[7,8],[0]]);
  assert.equal(recorder.captureClip()?.frames.length, 2);
});

test('6000-tick ring advances base, rebases events and keeps independent rolling replay', () => {
  const { recorder, sim } = start();
  sim.world.setBlock(2,0,0);
  sim.stepTick();
  sim.world.removeBlock(2,0,0);
  sim.stepTick({ attackClicks: 1 });
  for (let i=0; i<MAX_FULL_TICKS-1; i++) sim.stepTick();
  const replay = recorder.captureFullRun()!;
  assert.ok(replay.truncated);
  assert.equal(replay.frames.length, MAX_FULL_TICKS);
  assert.ok(reconstructWorldAtTick(replay, 0).getBlock(2,0,0));
  assert.equal(reconstructWorldAtTick(replay, 1).getBlock(2,0,0), undefined);
  assert.equal(replay.frames[0].events[0].tick, 1);
  assert.equal(replay.frames.at(-1)?.timeMs, 300000);
  assert.equal(recorder.frameCount, 60);
});

test('two-second poor and strong aim windows are deduplicated and sorted', () => {
  const { recorder, sim } = start();
  for (let i=0; i<80; i++) sim.stepTick();
  const frames = recorder.captureFullRun()!.frames.map(f => ({ ...f, isOnTarget: f.tick > 40 }));
  const result = analyzeReplayAnnotations({ frames, moduleId: 'aim-tracking' });
  assert.deepEqual(result.map(a => [a.tick,a.category]), [[40,'mistake'],[74,'good']]);
  assert.match(result[0].detail, /0 %/);
});

test('bridge burst, NO_TARGET, unsneak timing and fall are grounded in events', () => {
  const { recorder, sim } = start();
  for (let i=0; i<40; i++) sim.stepTick();
  recorder.annotate({ fallCause: 'UNSNEAK_VOR_PLACE', placeToUnsneakMs: 150 });
  const frames = recorder.captureFullRun()!.frames.map(f => {
    const kind: RecordedEventKind = f.tick % 4 === 0 ? 'blockPlaced' : 'blockPlaceFailed';
    return { ...f, events: [{ tick: f.tick, label: '', kind, reason: 'NO_TARGET' }] };
  });
  const result = analyzeReplayAnnotations({ moduleId: 'bridge-rhythm', frames });
  assert.ok(result.some(a => a.detail.includes('4.5 Blöcke/s')));
  assert.ok(result.some(a => a.detail === 'UNSNEAK_VOR_PLACE'));
  assert.ok(result.some(a => a.detail.includes('150 ms')));
  assert.deepEqual(result.filter(a => a.title === 'NO_TARGET').map(a => a.tick), [1,26]);
});

test('custom and projectile sessions retain actual targets, projectiles and poses', () => {
  const run = new ScenarioRunner(examples[1], () => ({}));
  run.advance(50);
  assert.equal(run.recorder.captureFullRun()?.frames[0].targetBoxes?.length, 3);
  const grid = new ProjectileAimRun({ ...DEFAULT_PROJECTILE_AIM_CONFIG, mode: 'grid-targets' }, () => ({}));
  grid.sim.throwSnowball();
  grid.advance(50);
  const frame = grid.recorder.captureFullRun()!.frames[0];
  assert.ok(frame.player.onGround);
  assert.ok(frame.targetBoxes?.length);
  assert.equal(frame.projectiles[0].type, 'snowball');
  run.dispose();
  grid.dispose();
});

test('combat and projectile learning moments use real event metadata', () => {
  const { recorder, sim } = start();
  sim.stepTick({ attackClicks: 1 });
  recorder.annotate({ spacingHit: true });
  sim.stepTick();
  recorder.annotate({ pearlOutcome: 'SIDE_WALL_HIT', deviation: 1.25, splashKill: true, jumpToImpactMs: -150 });
  const { frames } = recorder.captureFullRun()!;
  const combat = analyzeReplayAnnotations({ frames, moduleId: 'wtap-cps' });
  assert.ok(combat.some(a => a.title === '10T Miss-Penalty'));
  assert.ok(combat.some(a => a.title === 'Spacing-Gegentreffer'));
  const projectile = analyzeReplayAnnotations({ frames, moduleId: 'projectile-aim' });
  assert.ok(projectile.some(a => a.detail.includes('1.25')));
  assert.ok(projectile.some(a => a.title === 'Splash Void-Kill'));
  assert.ok(projectile.some(a => a.detail.includes('-150 ms')));
});
