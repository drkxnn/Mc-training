import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attackEntity, BEDWARS_FIREBALL_PROFILE, createFlatArena, LivingEntityState, Mc189Simulation, pingDelayTicks,
  type PhysicsEvent, type SimulationOptions, type TickInput,
} from '..';

function setup(simulatedPingMs?: number, options: SimulationOptions = {}) {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const dummy = new LivingEntityState(0.5, 1, 2.5, true);
  dummy.yaw = dummy.prevYaw = 180;
  const sim = new Mc189Simulation({
    world: createFlatArena(8), player, entities: [dummy], disableRandomSpread: true,
    fireballProfile: BEDWARS_FIREBALL_PROFILE,
    ...(simulatedPingMs !== undefined && { profile: { simulatedPingMs } }), ...options,
  });
  const events: PhysicsEvent[] = [];
  sim.subscribe(e => events.push(e));
  return { sim, player, dummy, events };
}

const firstTick = (events: PhysicsEvent[], type: PhysicsEvent['type']) => events.find(e => e.type === type)?.tick;

test('ping conversion: oneWay = round(ping / 2 / 50), RTT = round(ping / 50)', () => {
  assert.deepEqual(pingDelayTicks(0), { oneWayTicks: 0, rttTicks: 0 });
  assert.deepEqual(pingDelayTicks(30), { oneWayTicks: 0, rttTicks: 1 });
  assert.deepEqual(pingDelayTicks(100), { oneWayTicks: 1, rttTicks: 2 });
  assert.deepEqual(pingDelayTicks(110), { oneWayTicks: 1, rttTicks: 2 });
  assert.deepEqual(pingDelayTicks(150), { oneWayTicks: 2, rttTicks: 3 });
  assert.throws(() => new Mc189Simulation({ profile: { simulatedPingMs: 151 } }), RangeError);
  assert.throws(() => new Mc189Simulation({ profile: { simulatedPingMs: -1 } }), RangeError);
  assert.equal(new Mc189Simulation().profile.simulatedPingMs, 0);
});

test('simulatedPingMs = 0 acts immediately and is bit-identical to the default profile', () => {
  const input = (tick: number): TickInput => ({
    moveForward: tick % 11 < 8 ? 1 : -1, sprint: true, jump: tick % 7 === 0,
    heldItem: tick % 2 ? 'sword' : tick % 4 ? 'snowball' : 'fireball',
    attackClicks: tick % 3 === 0 ? 1 : 0, useClicks: tick % 5 === 0 ? 1 : 0,
  });
  const a = setup(0), b = setup();
  for (let i = 1; i <= 80; i++) {
    a.sim.stepTick(input(i));
    b.sim.stepTick(input(i));
    assert.equal(a.sim.pendingServerEffects, 0);
  }
  assert.deepEqual(a.player, b.player);
  assert.deepEqual(a.sim.entities, b.sim.entities);
  assert.deepEqual(a.sim.projectiles, b.sim.projectiles);
  assert.deepEqual(a.events.map(e => e.type + '@' + e.tick), b.events.map(e => e.type + '@' + e.tick));
  assert.ok(a.events.some(e => e.type === 'attackHit' && e.tick === 3));
  assert.ok(a.events.some(e => e.type === 'projectileSpawned' && e.tick === 10));
});

test('delayed extra knockback keeps the original strike yaw when the attacker turns', () => {
  const { sim, player, events } = setup(100);
  player.knockbackLevel = 1;
  sim.stepTick({ attackClicks: 1 });
  sim.stepTick({ yaw: 90 });
  sim.stepTick();
  const kb = events.find(e => e.type === 'knockbackApplied');
  assert.ok(kb);
  assert.equal(kb.motionX, 0);
  assert.equal(kb.motionZ, Math.fround(0.4) + 0.5);
});

