import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BEDWARS_FIREBALL_PROFILE, createFlatArena, LivingEntityState, Mc189Simulation,
  predictEnderPearlTrajectory, SOLID_BLOCK, VANILLA_FIREBALL_PROFILE, WATER,
  type PhysicsEvent, type SimulationOptions,
} from '..';

const f = Math.fround;
const at = (z: number, x = 0.5) => new LivingEntityState(x, 1, z, true);

function setup(options: SimulationOptions = {}) {
  const sim = new Mc189Simulation({
    player: at(0.5), world: createFlatArena(8), disableRandomSpread: true, ...options,
  });
  const events: PhysicsEvent[] = [];
  sim.subscribe(e => events.push(e));
  return { sim, events, player: sim.player, world: sim.world };
}

function ticks(sim: Mc189Simulation, count: number) {
  for (let i = 0; i < count; i++) sim.stepTick();
}

function draw(sim: Mc189Simulation, count = 20) {
  sim.startBowDraw();
  ticks(sim, count);
  return sim.releaseBow();
}

test('bow threshold, nonlinear speed and critical cap at 20 ticks', t => {
  const { sim, events } = setup();
  for (const n of [0, 1, 2]) assert.equal(draw(sim, n), null);
  assert.equal(events.filter(e => e.type === 'projectileSpawned').length, 0);
  const short = draw(sim, 3)!;
  assert.equal(short.motionZ, f(0.10750000923871994 * 3));
  assert.equal(short.isCritical, false);
  assert.equal(draw(sim, 19)!.isCritical, false);
  for (const n of [20, 25]) {
    const arrow = draw(sim, n)!;
    assert.equal(arrow.isCritical, true);
    assert.equal(Math.hypot(arrow.motionX, arrow.motionY, arrow.motionZ), 3);
    if (n === 20) t.diagnostic('Arrow launch speed ' + arrow.motionZ + ' blocks/tick');
  }
  assert.equal(sim.releaseBow(), null);
});

test('horizontal full draw: exact spawn, 3 B/t and independent 20/40-tick geometric sums', () => {
  const { sim, player } = setup();
  player.yaw = player.prevYaw = 90;
  const p = draw(sim)!;
  const { posX, posY, posZ } = p;
  assert.equal(posX, player.posX);
  assert.equal(posY, player.posY + f(1.62) - f(0.1));
  assert.equal(posZ, player.posZ - f(0.16));
  assert.equal(p.motionX, -3);
  assert.equal(p.motionY, 0);
  for (const n of [20, 40]) {
    ticks(sim, 20);
    // Sum v(t) before drag. Gravity first affects displacement on tick two.
    const d = f(0.99), g = f(0.05), sum = (1 - d ** n) / (1 - d);
    assert.equal(p.ticksInAir, n);
    assert.ok(Math.abs(posX - p.posX - 3 * sum) < 1e-10);
    assert.ok(Math.abs(posY - p.posY - g * (n - sum) / (1 - d)) < 1e-10);
    assert.ok(Math.abs(p.motionY + g * sum) < 1e-12);
  }
});

test('draw and sword block apply the same 0.2F input factor and slot changes cancel the use', () => {
  for (const heldItem of ['bow', 'sword'] as const) {
    const { sim, player } = setup();
    player.setSprinting(true);
    for (let t = 0; t < 20; t++) {
      sim.stepTick({ heldItem, useHeld: true, useItem: false, moveForward: 1, moveStrafe: 1, sprint: true });
      assert.equal(player.isUsingItem, true);
      assert.equal(player.isSprinting, false);
      if (!t) {
        const drag = f(f(0.91) * f(0.6));
        const accel = f(f(0.1) * f(f(0.16277136) / f(f(drag * drag) * drag)));
        const step = f(f(f(0.2) * f(0.98)) * accel);
        assert.equal(player.posX, 0.5 + step);
        assert.equal(player.posZ, 0.5 + step);
      }
    }
    sim.stepTick({ heldItem: 'hand', sprint: true, moveForward: 1 });
    assert.equal(player.isUsingItem || player.isDrawingBow || player.isBlocking, false);
    assert.equal(player.bowChargeTicks, 0);
    assert.equal(sim.projectiles.length, 0);
    assert.equal(player.isSprinting, true);
  }
});

