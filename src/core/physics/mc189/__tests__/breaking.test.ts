import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BED_HEAD, BED_FOOT, ENDSTONE, OBSIDIAN, WOOL, WOOD_PLANKS, WATER, LivingEntityState,
  Mc189Simulation, TickRecorder, blockDamagePerTick, createFlatArena, reconstructWorldAtTick,
  type BlockState, type ToolLoadout, type BlockBroken,
} from '..';

function arena(block: BlockState, options: ToolLoadout = {}) {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  return new Mc189Simulation({ world: createFlatArena(4).setBlock(0, 2, 2, block), player, ...options });
}

test('survival progress starts on click and accumulates rounded float increments', () => {
  const cases: [BlockState, ToolLoadout, number][] = [
    [WOOL, {}, 24], [WOOL, { toolType: 'shears' }, 5],
    [WOOL, { toolType: 'pickaxe_diamond', efficiencyLevel: 5 }, 24],
    [ENDSTONE, { toolType: 'pickaxe_wood' }, 45], [ENDSTONE, { toolType: 'pickaxe_diamond' }, 12],
    ...[7, 6, 5].map((ticks, hasteLevel): [BlockState, ToolLoadout, number] =>
      [ENDSTONE, { toolType: 'pickaxe_diamond', efficiencyLevel: 2, hasteLevel }, ticks]),
  ];
  for (const [block, options, ticks] of cases) {
    const sim = arena(block, options);
    const events: BlockBroken[] = [];
    sim.subscribe(e => { if (e.type === 'blockBroken') events.push(e); });
    for (let i = 0; i < ticks; i++) {
      assert.equal(sim.world.getBlock(0, 2, 2), block);
      sim.stepTick({ attackHeld: true, attackClicks: i ? 0 : 2 });
    }
    assert.equal(sim.world.getBlock(0, 2, 2), undefined);
    assert.deepEqual(events.map(e => [e.toolType, e.breakDurationTicks]), [[options.toolType ?? 'hand', ticks]]);
  }
});

test('tool affinity, harvest tier and stacking penalties use float division', () => {
  const f = Math.fround;
  assert.equal(blockDamagePerTick(OBSIDIAN, { toolType: 'pickaxe_iron' }), f(f(6 / 50) / 100));
  assert.equal(blockDamagePerTick(OBSIDIAN, { toolType: 'pickaxe_diamond' }), f(f(8 / 50) / 30));
  assert.equal(blockDamagePerTick(WOOD_PLANKS, { toolType: 'axe_stone' }), f(2 / 30));
  const air = blockDamagePerTick(WOOL, {}, false);
  assert.equal(air, f(f(f(1 / 5) / f(0.8)) / 30));
  assert.equal(blockDamagePerTick(WOOL, {}, true, true), air);
  assert.equal(blockDamagePerTick(WOOL, { aquaAffinity: true }, false, true), air);
  assert.equal(blockDamagePerTick(WOOL, {}, false, true), f(f(f(f(1 / 5) / 5) / f(0.8)) / 30));
  const sim = arena(WOOL);
  for (let i = 0; i < 121; i++) {
    sim.player.onGround = false;
    assert.equal(sim.world.getBlock(0, 2, 2), WOOL);
    sim.stepTick({ attackHeld: true });
  }
  assert.equal(sim.world.getBlock(0, 2, 2), undefined);
  for (const y of [1, 2]) {
    const wet = arena(WOOL);
    wet.world.setBlock(0, y, 0, WATER);
    wet.stepTick({ attackHeld: true });
    assert.equal(wet.breaking.progress?.curBlockDamageMP, y === 1 ? blockDamagePerTick(WOOL) : air);
  }
});

test('release and target changes cancel progress, five held ticks blocked, instant break has no delay', () => {
  const sim = arena(WOOL, { toolType: 'shears' });
  sim.world.setBlock(0, 2, 3, WOOL).setBlock(2, 2, 0, WOOL);
  const stage = () => sim.breaking.progress?.stage;
  const mine = () => sim.stepTick({ attackHeld: true });
  mine(); mine();
  sim.player.yaw = -90;
  mine();
  assert.equal(stage(), 2);
  sim.stepTick();
  assert.equal(sim.breaking.progress, undefined);
  sim.player.yaw = 0;
  for (let i = 0; i < 5; i++) mine();
  for (let i = 5; i > 0; i--) {
    assert.equal(sim.breaking.blockHitDelay, i);
    mine();
    assert.equal(sim.breaking.progress, undefined);
  }
  mine();
  assert.equal(stage(), 2);
  const instant = arena(WOOL);
  instant.stepTick({ attackClicks: 1, heldItem: 'shears', efficiencyLevel: 5 });
  assert.equal(instant.world.getBlock(0, 2, 2), undefined);
  assert.equal(instant.breaking.blockHitDelay, 0);
});

test('both bed halves disappear together, stages, events and bounds survive replay and arena reset', () => {
  for (const half of [BED_HEAD, BED_FOOT]) {
    const sim = arena(half);
    sim.world.setBed(0, 2, half === BED_HEAD ? 3 : 2, half === BED_HEAD ? 'north' : 'south');
    sim.player.pitch = 10;
    const recorder = new TickRecorder({ fullRun: true });
    recorder.attach(sim);
    for (let i = 0; i < 6; i++) sim.stepTick({ attackHeld: true, heldItem: 'shears', efficiencyLevel: 5 });
    const next = arena(WOOL);
    recorder.attach(next);
    next.stepTick();
    const run = structuredClone(recorder.captureFullRun()!);
    assert.equal(run.frames[0].breaking?.stage, 1);
    assert.equal(run.frames[5].blockDeltas.length, 2);
    assert.equal(run.frames[5].events.find(e => e.broken)?.broken?.isBed, true);
    assert.equal(reconstructWorldAtTick(run, 5).getBlock(0, 2, 2)?.bounds.maxY, 0.5625);
    assert.equal(reconstructWorldAtTick(run, 6).getBlock(0, 2, 3), undefined);
    assert.equal(run.frames[6].breaking, undefined);
    assert.equal(run.frames[6].arenaReset, true);
    recorder.dispose();
  }
});
