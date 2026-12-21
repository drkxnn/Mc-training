import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BEDWARS_TNT_FUSE_TICKS, VANILLA_TNT_FUSE_TICKS, BLAST_GLASS, WOOL, OBSIDIAN, LivingEntityState, Mc189Simulation, MOVEMENT, TNT,
  TickRecorder, createFlatArena, destroyPlacedBlocks, replayRandom, type TntEvent,
} from '..';

function arena(selfDamage: number | null = null, fuseTicks?: number) {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  player.pitch = 40;
  return new Mc189Simulation({ world: createFlatArena(6), player, seed: 42, tntProfile: { selfDamage, fuseTicks } });
}

test('TNT starts centered with a float hop, explodes on tick 50 by default', () => {
  const sim = arena();
  const events: TntEvent[] = [];
  sim.subscribe(e => { if (e.type === 'tntPrimed' || e.type === 'tntExploded') events.push(e); });
  const t = sim.placeAndPrimeTnt()!;
  assert.deepEqual([t.posX, t.posY, t.posZ, t.fuse], [0.5, 1, 2.5, 50]);
  assert.equal(t.boundingBox.maxX - t.boundingBox.minX, Math.fround(0.98));
  assert.equal(t.motionY, Math.fround(0.2));
  assert.equal(sim.placeAndPrimeTnt(), null);
  sim.stepTick();
  assert.equal(t.motionY, (TNT.igniteVerticalHopVelocity - TNT.gravityPerTick) * TNT.airDrag);
  for (let i = 1; i < 49; i++) sim.stepTick();
  assert.equal(t.fuse, 1);
  assert.ok(t.onGround && t.posY === 1 && t.motionY === 0);
  assert.equal(events.length, 1);
  sim.stepTick({ jump: true });
  assert.equal(t.fuse, 0);
  assert.equal(sim.tickCount, 50);
  assert.equal(sim.primedTnt.length, 0);
  const event = events[1];
  assert.ok(event.type === 'tntExploded');
  assert.equal(event.position.y, 1 + Math.fround(0.98) / 16);
  assert.equal(event.exposure, 1);
  assert.equal(event.jumpDeltaTicks, 0);
  assert.equal(event.distance, 1.832073450088501);
  assert.equal(event.damage, 44);
  assert.deepEqual(event.knockback, { x: 0.0009747899603098631, y: 0.5708110928535461, z: -0.5182668566703796 });
  assert.equal(sim.player.motionY, (MOVEMENT.jumpVelocity - MOVEMENT.gravityPerTick) * MOVEMENT.verticalDrag + event.knockback.y);
  assert.equal(sim.player.motionZ, event.knockback.z);
});

test('explicit vanilla TNT detonates once at tick 80 and rejects invalid durations', () => {
  assert.equal(BEDWARS_TNT_FUSE_TICKS, 50);
  assert.equal(VANILLA_TNT_FUSE_TICKS, 80);
  const sim = arena(null, 80);
  const ticks: number[] = [];
  sim.subscribe(e => { if (e.type === 'tntExploded') ticks.push(e.tick); });
  assert.equal(sim.placeAndPrimeTnt()!.fuse, 80);
  for (let i = 0; i < 81; i++) sim.stepTick();
  assert.deepEqual(ticks, [80]);
  for (const value of [0, -1, 2.5, Infinity]) assert.throws(() => arena(null, value), RangeError);
});

test('exposure is measured before destruction, a wall shields the player, owner cap preserves impulse', () => {
  for (const wall of [true, false]) {
    const sim = arena(2);
    const recorder = new TickRecorder({ fullRun: true });
    recorder.attach(sim);
    sim.stepTick({ heldItem: 'tnt', useClicks: 1 });
    if (wall) sim.world.fillBox({ x: -1, y: 1, z: 1 }, { x: 1, y: 4, z: 1 });
    for (let i = 1; i < 50; i++) sim.stepTick();
    const frames = structuredClone(recorder.captureFullRun()!.frames);
    assert.equal(frames[0].events[0].kind, 'tntPrimed');
    assert.equal(frames[0].primedTnt?.[0].fuse, 49);
    assert.equal(frames[48].primedTnt?.[0].fuse, 1);
    assert.equal(frames[49].primedTnt, undefined);
    const e = frames[49].events.find(e => e.kind === 'tntExploded')!.tnt!;
    assert.ok(e.type === 'tntExploded');
    assert.equal(e.exposure, wall ? 0 : 1);
    assert.equal(sim.player.damageTaken, wall ? 1 : 2);
    assert.equal(sim.player.motionZ < 0, !wall);
    recorder.dispose();
  }
});

test('destruction filters placed cells and rays cannot penetrate blast glass', () => {
  for (const glass of [true, false]) {
    const world = createFlatArena(5).setBlock(0, 1, 2, WOOL, true)
      .setBlock(-1, 1, 0, WOOL).setBlock(1, 1, 0, OBSIDIAN, true);
    if (glass) world.setBlock(0, 1, 1, BLAST_GLASS, true);
    destroyPlacedBlocks(world, { x: 0.5, y: 1.5, z: 0.5 }, replayRandom(42));
    assert.equal(world.getBlock(0, 1, 2), glass ? WOOL : undefined);
    assert.equal(world.getBlock(0, 1, 1), glass ? BLAST_GLASS : undefined);
    assert.equal(world.getBlock(-1, 1, 0), WOOL);
    assert.equal(world.getBlock(1, 1, 0), OBSIDIAN);
  }
});