test('held bow slows both axes, ends sprint, smooths FOV before movement and fires once on release', () => {
  const { sim, player, events } = setup();
  player.setSprinting(true);
  sim.stepTick({ heldItem: 'bow', useHeld: true, moveForward: 1, moveStrafe: 1, sprint: true });
  assert.equal(player.isSprinting, false);
  assert.equal(player.bowChargeTicks, 1);
  assert.equal(player.sprintToggleTimer, 0);
  assert.equal(player.posX, player.posZ);
  assert.ok(Math.abs(player.posX - 0.5196) < 1e-6);
  for (let i = 1; i < 21; i++) {
    const before = player.fovModifier;
    sim.stepTick({ heldItem: 'bow', useHeld: true });
    const target = f(1 - f(f(f(i / 20) ** 2) * f(0.15)));
    assert.equal(player.fovModifier, f(before + f(f(target - before) * 0.5)));
  }
  sim.stepTick({ heldItem: 'bow', useHeld: false });
  sim.stepTick();
  assert.equal(player.isDrawingBow, false);
  assert.equal(events.filter(e => e.type === 'projectileSpawned').length, 1);
  assert.equal(sim.projectiles[0].isCritical, true);
});

test('arrow integrates position before drag and gravity, sticks short of wall, releases when block vanishes', () => {
  const { sim, world, player, events } = setup();
  world.setBlock(0, 2, 8);
  const arrow = draw(sim)!;
  let y = 1 + f(1.62) - f(0.1), z = 0.5, vy = 0, vz = 3;
  assert.equal(arrow.posX, player.posX - f(0.16));
  for (let i = 0; i < 2; i++) {
    sim.stepTick();
    assert.equal(arrow.prevPosY, y);
    y += vy;
    z += vz;
    vy = vy * f(0.99) - f(0.05);
    vz *= f(0.99);
    assert.deepEqual([arrow.posY, arrow.posZ, arrow.motionY, arrow.motionZ], [y, z, vy, vz]);
  }
  sim.stepTick();
  assert.ok(arrow.inGround && !arrow.isCritical);
  assert.ok(Math.abs(arrow.posZ - 7.95) < 0.0001);
  assert.equal(arrow.shake, 7);
  assert.ok(events.some(e => e.type === 'projectileHitBlock' && e.hitVec.z === 8));
  const stuck = arrow.posZ;
  ticks(sim, 10);
  assert.equal(arrow.posZ, stuck);
  world.removeBlock(0, 2, 8);
  sim.stepTick();
  assert.ok(!arrow.inGround && arrow.ticksInAir === 0);
});

test('solid block clips the sweep before a target, but only arrows skip non-solid plants', () => {
  for (const solid of [true, false]) {
    const target = at(3);
    const { sim, world, events } = setup({ entities: [target] });
    world.setBlock(0, 2, 1, { ...SOLID_BLOCK, solid });
    sim.throwSnowball();
    sim.stepTick();
    assert.ok(events.some(e => e.type === 'projectileHitBlock'));
    assert.equal(sim.projectiles.length, 0);
    const arrow = draw(sim)!;
    sim.stepTick();
    assert.equal(arrow.inGround, solid);
    assert.equal(target.damageTaken > 0, !solid);
    if (solid) {
      ticks(sim, 1199);
      assert.equal(sim.projectiles.length, 1);
      sim.stepTick();
      assert.equal(sim.projectiles.length, 0);
    }
  }
});

test('Power and Punch apply on top of owner-based knockback, rejected arrows bounce', () => {
  for (const immune of [false, true]) {
    const target = at(2);
    const { sim, player } = setup({ entities: [target], profile: { punchLevel: 2, powerLevel: 1 } });
    const arrow = draw(sim)!;
    player.posX = 2;
    if (immune) {
      target.hurtResistantTime = 20;
      target.lastDamage = 30;
    }
    sim.stepTick();
    if (immune) {
      assert.equal(arrow.motionZ, 3 * f(-0.1) * f(0.99));
      assert.equal(arrow.ticksInAir, 0);
      assert.equal(target.damageTaken, 0);
    } else {
      assert.equal(target.damageTaken, 9); // first seeded crit roll is zero
      assert.equal(target.motionY, -0.08 * f(0.98) / 2 + f(0.4) + 0.1);
      assert.ok(target.motionX < 0 && target.motionZ > 1.2);
      assert.equal(sim.projectiles.length, 0);
    }
  }
});

