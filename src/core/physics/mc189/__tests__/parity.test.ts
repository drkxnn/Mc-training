import assert from 'node:assert/strict';
import test from 'node:test';
import type { InputListener } from '../../../input/inputManager';
import type { KeybindConfig } from '../../../types';
import {
  applyMouseDelta, attackEntity, AxisAlignedBB, cos, createBridgePlatform, createFlatArena, createInputBridge,
  floorDouble, getInterpolatedEntity, getMouseOver, HITBOX, ICE, knockBack, LivingEntityState, Mc189Simulation,
  moveEntity, moveFlying, MOVEMENT, PACKED_ICE, placeBlock, rayTraceBlocks, SIN_TABLE, sin, SOLID_BLOCK,
  stepLivingMovement, traceSegment, VANILLA_189_PROFILE, VoxelWorld, wrapAngleTo180,
  type PhysicsEvent, type TickInput,
} from '..';

const f = Math.fround;
const forward = { moveForward: 1, sprint: true };
const backRight = { moveForward: -1, moveStrafe: -1 };

function close(actual: number, expected: number, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);
}

function collect(sim: Mc189Simulation) {
  const events: PhysicsEvent[] = [];
  sim.subscribe(event => events.push(event));
  return events;
}

test('MathHelper uses float table indices, raw mouse counts and clamped pitch', () => {
  assert.equal(SIN_TABLE.length, 65536);
  assert.equal(sin(-0.00009), 0);
  assert.equal(cos(0), 1);
  assert.equal(sin(Math.PI / 2), 1);
  assert.equal(wrapAngleTo180(540), -180);
  assert.equal(wrapAngleTo180(-181), 179);
  assert.equal(floorDouble(-0.01), -1);
  assert.deepEqual(applyMouseDelta(0, 0, 1, 1, 0.5), { yaw: f(0.15), pitch: f(-0.15) });
  assert.equal(applyMouseDelta(0, 89, 0, -100).pitch, 90);
  assert.equal(applyMouseDelta(0, -89, 0, 100).pitch, -90);
});

test('20 TPS, fractional remainder before clamp, identical input replay across frames', () => {
  const make = () => new Mc189Simulation({
    player: new LivingEntityState(0, 1, 0, true), world: createFlatArena(8), readInput: () => forward,
  });
  const a = make(), b = make();
  assert.equal(a.advance(-1), 0);
  for (let i = 0; i < 80; i++) a.advance(12.5);
  for (let i = 0; i < 20; i++) b.stepTick(forward);
  assert.equal(a.tickCount, 20);
  assert.deepEqual(a.player, b.player);
  assert.equal(a.advance(25), 0);
  const view = getInterpolatedEntity(a.player, a.renderPartialTicks);
  close(view.z, (a.player.prevPosZ + a.player.posZ) / 2);
  assert.equal(a.advance(2500), 10);
  assert.equal(a.renderPartialTicks, 0.5);
  assert.equal(a.advance(25), 1);
  assert.equal(a.renderPartialTicks, 0);
});

test('60 ticks of sneak back/right retain inertia, then release clears the edge before the next Y pass', t => {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const sim = new Mc189Simulation({ world: createBridgePlatform(1, 1), player });
  const events = collect(sim);
  for (let i = 0; i < 60; i++) {
    sim.stepTick({ ...backRight, sneak: true });
    assert.equal(player.posY, 1);
    assert.ok(player.onGround && player.posX > -f(0.3) && player.posZ > -f(0.3));
    assert.equal(player.isCollidedHorizontally, false);
  }
  assert.ok(events.some(e => e.type === 'sneakEdgeClamp'));
  close(player.posX, -0.29349417933084326);
  assert.equal(player.posX, player.posZ);
  assert.ok(player.motionX < 0 && player.motionZ < 0);
  assert.equal(player.eyeHeight, f(f(1.62) - f(0.08)));
  close(player.boundingBox.maxY - player.posY, f(1.8));
  sim.stepTick(backRight);
  assert.ok(player.boundingBox.maxX < 0 && player.boundingBox.maxZ < 0 && player.motionY < 0);
  assert.equal(player.posY, 1); // Y precedes X/Z, the old footprint still overlaps.
  sim.stepTick(backRight);
  close(player.posY, 1 - 0.08 * f(0.98));
  assert.equal(player.onGround, false);
  assert.deepEqual(events.filter(e => e.type === 'playerFell').map(e => e.tick), [62]);
  t.diagnostic('Edge X/Z -0.2934941793, exit tick 61, first lower Y ' + player.posY + ' on tick 62');
});

