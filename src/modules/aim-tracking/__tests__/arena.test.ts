import assert from 'node:assert/strict';
import test from 'node:test';
import { getMouseOver, type PhysicsEvent } from '../../../core/physics/mc189';
import { createAimSimulation, spacingDistance } from '../arena';
import type { AimTrackingConfig } from '../types';

const config: AimTrackingConfig = {
  strafeProfile: 'long-strafes', durationSec: 20, clickTracking: true, autoSprint: true,
  enemyKnockback: false,
};

test('aim uses survival raycasts, buffered attacks, invulnerability and optional clicks', () => {
  for (const clickTracking of [true, false]) {
    const sim = createAimSimulation({ ...config, clickTracking },
      () => ({ moveForward: 1, attackClicks: [2, 4], attackHeld: true }));
    const events: PhysicsEvent[] = [];
    sim.subscribe(event => events.push(event));
    assert.equal(getMouseOver(sim.world, sim.player, sim.entities).type, 'ENTITY');
    assert.ok(Math.abs(spacingDistance(sim) - 2.8) < 1e-6);
    sim.advance(50);
    assert.ok(sim.player.isSprinting);
    assert.equal(sim.entities[0].hurtResistantTime, clickTracking ? 19 : 0);
    assert.deepEqual(events.filter(e => e.type === 'attackHit').map(e => e.inputTimeMs), clickTracking ? [2] : []);
    assert.deepEqual(events.filter(e => e.type === 'attackMiss').map(e => e.reason), clickTracking ? ['INVULNERABLE'] : []);
  }
});

test('three strafe profiles run through 20 TPS movement with walls and distinct trajectories', () => {
  const paths = new Set<string>();
  for (const strafeProfile of ['long-strafes', 'fast-strafes', 'combo-circle'] as const) {
    const sim = createAimSimulation({ ...config, strafeProfile, autoSprint: false },
      () => ({ moveForward: 1 }), () => 0.6);
    const dummy = sim.entities[0];
    const path = [];
    for (let i = 0; i < 400; i++) {
      sim.advance(50);
      assert.equal(sim.player.isSprinting, false);
      assert.ok(Math.abs(dummy.posX - 0.5) <= 11.21 && Math.abs(dummy.posZ - 0.5) <= 11.21);
      assert.equal(dummy.posY, 1);
      path.push(dummy.posX);
    }
    assert.ok(sim.player.isCollidedHorizontally);
    assert.ok(Math.max(...path) - Math.min(...path) > 1);
    paths.add(path.join(','));
  }
  assert.equal(paths.size, 3);
});

test('enemyKnockback toggles real 1.8.9 knockback while preserving MovementInput strafing', () => {
  const unhit = createAimSimulation({ ...config, clickTracking: false, enemyKnockback: false },
    () => ({ moveForward: 0 }), () => 0.5);
  const noKb = createAimSimulation({ ...config, clickTracking: true, enemyKnockback: false },
    () => ({ moveForward: 1, attackClicks: [1] }), () => 0.5);
  const withKb = createAimSimulation({ ...config, clickTracking: true, enemyKnockback: true },
    () => ({ moveForward: 1, attackClicks: [1] }), () => 0.5);

  unhit.stepTick({ moveForward: 1 });
  noKb.stepTick({ moveForward: 1, attackClicks: [1] });
  withKb.stepTick({ moveForward: 1, attackClicks: [1] });

  assert.equal(noKb.entities[0].hurtResistantTime, 19);
  assert.equal(noKb.entities[0].motionX, unhit.entities[0].motionX);
  assert.equal(noKb.entities[0].motionY, unhit.entities[0].motionY);
  assert.equal(noKb.entities[0].motionZ, unhit.entities[0].motionZ);

  assert.equal(withKb.entities[0].hurtResistantTime, 19);
  assert.ok(withKb.entities[0].motionZ > noKb.entities[0].motionZ + 0.15, 'expected real horizontal 1.8.9 knockback');
  assert.ok(withKb.entities[0].motionY > 0.2, 'expected real vertical 1.8.9 knockback');

  // Verify wall collision cleanly flips strafe direction without corrupting velocity
  const wallSim = createAimSimulation({ ...config, enemyKnockback: true },
    () => ({}), () => 0.5);
  const dummy = wallSim.entities[0];
  dummy.posX = dummy.prevPosX = 11.65;
  dummy.motionX = 0.2;
  wallSim.stepTick({});
  assert.ok(Math.abs(dummy.posX - 0.5) <= 11.21);
  assert.equal(dummy.isCollidedHorizontally, true);
  assert.equal(dummy.motionX, 0);
  // Subsequent ticks steer away using MovementInput only
  wallSim.stepTick({});
  wallSim.stepTick({});
  assert.ok(Math.abs(dummy.posX - 0.5) <= 11.21);
});