test('pearl uses tick-start position, resets client motion and fall state, deals fall damage once', () => {
  const { sim, player, world, events } = setup();
  world.setBlock(0, 2, 3);
  const pearl = sim.throwEnderPearl()!;
  sim.stepTick();
  const destination = { x: 0.5 - f(0.16), y: 1 + f(1.62) - f(0.1), z: 2 };
  assert.equal(pearl.posZ, destination.z);
  player.posY = 4;
  player.fallDistance = 11;
  player.riding = true;
  player.motionX = 0.3;
  player.motionY = -0.5;
  player.motionZ = 0.1;
  sim.stepTick();
  const hit = events.find(e => e.type === 'projectileHitBlock');
  assert.equal(hit?.hitVec.z, 3);
  const teleport = events.find(e => e.type === 'enderPearlTeleport');
  assert.deepEqual(teleport?.position, destination);
  assert.deepEqual({ x: player.posX, y: player.posY, z: player.posZ }, destination);
  assert.equal(player.prevPosZ, player.posZ);
  assert.equal(player.boundingBox.minY, destination.y);
  assert.deepEqual([player.motionX, player.motionY, player.motionZ, player.fallDistance], [0, 0, 0, 0]);
  assert.ok(!player.onGround && !player.riding);
  assert.equal(player.damageTaken, 5);
  assert.equal(player.hurtResistantTime, 20);
  assert.equal(sim.projectiles.length, 0);
  assert.equal(setup({ creative: true }).sim.throwEnderPearl(), null);
});

test('upward pearl never hits the thrower or reports contact in open air', () => {
  const { sim, player, events } = setup();
  player.pitch = -35;
  const pearl = sim.throwEnderPearl()!;
  ticks(sim, 35);
  assert.ok(pearl.posY > player.posY && pearl.posZ > 30);
  assert.deepEqual(sim.projectiles, [pearl]);
  assert.ok(!events.some(e => e.type === 'projectileHitBlock' ||
    e.type === 'projectileHitEntity' || e.type === 'enderPearlTeleport'));
});

test('a descending side hit just below the lip drops outside instead of standing on top', () => {
  const { sim, player, world, events } = setup();
  world.setBlock(0, 2, 2);
  const pearl = sim.throwEnderPearl()!;
  pearl.posZ = 1.96;
  pearl.posY = 3.01;
  pearl.motionY = -0.5;
  pearl.motionZ = 1;
  sim.stepTick();
  assert.equal(events.find(e => e.type === 'projectileHitBlock')?.face, 'NORTH');
  assert.equal(player.boundingBox.maxZ, 2);
  ticks(sim, 3);
  assert.ok(player.posY < 3 && !player.onGround);
});

test('a one-block tunnel can register a pearl impact without forcing the player through its floor', () => {
  const { sim, player, world, events } = setup();
  for (const y of [1, 3]) world.fillBox({ x: -1, y, z: 1 }, { x: 1, y, z: 5 });
  world.setBlock(0, 2, 4);
  const predicted = predictEnderPearlTrajectory(sim).impact;
  assert.equal(predicted?.teleportPos, null);
  sim.throwEnderPearl();
  ticks(sim, 3);
  assert.ok(events.some(e => e.type === 'projectileHitBlock'));
  assert.ok(!events.some(e => e.type === 'enderPearlTeleport'));
  assert.equal(player.posZ, 0.5);
  assert.equal(sim.projectiles.length, 0);
});