test('diagonal sneak loop reduces both axes when each individual path is supported', () => {
  const corner = createFlatArena(1);
  corner.removeBlock(1, 0, 1);
  const e = new LivingEntityState(1.29, 1, 1.29, true);
  e.isSneaking = true;
  e.motionX = e.motionZ = 0.08;
  const edge = moveEntity(e, corner);
  assert.ok(edge);
  assert.equal(edge.x, 0);
  assert.equal(edge.z, 0);
  assert.equal(e.motionX, 0.08);
});

test('strict face contact, Y-X-Z resolution, low step and blocked headroom', () => {
  const cube = SOLID_BLOCK.bounds;
  assert.ok(!cube.intersectsWith(cube.offset(0, 1, 0)));
  assert.equal(cube.calculateXOffset(cube.offset(-1, 1, 0), 1), 1);
  assert.equal(cube.calculateXOffset(cube.offset(-1, 0, 0), 1), 0);
  assert.equal(cube.calculateZOffset(cube.offset(0, 0, 2), -2), -1);
  const world = createFlatArena(2).setBlock(1, 1, 0, {
    ...SOLID_BLOCK, bounds: new AxisAlignedBB(0, 0, 0, 1, 0.5, 1),
  });
  for (const ceiling of [false, true]) {
    const e = new LivingEntityState(0.5, 1, 0.5, true);
    e.motionX = 0.4;
    if (ceiling) world.setBlock(1, 3, 0);
    moveEntity(e, world);
    close(e.posX, ceiling ? 1 - f(0.3) : 0.9);
    close(e.posY, ceiling ? 1 : 1.5);
    assert.equal(e.isCollidedHorizontally, ceiling);
    assert.equal(e.motionX, ceiling ? 0 : 0.4);
  }
});

test('standing jump lands on tick 12, §3.3 cutoff accounts for the difference to the analytic peak', t => {
  const player = new LivingEntityState(0, 1, 0, true);
  const sim = new Mc189Simulation({ player, world: createFlatArena(2) });
  let peak = 0, uncut = 0, vy = f(0.42);
  for (let tick = 1; tick <= 12; tick++) {
    sim.stepTick({ jump: tick === 1 });
    peak = Math.max(peak, player.posY - 1);
    if (vy > 0) uncut += vy;
    vy = (vy - 0.08) * f(0.98);
    assert.equal(player.onGround, tick === 12);
    if (tick === 5) close(player.motionY, 0.0030162615090425808);
    if (tick === 6) close(player.motionY, -0.08 * f(0.98));
  }
  close(uncut, 1.2522, 0.002);
  close(peak, 1.249187078744681);
  close(uncut - peak, 0.0030162615090425808);
  assert.equal(player.posY, 1);
  t.diagnostic('Standing peak ' + peak + ', no-cutoff reference ' + uncut + ', landing 12 ticks');
});

test('successive sprint jumps on normal ground clear a four-block gap with retained velocity', t => {
  const player = new LivingEntityState(0.5, 1, -18.5, true);
  const world = new VoxelWorld().fillBox({ x: 0, y: 0, z: -20 }, { x: 0, y: 0, z: -1 })
    .fillBox({ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 10 });
  const sim = new Mc189Simulation({ player, world });
  for (let i = 0; i < 40; i++) sim.stepTick(forward);
  const distances: number[] = [];
  for (let jump = 0; jump < 3; jump++) {
    const start = player.posZ;
    if (jump === 2) assert.ok(start > 0 && start < HITBOX.playerHalfWidth);
    for (let tick = 1; tick <= 12; tick++) {
      sim.stepTick({ ...forward, jump: true });
      assert.equal(player.onGround, tick === 12);
    }
    distances.push(player.posZ - start);
  }
  close(distances[0], 3.629170002886964);
  close(distances[1], 4.150896346882962);
  close(distances[2], 4.251842764855963);
  assert.ok(distances[2] > 4.2 && player.posZ > 4 && player.posY === 1);
  t.diagnostic('Normal ground, consecutive sprint jumps: ' + distances.join(', '));
});

