import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScenarioRunner } from '../../../modules/custom-scenarios/engine';
import { examples, promptText } from '../examples';
import { parseScenario, validateBlueprint, validateScenarioHeadless } from '../validator';
import { createArena } from '../arena';
import { blocks, items } from '../schema';
import { ICE, PACKED_ICE, SLIME, checkPlacement } from '../../physics/mc189';
import { newBlueprint } from '../../../modules/custom-scenarios/blueprintEditor';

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

test('all primitive and single-cell materials survive JSON and 40 ticks with real placement properties', () => {
  const b = newBlueprint();
  b.world.blocks = [];
  blocks.forEach((block, x) => {
    const pos = { x, y: 0, z: 8 };
    b.world.primitives.push({ type: 'block', min: pos, max: pos, block });
    b.world.blocks!.push({ x, y: 0, z: 10, block });
  });
  assert.deepEqual(parseScenario(JSON.stringify(b)).errors, []);
  const { world } = createArena(b);
  for (const z of [8, 10]) {
    for (const [x, block] of blocks.entries()) {
      const state = world.getBlock(x, 0, z)!;
      if (['buildable_all','no_place','water_only','ladder_only','player_placed'].includes(block)) {
        assert.equal(world.getSurface(x, 0, z), block);
        const blockPos = { x, y: 0, z };
        const placed = checkPlacement(world, { type: 'BLOCK', blockPos, hitVec: blockPos, face: 'UP', distance: 1 }, []);
        assert.equal(placed.type, ['buildable_all','player_placed'].includes(block) ? 'blockPlaced' : 'blockPlaceFailed');
      } else if (block === 'goal') assert.equal(state.goal, true);
      else if (block === 'ice') assert.equal(state, ICE);
      else if (block === 'packed_ice') assert.equal(state, PACKED_ICE);
      else if (block === 'slime') assert.equal(state, SLIME);
      else if (block !== 'solid') assert.equal(state.kind, block);
      assert.equal(world.isPlaced(x, 0, z), block === 'player_placed');
      assert.ok(promptText().includes(block));
    }
  }
});

test('compact worlds override primitives, enforce bounds, combined volume, item and bot limits', () => {
  const b = newBlueprint();
  b.world.blocks = [{ x: 0, y: 0, z: 0, block: 'ice' }];
  assert.equal(createArena(b).world.getBlock(0,0,0), ICE);
  b.rules.scoreOn = 'clutch_survive';
  b.world.primitives = [];
  assert.deepEqual(validateScenarioHeadless(b).errors, []);
  for (const cell of [{ x: .5 }, { z: 257 }, { block: 'stone' }, { facing: 'UP' }]) {
    const blocks = [{ ...b.world.blocks[0], ...cell }];
    assert.match(validateBlueprint({ ...b, world: { ...b.world, blocks } }).errors.join(), /world.blocks\[0\]/);
  }
  b.world.primitives.push({ type: 'fillBox', min: { x: 0, y: 0, z: 0 }, max: { x: 19, y: 19, z: 39 }, block: 'ice' });
  assert.match(validateBlueprint(b).errors.join(), /16000/);
  const c = newBlueprint();
  c.entities.bots = [{ type: 'stationary', speed: 0, spawn: c.world.playerSpawn }];
  for (const [key, value] of [['smartBotAi', 'false'], ['smartBotSkill', 'expert'], ['botStartDelaySec', -1]] as const) {
    const bots = [{ ...c.entities.bots[0], [key]: value }];
    assert.ok(validateBlueprint({ ...c, entities: { bots } }).errors.join().includes(key));
  }
  for (const p of [{ hasteLevel: 3 }, { efficiencyLevel: 6 }, { items: Array(10).fill('blocks') }])
    assert.equal(validateBlueprint({ ...c, loadout: { ...c.loadout, ...p } }).ok, false);
  assert.equal(validateBlueprint({ ...c, rules: { ...c.rules, timerStart: 'invalid' } }).ok, false);
});

test('legacy scenario skills migrate on import, absent options inherit and explicit opt-outs survive', () => {
  const b = newBlueprint();
  b.world.primitives = [{ type: 'platform', min: { x: -9, y: 0, z: -9 }, max: { x: 9, y: 0, z: 9 }, block: 'solid' }];
  b.rules.scoreOn = 'entity_hit';
  const spawn = { ...b.world.playerSpawn, z: 6, yaw: 180 };
  for (const [skill, canonical] of [['medium', 'casual'], ['hard', 'advanced'], ['pro', 'pro'], [undefined, 'advanced']]) {
    const raw = { ...b, entities: { bots: [{ type: 'trade', smartBotSkill: skill, speed: 1, spawn }] } };
    const parsed = parseScenario(JSON.stringify(raw));
    assert.ok(parsed.ok, parsed.errors.join());
    const sim = createArena(parsed.value);
    assert.equal(sim.botAi?.status(sim.entities[0]).level, canonical);
    if (skill) assert.equal(parsed.value.entities.bots[0].smartBotSkill, canonical);
    assert.equal(createArena(parsed.value, 0, true, false).botAi, undefined);
    parsed.value.entities.bots[0].smartBotAi = false;
    assert.equal(createArena(parsed.value).botAi, undefined);
  }
});