test('pearl ignores non-solid cells and teleports only on a real non-owner hit', () => {
  const target = at(3.5);
  const { sim, world, events } = setup({ entities: [target] });
  world.setBlock(0, 2, 1, { ...SOLID_BLOCK, solid: false });
  sim.throwEnderPearl();
  sim.stepTick();
  assert.equal(sim.projectiles.length, 1);
  sim.stepTick();
  assert.equal(events.find(e => e.type === 'projectileHitEntity')?.target, target);
  assert.ok(!events.some(e => e.type === 'projectileHitBlock'));
  assert.equal(events.filter(e => e.type === 'enderPearlTeleport').length, 1);
});

test('near wall, ceiling and floor edge leave the full player box clear on the impact side', () => {
  for (const face of ['NORTH', 'DOWN', 'UP'] as const) {
    const { sim, player, world, events } = setup({ player: at(0.35) });
    if (face === 'NORTH') world.setBlock(0, 2, 2);
    if (face === 'DOWN') {
      world.setBlock(0, 3, 0);
      player.pitch = -90;
    }
    if (face === 'UP') {
      // Hand offset brings the tick-start point within 0.3 of a raised edge.
      player.posX = 0.4;
      world.setBlock(-1, 1, 0);
      player.pitch = 90;
    }
    const predicted = predictEnderPearlTrajectory(sim).impact;
    sim.throwEnderPearl();
    for (let i = 0; i < 4 && sim.projectiles.length; i++) sim.stepTick();
    const hit = events.find(e => e.type === 'projectileHitBlock');
    const tp = events.find(e => e.type === 'enderPearlTeleport');
    assert.ok(tp && hit && predicted);
    assert.equal(hit.face, face);
    assert.deepEqual(world.getCollidingBoundingBoxes(player.boundingBox), [], face);
    assert.deepEqual(tp.position, predicted.teleportPos);
    assert.deepEqual(tp.position, { x: player.posX, y: player.posY, z: player.posZ });
    assert.deepEqual(tp.position, { x: player.prevPosX, y: player.prevPosY, z: player.prevPosZ });
    if (face === 'NORTH') assert.ok(player.boundingBox.maxZ <= hit.hitVec.z);
    if (face === 'DOWN') assert.ok(player.boundingBox.maxY <= hit.hitVec.y);
    if (face === 'UP') assert.ok(player.boundingBox.minY >= hit.hitVec.y);
  }
});

test('snowball sweep hits nearest expanded box with no damage, PvP knockback requires opt-in', () => {
  for (const mode of ['dummy', 'vanilla', 'pvp']) {
    const near = at(1.8, 0.93), far = at(2.2);
    near.isPlayer = mode !== 'dummy';
    const { sim, player, events } = setup({ entities: [far, near], profile: { snowballPlayerKnockback: mode === 'pvp' } });
    player.motionZ = 0.25;
    const ball = sim.throwSnowball();
    assert.equal(ball.motionZ, 1.5);
    assert.ok(ball.posX < near.boundingBox.minX);
    sim.stepTick();
    const hit = events.find(e => e.type === 'projectileHitEntity');
    assert.equal(hit?.target, near);
    assert.equal(hit?.hitVec.z, near.boundingBox.minZ - f(0.3));
    assert.equal(near.damageTaken, 0);
    assert.equal(near.motionZ > 0, mode !== 'vanilla');
    assert.equal(near.hurtResistantTime, mode === 'vanilla' ? 0 : 20);
    assert.equal(far.hurtResistantTime, 0);
  }
});

test('water slows projectiles without blocking rays, spread is replayable by seed', () => {
  const { sim, world } = setup();
  world.setBlock(0, 2, 0, WATER);
  const snow = sim.throwSnowball();
  sim.stepTick();
  assert.equal(snow.motionZ, 1.5 * f(0.8));
  assert.equal(snow.motionY, -f(0.03));
  const arrow = draw(sim)!;
  sim.stepTick();
  assert.equal(arrow.motionZ, 3 * f(0.6));
  const spread = (seed: number) => setup({ disableRandomSpread: false, seed }).sim.throwSnowball().motionX;
  assert.equal(spread(123), spread(123));
  assert.notEqual(spread(123), spread(456));
});