test('ice run-up changes measured flight across the same gap', t => {
  const world = new VoxelWorld().fillBox({ x: 0, y: 0, z: -20 }, { x: 0, y: 0, z: -1 }, ICE)
    .fillBox({ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 10 });
  const runner = new LivingEntityState(0.5, 1, -10, true);
  const gap = new Mc189Simulation({ player: runner, world });
  for (let i = 0; i < 60 && runner.posZ < -0.3; i++) gap.stepTick(forward);
  const takeoff = runner.posZ;
  assert.ok(takeoff < 0 && takeoff >= -HITBOX.playerHalfWidth);
  for (let i = 0; i < 12; i++) gap.stepTick({ ...forward, jump: i === 0 });
  assert.ok(runner.onGround && runner.posY === 1 && runner.posZ > 4);
  assert.ok(runner.posZ - takeoff > 4.2);
  close(runner.posZ - takeoff, 4.734202122069216);
  assert.equal(ICE.slipperiness, PACKED_ICE.slipperiness);
  t.diagnostic('Sprint jump from ice ' + (runner.posZ - takeoff));
});

test('45-degree normalization uses float intermediates, straight input retains 0.98 damping', () => {
  const e = new LivingEntityState(0, 0, 0);
  moveFlying(e, 1, 1, 0.1);
  assert.equal(e.motionX, f(f(0.1) / f(Math.sqrt(2))));
  assert.equal(e.motionX, e.motionZ);
  assert.equal(f(Math.hypot(e.motionX, e.motionZ)), f(0.1));
  const arena = createFlatArena(1);
  const straight = new LivingEntityState(0, 1, 0, true), diagonal = new LivingEntityState(0, 1, 0, true);
  stepLivingMovement(straight, { moveForward: 1 }, arena);
  stepLivingMovement(diagonal, { moveForward: 1, moveStrafe: 1 }, arena);
  close(Math.hypot(diagonal.posX, diagonal.posZ) / straight.posZ, 1 / 0.98, 1e-6);
});

test('double tap, hunger, sprint FOV and delayed air acceleration', () => {
  const player = new LivingEntityState(0, 1, 0, true);
  const sim = new Mc189Simulation({ player, world: createFlatArena(8) });
  sim.stepTick({ moveForward: 1 });
  assert.equal(player.sprintToggleTimer, 7);
  sim.stepTick();
  sim.stepTick({ moveForward: 1 });
  assert.ok(player.isSprinting);
  assert.equal(player.fovModifier, 1);
  sim.stepTick(forward);
  close(getInterpolatedEntity(player, 0.5).fovModifier, 1.0375, 1e-6);
  player.foodLevel = 6;
  sim.stepTick(forward);
  assert.equal(player.isSprinting, false);
  const air = new LivingEntityState(0, 10, 0);
  stepLivingMovement(air, forward, sim.world);
  close(air.posZ, f(f(0.98) * f(0.02)));
  assert.equal(air.jumpMovementFactor, f(f(0.02) + f(0.02) * 0.3));
  assert.equal(MOVEMENT.velocityCutoffThreshold, 0.005);
});

