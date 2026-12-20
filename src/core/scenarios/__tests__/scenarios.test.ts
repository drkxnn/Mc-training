import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScenarioRunner } from '../../../modules/custom-scenarios/engine';
import { examples, promptText } from '../examples';
import { parseScenario, validateBlueprint, validateScenarioHeadless } from '../validator';

test('examples and both prompt JSONs pass structure and 40 ticks', () => {
  for (const b of examples) {
    assert.deepEqual(validateBlueprint(b).errors, []);
    assert.deepEqual(validateScenarioHeadless(b).errors, []);
  }
  for (const line of promptText().split('\n').slice(-2)) assert.deepEqual(parseScenario(line).errors, []);
});

test('syntax, paths, enum, unknown keys, unsafe volume, invalid profiles', () => {
  assert.equal(parseScenario('{').ok, false);
  const b = structuredClone(examples[0]);
  const bad = { ...b, loadout: { items: ['code'] }, script: 'alert(1)' };
  const errors = validateBlueprint(bad).errors.join();
  assert.match(errors, /loadout.items\[0\]/);
  assert.match(errors, /script/);
  b.physics = { profile: { knockbackFriction: 0 } };
  b.world.playerSpawn.y = Infinity;
  assert.match(validateBlueprint(b).errors.join(), /world.playerSpawn.y/);
  b.world.playerSpawn.y = 1;
  assert.match(validateBlueprint(b).errors.join(), /knockbackFriction/);
  delete b.physics;
  b.world.primitives[0].max = { x: 255, y: 0, z: 255 };
  assert.match(validateBlueprint(b).errors.join(), /16000/);
});

test('spawn inside block or above void fails physics check', () => {
  const b = structuredClone(examples[0]);
  b.world.playerSpawn.y = 0;
  assert.match(validateScenarioHeadless(b).errors.join(), /Block/);
  b.world.playerSpawn.y = 1;
  b.world.playerSpawn.x = 8;
  assert.match(validateScenarioHeadless(b).errors.join(), /Void/);
});

test('clutch failure retains rolling replay and endless session', () => {
  const run = new ScenarioRunner(examples[2], () => ({}));
  for (let i = 0; i < 5; i++) run.advance(500);
  assert.ok(run.lastFailClip?.frames.length);
  assert.equal(run.done, false);
  assert.ok(run.result('').metrics.misses > 0);
  run.dispose();
});

test('grid hit uses swept shot, duration stops at the last tick', () => {
  const b = structuredClone(examples[1]);
  b.world.playerSpawn.pitch = 0;
  b.entities.gridTargets = { count: 1, size: 2, zone: { min: { x: 0, y: 5, z: 3 }, max: { x: 2, y: 7, z: 5 } } };
  b.rules.targetCount = 1;
  b.loadout.items = ['snowball'];
  const run = new ScenarioRunner(b, () => ({ useClicks: 1 }));
  run.advance(500);
  assert.equal(run.wins, 1);
  assert.equal(run.done, true);
  const timed = new ScenarioRunner(examples[0], () => ({}));
  for (let i = 0; i < 125; i++) timed.advance(500);
  assert.equal(timed.result('').durationMs, 60000);
});