test('vanilla fireball starts at rest, adds power before drag and never drops', () => {
  const { sim } = setup({ fireballProfile: VANILLA_FIREBALL_PROFILE });
  sim.stepTick({ heldItem: 'fireball', useClicks: 1 });
  assert.equal(sim.projectiles.length, 0);
  const ball = sim.launchFireball()!;
  let v = 0, z = 0.5;
  for (let i = 0; i < 40; i++) {
    sim.stepTick();
    z += v;
    v = (v + 0.1) * f(0.95);
    assert.equal(ball.posZ, z);
    assert.equal(ball.motionZ, v);
    assert.equal(ball.posY, 1);
    assert.equal(Math.abs(ball.motionY), 0);
  }
});

test('attack picks a reachable incoming fireball through its enlarged margin and transfers ownership', () => {
  const enemy = at(4.5);
  enemy.yaw = 180;
  const { sim, player, events } = setup({ entities: [enemy], fireballProfile: BEDWARS_FIREBALL_PROFILE });
  const ball = sim.launchFireball(enemy)!;
  assert.ok(ball.motionZ < 0);
  sim.stepTick({ attackClicks: [123] });
  assert.equal(sim.target.type, 'FIREBALL');
  assert.equal(ball.motionZ, 1.1 * f(0.95));
  assert.equal(ball.powerZ, 0.1);
  assert.equal(ball.ownerId, player.id);
  const event = events.find(e => e.type === 'fireballDeflected');
  assert.equal(event?.previousOwnerId, enemy.id);
  assert.equal(event?.inputTimeMs, 123);
});

test('owner grace expires on air tick 5 or 25, pearls keep flying through their owner', () => {
  for (const kind of ['snowball', 'arrow', 'ender_pearl', 'fireball'] as const) {
    const { sim, events } = setup();
    const shot = kind === 'arrow' ? draw(sim)! : kind === 'snowball' ? sim.throwSnowball()
      : kind === 'ender_pearl' ? sim.throwEnderPearl()! : sim.launchFireball()!;
    const grace = kind === 'fireball' ? 25 : 5;
    shot.ticksInAir = grace - 2;
    const crossOwner = () => {
      shot.posZ = -1;
      shot.motionZ = 3;
      sim.stepTick();
    };
    crossOwner();
    assert.equal(sim.projectiles.length, 1);
    assert.ok(!events.some(e => e.type === 'projectileHitEntity'));
    crossOwner();
    assert.equal(shot.ticksInAir, grace);
    assert.equal(events.some(e => e.type === 'projectileHitEntity' && e.tick === sim.tickCount), kind !== 'ender_pearl', kind);
    assert.equal(sim.projectiles.length, kind === 'ender_pearl' ? 1 : 0);
  }
});

test('deflection respects reach and nearer walls, explosion rays respect cover', () => {
  for (const wall of [true, false]) {
    const enemy = at(wall ? 4.5 : 6);
    enemy.yaw = 180;
    const { sim, events, world } = setup({ entities: [enemy], fireballProfile: BEDWARS_FIREBALL_PROFILE });
    if (wall) world.setBlock(0, 2, 2);
    const ball = sim.launchFireball(enemy)!;
    sim.stepTick({ attackClicks: 1 });
    assert.equal(ball.ownerId, enemy.id);
    assert.ok(!events.some(e => e.type === 'fireballDeflected'));
  }
  const target = at(3.5);
  const { sim, world, events } = setup({ entities: [target], fireballProfile: BEDWARS_FIREBALL_PROFILE });
  world.fillBox({ x: -1, y: 1, z: 2 }, { x: 1, y: 4, z: 2 });
  sim.launchFireball();
  ticks(sim, 2);
  assert.ok(events.some(e => e.type === 'fireballExploded'));
  assert.equal(target.motionZ, 0);
  assert.equal(target.damageTaken, 1); // constant damage offset remains at zero exposure
});