test('block DDA handles negative integer boundaries, all faces and near-parallel planes', () => {
  const box = SOLID_BLOCK.bounds;
  const centre = { x: 0.5, y: 0.5, z: 0.5 };
  for (const [axis, negative, positive] of [['x', 'WEST', 'EAST'], ['y', 'DOWN', 'UP'], ['z', 'NORTH', 'SOUTH']]) {
    assert.equal(box.calculateIntercept({ ...centre, [axis]: -1 }, centre)?.face, negative);
    assert.equal(box.calculateIntercept(centre, { ...centre, [axis]: 2 })?.face, positive);
  }
  assert.equal(box.calculateIntercept({ ...centre, x: -0.00001 }, { ...centre, x: 0.00001 }), null);
  const world = new VoxelWorld().setBlock(-1, 0, 0);
  const hit = traceSegment(world, { ...centre, x: 0 }, { ...centre, x: -2 });
  assert.equal(hit?.face, 'EAST');
  assert.equal(hit?.distance, 0);
  assert.equal(traceSegment(world, centre, { ...centre, x: -2 })?.distance, 0.5);
});

test('yaw zero on a voxel boundary follows the signed sine-table residual', () => {
  const p = new LivingEntityState(0, 0, 0);
  const world = new VoxelWorld().setBlock(0, 1, 4);
  assert.equal(rayTraceBlocks(world, p), null);
  world.setBlock(-1, 1, 4);
  assert.deepEqual(rayTraceBlocks(world, p)?.blockPos, { x: -1, y: 1, z: 4 });
});

test('bridging ray starts at current eye, clicks use one target and placement excludes every living box', () => {
  const player = new LivingEntityState(0.5, 1, -0.25, true);
  player.pitch = 82;
  player.isSneaking = true;
  const world = createBridgePlatform(1, 1);
  const sim = new Mc189Simulation({ player, world });
  const events = collect(sim);
  const hit = rayTraceBlocks(world, player);
  assert.ok(hit && hit.face === 'NORTH');
  assert.ok(hit.hitVec.y < 1 && hit.hitVec.y > 0);
  assert.deepEqual(placeBlock(world, { ...hit, distance: 4.51 }, [player]),
    { type: 'blockPlaceFailed', reason: 'OUT_OF_REACH' });
  assert.deepEqual(placeBlock(world, hit, [player, new LivingEntityState(0.5, 0, -0.5)]),
    { type: 'blockPlaceFailed', reason: 'INTERSECTS_ENTITY' });
  sim.stepTick({ useClicks: [2, 4], sneak: true });
  assert.equal(world.getBlock(0, 0, -1), SOLID_BLOCK);
  assert.ok(events.some(e => e.type === 'blockPlaced' && e.inputTimeMs === 2));
  assert.ok(events.some(e => e.type === 'blockPlaceFailed' && e.reason === 'ALREADY_OCCUPIED' && e.inputTimeMs === 4));
  player.pitch = 90;
  sim.stepTick({ useClicks: 1 });
  assert.ok(events.some(e => e.type === 'blockPlaceFailed' && e.reason === 'INTERSECTS_ENTITY'));
});

test('held use repeats every four ticks, discrete presses bypass delay even within one tick', () => {
  const sim = new Mc189Simulation();
  const events = collect(sim);
  for (let i = 0; i < 9; i++) sim.stepTick({ useHeld: true });
  assert.equal(sim.rightClickDelayTimer, 4);
  sim.stepTick({ useClicks: 2 });
  const failed = events.filter(e => e.type === 'blockPlaceFailed');
  assert.deepEqual(failed.filter(e => e.reason === 'NO_TARGET').map(e => e.tick), [1, 5, 9, 10, 10]);
  assert.equal(failed.filter(e => e.reason === 'COOLDOWN').length, 6);
  sim.stepTick({ useClicks: 1, breakingBlock: true });
  assert.equal(sim.rightClickDelayTimer, 3);
});

test('a held button builds on ticks 1, 5 and 9 before a discrete click hits the player box', () => {
  const world = createFlatArena(5).setBlock(0, 2, 4);
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const sim = new Mc189Simulation({ world, player });
  const events = collect(sim);
  for (let tick = 1; tick <= 9; tick++) sim.stepTick({ useHeld: true, useClicks: tick === 1 ? [1] : [] });
  assert.deepEqual(events.filter(e => e.type === 'blockPlaced').map(e => [e.tick, e.blockPos.z]),
    [[1, 3], [5, 2], [9, 1]]);
  assert.equal(events.filter(e => e.type === 'blockPlaceFailed' && e.reason === 'COOLDOWN').length, 6);
  sim.stepTick({ useClicks: 1 });
  assert.ok(events.some(e => e.type === 'blockPlaceFailed' && e.tick === 10 && e.reason === 'INTERSECTS_ENTITY'));
});