test('own melee hit: local slowdown at once, server hit and dummy knockback exactly one RTT later', () => {
  for (const ping of [0, 100]) {
    const { sim, player, dummy, events } = setup(ping);
    player.setSprinting(true);
    player.motionZ = 0.2;
    sim.stepTick({ attackClicks: 1, heldItem: 'sword' });
    // Local hit slowdown and sprint stop never wait for the server.
    assert.equal(player.isSprinting, false);
    if (ping === 0) {
      assert.equal(firstTick(events, 'attackHit'), 1);
      assert.equal(firstTick(events, 'knockbackApplied'), 1);
      assert.ok(dummy.hurtResistantTime > 0);
      continue;
    }
    const { rttTicks } = pingDelayTicks(ping);
    for (let i = 1; i < rttTicks; i++) {
      assert.equal(firstTick(events, 'attackHit'), undefined);
      assert.equal(dummy.hurtResistantTime, 0);
      sim.stepTick({});
    }
    assert.equal(firstTick(events, 'attackHit'), undefined);
    sim.stepTick({});
    assert.equal(firstTick(events, 'attackHit'), 1 + rttTicks);
    assert.equal(firstTick(events, 'knockbackApplied'), 1 + rttTicks);
    assert.ok(dummy.hurtResistantTime > 0 && dummy.motionZ > 0);
  }
});

test('received server knockback reaches the client exactly oneWay ticks later', () => {
  let reference: number[] = [];
  for (const ping of [0, 100]) {
    const { sim, player, dummy } = setup(ping);
    sim.subscribe(e => {
      if (e.type !== 'tick' || e.tick !== 2) return;
      sim.applyServerVelocity(player, 'set', () => attackEntity(dummy, player, sim.world, sim.profile));
      if (ping === 0) reference = [player.motionX, player.motionY, player.motionZ];
    });
    sim.stepTick({});
    sim.stepTick({});
    if (ping === 0) {
      assert.ok(player.motionZ < 0 && player.motionY > 0);
      continue;
    }
    // The server already applied damage, the velocity packet is still in flight.
    assert.ok(player.hurtResistantTime > 0);
    assert.ok(player.motionY <= 0 && player.motionZ === 0);
    assert.equal(sim.pendingServerEffects, 1);
    const { oneWayTicks } = pingDelayTicks(ping);
    for (let i = 1; i < oneWayTicks; i++) sim.stepTick({});
    sim.stepTick({});
    // The packet sets the motion the server computed at tick 2, at the end of tick 2 + oneWay.
    assert.equal(sim.tickCount, 2 + oneWayTicks);
    assert.equal(sim.pendingServerEffects, 0);
    assert.deepEqual([player.motionX, player.motionY, player.motionZ], reference);
  }
});

test('own ender pearl and fireball spawn exactly one RTT later from the throw pose', () => {
  for (const item of ['ender_pearl', 'fireball'] as const) {
    const spawned: Record<number, { tick: number; z: number; y: number }> = {};
    for (const ping of [0, 100]) {
      const { sim, player, events } = setup(ping);
      player.pitch = player.prevPitch = -30;
      player.yaw = player.prevYaw = 180;
      sim.stepTick({ heldItem: item, useClicks: 1 });
      const delay = pingDelayTicks(ping).rttTicks;
      for (let i = 0; i < delay; i++) {
        assert.equal(sim.projectiles.length, 0);
        assert.equal(firstTick(events, 'projectileSpawned'), undefined);
        sim.stepTick({ moveForward: 1 });
      }
      const event = events.find(e => e.type === 'projectileSpawned');
      assert.ok(event && event.type === 'projectileSpawned');
      assert.equal(event.tick, 1 + delay);
      assert.equal(sim.projectiles.length, 1);
      assert.equal(sim.projectiles[0].type, item);
      spawned[ping] = { tick: event.tick, z: event.position.z, y: event.position.y };
    }
    // The spawn pose comes from the throw tick. Local movement during the RTT does not shift it.
    assert.equal(spawned[100].tick - spawned[0].tick, 2);
    assert.equal(spawned[100].z, spawned[0].z);
    assert.equal(spawned[100].y, spawned[0].y);
  }
});

test('API throws between ticks keep the same relative delay', () => {
  for (const ping of [0, 100]) {
    const { sim, player } = setup(ping);
    player.yaw = player.prevYaw = 180;
    sim.stepTick({});
    sim.throwEnderPearl();
    const delay = pingDelayTicks(ping).rttTicks;
    for (let i = 0; i < delay; i++) {
      sim.stepTick({});
      assert.equal(sim.projectiles.length, 0);
    }
    sim.stepTick({});
    assert.equal(sim.projectiles.length, 1);
    assert.equal(sim.projectiles[0].ticksExisted, 1);
  }
});