test('direct fireball damage precedes the blast and shares its invulnerability window', () => {
  const target = at(2);
  const { sim, events } = setup({ entities: [target], fireballProfile: BEDWARS_FIREBALL_PROFILE });
  sim.stepTick({ useClicks: [20], heldItem: 'fireball' });
  assert.deepEqual(events.slice(0, 3).map(e => e.type),
    ['projectileSpawned', 'projectileHitEntity', 'fireballExploded']);
  const impact = 1 - f(Math.sqrt(1.5 ** 2 + f(1.62) ** 2)) / 4;
  const blast = Math.floor((impact ** 2 + impact) / 2 * 8 * 4 + 1);
  assert.equal(target.damageTaken, Math.max(6, blast));
  assert.equal(target.hurtResistantTime, 20);
  assert.ok(target.motionZ > 0.4);
});

test('fireball jump has repeatable height, cooldown and capped self damage', t => {
  const { sim, player, events, world } = setup({ fireballProfile: BEDWARS_FIREBALL_PROFILE });
  player.yaw = 180;
  player.pitch = 60;
  world.setBlock(1, 1, 0, SOLID_BLOCK, true);
  world.setBlock(6, 1, 0, SOLID_BLOCK, true);
  assert.ok(sim.launchFireball());
  assert.equal(sim.launchFireball(), null);
  ticks(sim, 2);
  assert.ok(events.some(e => e.type === 'fireballExploded' && e.tick === 2));
  assert.equal(player.motionY, 0.7928044939041138);
  assert.equal(player.motionZ, 0.6964350342750549);
  assert.equal(player.damageTaken, 2);
  assert.equal(world.getBlock(1, 1, 0), undefined);
  assert.equal(world.getBlock(6, 1, 0), SOLID_BLOCK);
  assert.equal(world.getBlock(0, 0, 0), SOLID_BLOCK);
  let peak = 0;
  for (let i = 0; i < 35; i++) {
    sim.stepTick();
    peak = Math.max(peak, player.posY - 1);
  }
  assert.equal(peak, 3.9050052670068833);
  assert.ok(sim.launchFireball());
  t.diagnostic('BedWars preset, yaw 180, pitch 60, jump height ' + peak + ' blocks');
});

test('predictEnderPearlTrajectory matches real throwEnderPearl impact block, face, hitVec and teleport pos', () => {
  const scenarios = [
    { yaw: 0, pitch: -14, target: { x: 0, y: 0, z: 32 }, fill: true },
    { yaw: -12.5, pitch: -34, target: { x: 9, y: 4, z: 42 }, fill: true },
    { yaw: 20, pitch: -14, target: { x: -7, y: 1, z: 18 }, fill: false }, // side-wall hit on vertical pillar
  ];
  for (const s of scenarios) {
    const { sim, player, world, events } = setup({ disableRandomSpread: true });
    if (s.fill) {
      world.fillBox(
        { x: s.target.x - 4, y: s.target.y, z: s.target.z - 5 },
        { x: s.target.x + 4, y: s.target.y, z: s.target.z + 5 },
      );
    } else {
      world.fillBox(
        { x: s.target.x - 2, y: s.target.y - 2, z: s.target.z },
        { x: s.target.x + 2, y: s.target.y + 6, z: s.target.z },
      );
    }
    player.yaw = player.prevYaw = s.yaw;
    player.pitch = player.prevPitch = s.pitch;

    const predicted = predictEnderPearlTrajectory(sim, 120);
    assert.ok(predicted.impact, `expected predicted impact for yaw=${s.yaw} pitch=${s.pitch}`);
    assert.ok(predicted.points.length >= 2);
    // Ensure prediction is pure and did not mutate sim state
    assert.equal(sim.projectiles.length, 0);
    assert.equal(sim.tickCount, 0);

    const pearl = sim.throwEnderPearl();
    assert.ok(pearl);
    for (let i = 0; i < 120 && sim.projectiles.length > 0; i++) sim.stepTick();

    const hit = events.find(e => e.type === 'projectileHitBlock');
    const tp = events.find(e => e.type === 'enderPearlTeleport');
    assert.ok(hit && tp);
    assert.deepEqual(predicted.impact.blockPos, hit.blockPos);
    assert.equal(predicted.impact.face, hit.face);
    assert.deepEqual(predicted.impact.pos, hit.hitVec);
    assert.deepEqual(predicted.impact.teleportPos, tp.position);
  }
});