test('0.1F target border, nearest intersection, inside box and survival/creative occlusion', () => {
  const p = new LivingEntityState(0, 0, 0);
  const dummy = new LivingEntityState(0.38, 0, 2.5);
  const world = new VoxelWorld();
  const target = () => getMouseOver(world, p, [dummy]);
  const hit = target();
  assert.ok(hit.type === 'ENTITY');
  close(hit.distance, f(2.5 - f(0.3) - f(0.1)));
  const closer = new LivingEntityState(0, 0, 1.5);
  const nearest = getMouseOver(world, p, [dummy, closer]);
  assert.ok(nearest.type === 'ENTITY' && nearest.entity === closer);
  dummy.posX = 0.42;
  assert.equal(target().type, 'MISS');
  dummy.posX = dummy.posZ = 0;
  const inside = target();
  assert.ok(inside.type === 'ENTITY' && inside.distance === 0);
  // Avoid the cell boundary at X=0: the sine table gives yaw 0 a tiny negative X component.
  p.posX = dummy.posX = 0.5;
  dummy.posZ = 3.4;
  assert.equal(target().type, 'ENTITY');
  dummy.posZ = 3.41;
  world.setBlock(0, 1, 4);
  assert.equal(rayTraceBlocks(world, p)?.distance, 4);
  assert.equal(target().type, 'MISS');
  assert.equal(getMouseOver(world, p, [dummy], true).type, 'ENTITY');
  world.setBlock(0, 1, 1);
  assert.equal(target().type, 'BLOCK');
});

test('creative has longer block and entity reach, and no miss penalty', () => {
  const player = new LivingEntityState(0.5, 1, 0.25, true);
  const world = createFlatArena(6).setBlock(0, 2, 5);
  assert.equal(rayTraceBlocks(world, player), null);
  assert.equal(rayTraceBlocks(world, player, true)?.distance, 4.75);
  world.removeBlock(0, 2, 5);
  const sim = new Mc189Simulation({ player, world, creative: true });
  sim.stepTick({ attackClicks: 1, attackHeld: true });
  assert.equal(sim.leftClickCounter, 0);
  const other = new LivingEntityState(0.5, 1, 6.25, true);
  assert.equal(getMouseOver(world, player, [other], true).type, 'ENTITY');
  assert.deepEqual(attackEntity(player, other, world), { type: 'attackMiss', reason: 'SERVER_REACH' });
});

test('base velocity halving, Y cap before sprint impulse, hit slowdown and damage timers', () => {
  const a = new LivingEntityState(0, 1, 0), b = new LivingEntityState(0, 1, 2);
  const world = new VoxelWorld();
  a.setSprinting(true);
  a.serverSprintState = a.lastSprinting = true;
  a.motionZ = 0.25;
  b.motionX = 0.1;
  b.motionY = 0.3;
  const result = attackEntity(a, b, world);
  assert.ok(result.type === 'attackHit' && result.sprintBonus);
  assert.equal(b.motionX, 0.05);
  close(b.motionY, f(0.4) + 0.1);
  close(b.motionZ, f(0.4) + 0.5);
  assert.equal(a.motionZ, 0.25 * 0.6);
  assert.ok(!a.isSprinting && !a.serverSprintState && a.lastSprinting);
  assert.equal(b.hurtResistantTime, 20);
  assert.equal(b.hurtTime, 10);
  assert.deepEqual(attackEntity(a, b, world), { type: 'attackMiss', reason: 'INVULNERABLE' });
  b.hurtResistantTime = 11;
  a.attackDamage = 3;
  const stronger = attackEntity(a, b, world);
  assert.ok(stronger.type === 'attackHit' && !stronger.fullHit && stronger.damage === 2);
  assert.equal(b.hurtResistantTime, 11);
  close(b.motionZ, f(0.4) + 0.5);
  b.hurtResistantTime = 10;
  a.attackDamage = 1;
  const next = attackEntity(a, b, world);
  assert.ok(next.type === 'attackHit' && next.fullHit);
});

