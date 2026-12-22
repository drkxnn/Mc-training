import assert from 'node:assert/strict';
import test from 'node:test';
import { Mc189Simulation, reconstructWorldAtTick, TickRecorder, WOOL } from '../../physics/mc189';
import { closestZone } from '../mc189Renderer';
import { Viewmodel } from '../viewmodel';

test('closest zones follow the expanded player box, including overlap at the head boundary', () => {
  const feet = { x: 2, y: 1, z: 3 };
  for (const [y, expected] of [[2.62,'head'], [2.26,'head'], [2.21,'torso'], [1.32,'legs']] as const)
    assert.equal(closestZone({x: -1,y,z: 0}, feet), expected);
});

test('world reconstruction keeps placed wool distinct from the original defense', () => {
  const sim = new Mc189Simulation();
  const recorder = new TickRecorder({ fullRun: true });
  recorder.attach(sim);
  sim.world.setBlock(3, 0, 0, WOOL, true);
  sim.stepTick();
  const world = reconstructWorldAtTick(structuredClone(recorder.captureFullRun()!), 1);
  assert.equal(world.getSurface(3,0,0), 'player_placed');
  recorder.dispose();
});

test('each viewmodel can be equipped and released without a WebGL context', () => {
  const view = new Viewmodel(), sim = new Mc189Simulation();
  for (const item of ['sword','bow','hand','blocks','shears','pickaxe','axe','ladder','water_bucket',
    'empty_bucket','kb_stick','tnt','fireball','snowball','ender_pearl','gapple','wood_sword','stone_sword',
    'iron_sword','wool','endstone'] as const) view.update(sim, 1.7, item);
  view.dispose();
});