test('smart, ordinary and stationary bots coexist and respect per-bot delays', () => {
  const b = newBlueprint();
  b.world.primitives = [{ type: 'platform', min: { x: -8, y: 0, z: -8 }, max: { x: 8, y: 0, z: 8 }, block: 'solid' }];
  b.rules.scoreOn = 'entity_hit';
  b.entities.bots = [
    { type: 'stationary', smartBotAi: true, speed: 1, spawn: { ...b.world.playerSpawn, x: -3 } },
    { type: 'trade', smartBotAi: true, smartBotSkill: 'sweat', speed: 1, botStartDelaySec: .5, spawn: { ...b.world.playerSpawn, z: 6, yaw: 180 } },
    { type: 'approach', smartBotAi: false, speed: .5, botStartDelaySec: .5, spawn: { ...b.world.playerSpawn, x: 6 } },
  ];
  assert.deepEqual(validateScenarioHeadless(b).errors, []);
  const sim = createArena(b);
  assert.ok(sim.botAi);
  for (let t = 0; t < 10; t++) sim.stepTick();
  assert.equal(sim.entities[1].posZ, 6);
  assert.equal(sim.entities[2].posX, 6);
  sim.stepTick();
  assert.ok(sim.entities[1].posZ < 6);
  assert.ok(sim.entities[2].posX < 6);
  assert.equal(sim.entities[0].posX, -3);
  assert.equal(sim.entities[0].posZ, b.world.playerSpawn.z);
  assert.ok(Math.abs(sim.entities[0].yaw + 90) < 1, 'stationary bot turns toward the player');
});

test('all items validate, ninth slot mines a real bed and applies the loadout', () => {
  const b = newBlueprint();
  for (const item of items) {
    b.loadout.items = [item];
    assert.deepEqual(validateScenarioHeadless(b).errors, []);
    assert.ok(promptText().includes(item));
  }
  b.loadout = { items: [...Array(8).fill('hand'), 'axe_diamond'], startSlot: 9, hasteLevel: 2, efficiencyLevel: 5 };
  b.world.playerSpawn.pitch = 35;
  b.world.blocks = [{ x: 0, y: 1, z: 2, block: 'bed_foot' }, { x: 0, y: 1, z: 3, block: 'bed_head' }];
  b.rules = { ...b.rules, scoreOn: 'bed_break', mode: 'target_count', targetCount: 1 };
  assert.deepEqual(validateScenarioHeadless(b).errors, []);
  const run = new ScenarioRunner(b, () => ({ attackHeld: true }));
  assert.equal(run.sim.loadout.hasteLevel, 2);
  assert.equal(run.sim.loadout.efficiencyLevel, 5);
  assert.equal(run.hotbar.items[8], 'axe');
  run.advance(500);
  assert.equal(run.wins, 1);
  assert.equal(run.sim.world.getBlock(0,1,3), undefined);
  run.dispose();
});

test('timed and playlist clocks wait for the actual placement or exit, then run for exactly 20 ticks', () => {
  for (const timerStart of ['first_block_placed','leave_spawn_zone'] as const) {
    const b = newBlueprint();
    b.rules = { ...b.rules, mode: 'timed', durationSec: 1, timerStart };
    b.world.primitives[0].block = 'buildable_all';
    b.world.playerSpawn.pitch = 65;
    let active = false;
    const run = new ScenarioRunner(b, () => !active ? {} : timerStart === 'first_block_placed' ? { useClicks: 1 } : { moveForward: 1 });
    run.advance(500); run.advance(500);
    assert.equal(run.progress.elapsedMs, 0);
    assert.equal(run.done, false);
    active = true;
    if (timerStart === 'first_block_placed') {
      run.sim.player.pitch = 0;
      run.advance(50);
      assert.equal(run.timing, false);
      run.sim.player.pitch = 65;
    }
    for (let i = 0; i < 10 && !run.timing; i++) run.advance(50);
    assert.ok(run.timing);
    active = false;
    run.advance(500); run.advance(450);
    assert.equal(run.progress.elapsedMs, 950);
    assert.equal(run.done, false);
    run.advance(50);
    assert.equal(run.done, true);
    assert.equal(run.result('').durationMs, 1000);
    run.dispose();
  }
});