for (const [name, reset] of Object.entries<TickInput>({
  held: forward, 'W-tap': { sprint: true }, 'S-tap': { sprint: true, moveForward: -1 },
  'shift-tap': { ...forward, sneak: true },
  'block-hit': { ...forward, heldItem: 'sword', useClicks: 1, useHeld: true },
})) {
  test('two real raycast hits at T and T+10: ' + name, () => {
    const player = new LivingEntityState(0.5, 1, 0, true);
    const dummy = new LivingEntityState(0.5, 1, 2.5, true);
    // A wall keeps the moving, falling dummy in reach without teleporting it.
    const world = createFlatArena(6).fillBox({ x: 0, y: 1, z: 4 }, { x: 0, y: 5, z: 4 });
    const sim = new Mc189Simulation({ player, world, entities: [dummy] });
    const events = collect(sim);
    sim.stepTick(forward);
    sim.stepTick({ ...forward, attackClicks: 1 });
    assert.ok(player.isSprinting && !player.serverSprintState);
    assert.ok(dummy.posY > 1 && dummy.posZ > 3);
    sim.stepTick(reset);
    if (name === 'block-hit') assert.ok(player.isBlocking);
    for (let tick = 2; tick < 10; tick++) {
      sim.stepTick({ ...forward, attackClicks: Number(tick === 2 && name === 'block-hit') });
    }
    const tapped = name !== 'held';
    assert.equal(dummy.hurtResistantTime, 10);
    assert.equal(player.serverSprintState, tapped);
    sim.stepTick({ ...forward, attackClicks: 1 });
    const kb = events.filter(e => e.type === 'knockbackApplied');
    assert.deepEqual(kb.map(e => [e.tick, e.sprintBonus]), [[2, true], [12, tapped]]);
    close(kb[1].motionZ, f(0.4) + (tapped ? 0.5 : 0), 1e-7);
    assert.deepEqual(events.filter(e => e.type === 'sprintPacket').map(e => e.packet),
      tapped ? ['START_SPRINTING', 'STOP_SPRINTING', 'START_SPRINTING'] : ['START_SPRINTING']);
    assert.equal(events.filter(e => e.type === 'sprintReset').length, Number(tapped));
    assert.ok(!events.some(e => e.type === 'attackMiss'));
  });
}

test('sprint crit precedes enchantment damage and block reduction, custom profile is isolated', () => {
  const a = new LivingEntityState(0, 1, 0), b = new LivingEntityState(0, 1, 2);
  const sim = new Mc189Simulation({ player: a, entities: [b],
    profile: { maxHurtResistantTime: 6, knockbackHorizontal: 0.25 } });
  a.fallDistance = 1;
  a.setSprinting(true);
  a.serverSprintState = true;
  a.attackDamage = 2;
  a.enchantmentDamage = 1;
  b.isBlocking = true;
  const hit = attackEntity(a, b, sim.world, sim.profile);
  assert.ok(hit.type === 'attackHit' && hit.critical && hit.sprintBonus);
  assert.equal(b.damageTaken, 2.5);
  assert.equal(b.hurtResistantTime, 6);
  assert.equal(b.motionZ, 0.75);
  assert.equal(VANILLA_189_PROFILE.knockbackHorizontal, f(0.4));
});

test('coincident XZ fallback is reproducible and finite', () => {
  const a = new LivingEntityState(0, 1, 0);
  const b = new LivingEntityState(0, 1, 0), c = new LivingEntityState(0, 1, 0);
  knockBack(a, b, 0);
  knockBack(a, c, 0);
  assert.deepEqual(b, c);
  close(Math.hypot(b.motionX, b.motionZ), 0.4, 1e-7);
});

