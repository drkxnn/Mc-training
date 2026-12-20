import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFlatArena, ladderBlock, LivingEntityState, Mc189Simulation, MOVEMENT, TickRecorder, VoxelWorld,
  isOnLadder, reconstructWorldAtTick, WATER, WATER_PHYSICS as W, BED_HEAD, placeBlock,
  type LandingEvent, type BlockFace, type Facing,
} from '..';

const bucket = { heldItem: 'water_bucket', useClicks: 1 } as const;

test('25-block fall: 5.0 bucket reach, use before travel, late placement cannot undo damage', () => {
  for (const tick of [0, 26, 27, 28, 29]) {
    const player = new LivingEntityState(0.5, 26, 0.5);
    player.pitch = 90;
    const sim = new Mc189Simulation({ world: createFlatArena(2), player });
    const recorder = new TickRecorder({ fullRun: true });
    recorder.attach(sim);
    for (let i = 1; i <= 29; i++) sim.stepTick(i === tick ? bucket : {});
    const run = structuredClone(recorder.captureFullRun()!);
    const landing = run.frames[27].events.find(e => e.kind === 'mlgLanding')?.landing;
    assert.ok(landing?.type === 'mlgLanding');
    const saved = tick === 27 || tick === 28;
    assert.equal(landing.timingDeltaTicks, saved ? 28 - tick : null);
    assert.equal(landing.fallHeight, 25);
    assert.equal(landing.fallDamage, saved ? 0 : 21);
    assert.equal(player.damageTaken, landing.fallDamage);
    assert.equal(run.frames[27].player.fallDistance, 0);
    assert.equal(run.frames[27].player.inWater, saved);
    assert.equal(sim.bucketFull, tick < 27);
    if (tick >= 27) {
      assert.ok(run.frames[tick - 1].events.some(e => e.kind === 'waterPlaced'));
      assert.ok(reconstructWorldAtTick(run, tick).getBlock(0, 1, 0)?.water);
      sim.stepTick(bucket);
      assert.equal(sim.bucketFull, true);
      assert.equal(sim.world.getBlock(0, 1, 0), undefined);
      assert.equal(player.inWater, false);
    }
    recorder.dispose();
  }
});

test('one-tick pass-through above the 1.599 limit retains dry fall damage', () => {
  const player = new LivingEntityState(0.5, 2.6, 0.5);
  player.motionY = -2;
  player.fallDistance = 20;
  const sim = new Mc189Simulation({ world: createFlatArena(1).setBlock(0, 1, 0, WATER), player });
  sim.stepTick();
  assert.ok(player.onGround && !player.inWater);
  assert.equal(player.damageTaken, 17);
});

test('water has no collision, accepts a bucket inside the player, and applies swim, drag, gravity and flow', () => {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  player.pitch = 90;
  const world = createFlatArena(2);
  const sim = new Mc189Simulation({ player, world });
  assert.deepEqual(sim.useWaterBucket(), { x: 0, y: 1, z: 0 });
  assert.equal(world.getCollidingBoundingBoxes(player.boundingBox).length, 0);
  player.motionY = 0;
  sim.stepTick({ jump: true, moveForward: 1 });
  assert.equal(player.posY, 1 + W.swimUpAccelPerTick);
  assert.equal(player.motionY, W.swimUpAccelPerTick * W.verticalDrag - W.gravityPerTick);
  assert.equal(player.motionZ, Math.fround(MOVEMENT.tickInputDamping * W.baseAcceleration) * W.horizontalDrag);
  assert.deepEqual(sim.pickupWaterBucket(), { x: 0, y: 1, z: 0 });
  assert.equal(sim.pickupWaterBucket(), null);
  world.setBlock(0, 1, 0, WATER).setBlock(1, 0, 0, WATER);
  sim.stepTick();
  assert.equal(player.motionX, W.currentPushStrength * W.horizontalDrag);
});