test('held miss locks nine following attacks, release clears after draining the queue', () => {
  const sim = new Mc189Simulation({ player: new LivingEntityState(0, 1, 0, true), world: createFlatArena(4) });
  const events = collect(sim);
  const click = { attackHeld: true, attackClicks: 1 };
  sim.stepTick(click);
  assert.equal(sim.leftClickCounter, 10);
  sim.entities.push(new LivingEntityState(0, 1, 2, true));
  for (let i = 1; i < 10; i++) {
    sim.stepTick(click);
    assert.equal(sim.leftClickCounter, 10 - i);
  }
  sim.stepTick(click);
  assert.deepEqual(events.filter(e => e.type === 'attackHit').map(e => e.tick), [11]);
  assert.equal(sim.leftClickCounter, 0);
  sim.entities.length = 0;
  sim.stepTick({ attackClicks: 2 });
  assert.equal(sim.leftClickCounter, 0);
  assert.deepEqual(events.filter(e => e.type === 'attackMiss').slice(-2).map(e => e.reason), ['MISS', 'COOLDOWN']);
});

test('input bridge samples live bindings, preserves between-tick clicks and applies browser Y once per frame', () => {
  let listener: InputListener | undefined;
  const pressed = new Set(['KeyI', 'KeyD']);
  const keybinds = { moveForward: 'KeyW', moveRight: 'KeyD', attack: 'Mouse0', useItem: 'Mouse2' } as KeybindConfig;
  const bridge = createInputBridge({
    isCodePressed: code => pressed.has(code),
    subscribe: fn => { listener = fn; return () => { listener = undefined; }; },
  }, () => ({ settings: { mcSensitivity: 100 }, keybinds }));
  const sim = new Mc189Simulation({ readInput: bridge.readInput });
  const events = collect(sim);
  keybinds.moveForward = 'KeyI';
  for (const timestamp of [1, 4, 7]) {
    listener?.({ kind: 'down', timestamp, code: 'Mouse2', action: 'useItem', repeat: false,
      device: 'mouse', deltaMs: null, epochMs: 0, modifiers: { ctrl: false, alt: false, shift: false, meta: false } });
  }
  assert.equal(sim.advance(25), 0);
  bridge.pointerDelta(2, 1);
  bridge.applyLook(sim);
  bridge.applyLook(sim);
  assert.equal(sim.player.pitch, f(0.15));
  assert.equal(sim.player.prevYaw, f(0.3));
  assert.equal(sim.advance(75), 2);
  assert.ok(sim.player.motionX < 0 && sim.player.motionZ > 0);
  assert.deepEqual(events.filter(e => e.type === 'blockPlaceFailed').map(e => [e.timeMs, e.inputTimeMs]),
    [[50, 1], [50, 4], [50, 7]]);
  bridge.dispose();
  assert.equal(listener, undefined);
});

test('Java float table indexing truncates, then saturates at the int range', () => {
  for (let i = 0; i < 65536; i++) {
    assert.equal(SIN_TABLE[i], f(Math.sin(i * Math.PI * 2 / 65536)));
  }
  for (const angle of [-123.456, -0.003, 1.23456789, 180.1]) {
    const index = f(f(angle) * f(10430.378));
    assert.equal(sin(angle), SIN_TABLE[Math.trunc(index) & 65535]);
    assert.equal(cos(angle), SIN_TABLE[Math.trunc(f(index + 16384)) & 65535]);
  }
  assert.equal(sin(300000), SIN_TABLE[65535]);
  assert.equal(cos(-300000), SIN_TABLE[0]);
});

test('render rays sample eye and target between ticks, click rays use the full tick pose', () => {
  const p = new LivingEntityState(0.5, 1, 0.5, true);
  const target = new LivingEntityState(-0.5, 1, 3, true);
  const world = createFlatArena(5).setBlock(0, 2, 4);
  p.posX += 1;
  target.posX += 3;
  assert.equal(rayTraceBlocks(world, p, false, 0)?.face, 'NORTH');
  assert.equal(getMouseOver(world, p, [target], false, undefined, 0.5).type, 'ENTITY');
  assert.equal(getMouseOver(world, p, [target]).type, 'MISS');
  assert.equal(p.posX, 1.5);
  assert.equal(target.posX, 2.5);
  p.prevPitch = 89;
  p.pitch = f(0.000001);
  assert.equal(getInterpolatedEntity(p, 1).pitch, p.pitch);
});