test('ladder grabs before travel, caps displacement, sneak holds height and collision climbs', () => {
  const player = new LivingEntityState(0.5, 5.5, 0.5);
  player.pitch = 70;
  player.motionY = -1.5;
  player.motionX = 0.5;
  player.fallDistance = 20;
  const world = createFlatArena(2).setBlock(0, 5, 1);
  const sim = new Mc189Simulation({ player, world });
  const grabs: LandingEvent[] = [];
  sim.subscribe(e => { if (e.type === 'ladderGrabbed') grabs.push(e); });
  sim.stepTick({ heldItem: 'ladder', useClicks: 1 });
  assert.equal(world.getBlock(0, 5, 0)?.facing, 'north');
  assert.equal(player.posY, 5.5 - 0.15);
  assert.equal(player.posX, 0.5 + Math.fround(0.15));
  assert.equal(player.fallDistance, 0);
  player.motionX = 0;
  for (let i = 0; i < 10; i++) sim.stepTick({ sneak: true });
  assert.equal(player.posY, 5.35);
  assert.equal(grabs.length, 1);
  assert.equal(grabs[0].fallHeight, 20);
  player.motionZ = 1;
  sim.stepTick({ sneak: true });
  assert.equal(player.motionY, (0.2 - MOVEMENT.gravityPerTick) * MOVEMENT.verticalDrag);
  assert.equal(player.boundingBox.maxZ, 0.875);
  world.removeBlock(0, 5, 1);
  assert.equal(isOnLadder(player, world), false);
  assert.equal(world.getBlock(0, 5, 0), undefined);
});

test('ladder requires a full vertical support face, 2/16 bounds, exact foot cell', () => {
  const world = new VoxelWorld().setBlock(0, 0, 0);
  const place = (face: BlockFace) => placeBlock(world, {
    type: 'BLOCK', blockPos: { x: 0, y: 0, z: 0 }, face, distance: 1, hitVec: { x: 0, y: 0, z: 0 },
  }, [], ladderBlock('north'));
  for (const facing of ['east', 'west', 'north', 'south'] as Facing[]) {
    const result = place(facing.toUpperCase() as BlockFace);
    assert.ok(result.type === 'blockPlaced');
    const { bounds: b } = result.block;
    assert.equal(result.block.facing, facing);
    assert.equal((b.maxX - b.minX) * (b.maxZ - b.minZ), 0.125);
    assert.equal(b.minX, facing === 'west' ? 0.875 : 0);
    assert.equal(b.minZ, facing === 'north' ? 0.875 : 0);
  }
  assert.equal(place('UP').type, 'blockPlaceFailed');
  assert.equal(isOnLadder(new LivingEntityState(-0.2, 0.99, 0.5), world), true);
  assert.equal(isOnLadder(new LivingEntityState(-0.2, 1, 0.5), world), false);
  world.removeBlock(0, 0, 0);
  world.setBlock(0, 0, 0, BED_HEAD);
  assert.equal(place('NORTH').type, 'blockPlaceFailed');
});

test('arena reset discards transient poses and removes recorded ladder and source cells', () => {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  player.pitch = 40;
  const world = createFlatArena(4).setBlock(2, 1, 2, ladderBlock('east')).setBlock(3, 1, 2, WATER);
  const sim = new Mc189Simulation({ world, player });
  const recorder = new TickRecorder({ fullRun: true });
  recorder.attach(sim);
  sim.stepTick({ heldItem: 'tnt', useClicks: 1 });
  const next = new Mc189Simulation();
  recorder.attach(next);
  next.stepTick();
  const run = structuredClone(recorder.captureFullRun()!);
  assert.equal(run.frames[0].primedTnt?.length, 1);
  assert.ok(run.frames[1].arenaReset);
  assert.equal(run.frames[1].primedTnt, undefined);
  const replay = reconstructWorldAtTick(run, 1);
  assert.equal(replay.getBlock(2, 1, 2)?.bounds.maxX, 0.125);
  assert.ok(replay.getBlock(3, 1, 2)?.water);
  const reset = reconstructWorldAtTick(run, 2);
  assert.equal(reset.getBlock(2, 1, 2), undefined);
  assert.equal(reset.getBlock(3, 1, 2), undefined);
  recorder.dispose();
});