test('attack precedes use even on release and blocked attacks cannot start breaking', () => {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const world = createFlatArena(5).setBlock(0, 2, 4);
  const sim = new Mc189Simulation({ player, world });
  sim.stepTick({ attackClicks: 1, useClicks: 1 });
  assert.equal(sim.rightClickDelayTimer, 0);
  world.removeBlock(0, 2, 4);
  sim.stepTick({ attackClicks: 1, attackHeld: true });
  world.setBlock(0, 2, 4);
  sim.stepTick({ attackClicks: 1, attackHeld: true, useClicks: 1 });
  assert.equal(sim.leftClickCounter, 9);
  assert.equal(world.getBlock(0, 2, 3), SOLID_BLOCK);
});

test('invulnerable target still causes client sprint slowdown without consuming server sprint', () => {
  const a = new LivingEntityState(0, 1, 0), b = new LivingEntityState(0, 1, 2);
  a.motionX = -0.4;
  a.motionZ = 0.7;
  a.setSprinting(true);
  a.serverSprintState = a.lastSprinting = true;
  b.hurtResistantTime = 11;
  b.lastDamage = 1;
  assert.deepEqual(attackEntity(a, b, new VoxelWorld()), { type: 'attackMiss', reason: 'INVULNERABLE' });
  assert.equal(a.motionX, -0.4 * 0.6);
  assert.equal(a.motionZ, 0.7 * 0.6);
  assert.ok(!a.isSprinting && a.serverSprintState && a.lastSprinting);
  assert.equal(b.motionZ, 0);
});

test('Escape, blur and lock loss flush presses, held inputs and unapplied mouse counts', () => {
  const doc = Object.assign(new EventTarget(), { defaultView: new EventTarget(), pointerLockElement: null as Element | null });
  const canvas = { ownerDocument: doc } as unknown as Element;
  const pressed = new Set<string>();
  let listener: InputListener;
  const keybinds = { moveForward: 'KeyW', attack: 'Mouse0', useItem: 'Mouse2' } as KeybindConfig;
  const bridge = createInputBridge({
    isCodePressed: code => pressed.has(code),
    subscribe: fn => { listener = fn; return () => {}; },
  }, () => ({ settings: { mcSensitivity: 100 }, keybinds }), canvas);
  const press = (code: string, timestamp = 1) => {
    pressed.add(code);
    listener({ code, timestamp, action: null, device: code.startsWith('Mouse') ? 'mouse' : 'keyboard',
      kind: 'down', repeat: false, deltaMs: null, epochMs: 0,
      modifiers: { ctrl: false, alt: false, shift: false, meta: false } });
  };
  const lock = (element: Element | null) => {
    doc.pointerLockElement = element;
    doc.dispatchEvent(new Event('pointerlockchange'));
  };
  const sim = new Mc189Simulation();
  doc.pointerLockElement = canvas;
  press('Mouse0', 0);
  doc.dispatchEvent(new Event('pointerlockchange'));
  assert.deepEqual(bridge.readInput().attackClicks, [0]);
  for (const reset of [
    () => press('Escape'), () => doc.defaultView.dispatchEvent(new Event('blur')),
    () => { lock(null); press('Mouse0'); lock(canvas); },
  ]) {
    press('KeyW');
    press('Mouse0');
    press('Mouse2');
    bridge.pointerDelta(40, 50);
    reset();
    bridge.applyLook(sim);
    const input = bridge.readInput();
    assert.equal(input.moveForward, 0);
    assert.ok(!input.attackHeld && !input.useHeld);
    assert.deepEqual(input.attackClicks, []);
    assert.deepEqual(input.useClicks, []);
    assert.equal(sim.player.pitch, 0);
    press('Mouse0', 2);
    press('Mouse0', 3);
    assert.deepEqual(bridge.readInput().attackClicks, [2, 3]);
    assert.deepEqual(bridge.readInput().attackClicks, []);
  }
  bridge.dispose();
  assert.deepEqual(bridge.readInput(), {});
});
