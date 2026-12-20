import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, ReduceRun } from './engine';

test('movement is locked through the tick before the accent, but look remains live', () => {
  const run = new ReduceRun(defaults, () => ({ moveForward: 1, moveStrafe: -1, sprint: true, sneak: true, jump: true }));
  const p = run.sim.player;
  run.sim.look(10, -5);
  for (let i=1; i<run.signalTick; i++) run.advance(50);
  assert.notEqual(p.yaw, 0);
  assert.deepEqual([p.posX,p.posY,p.posZ,p.isSneaking,p.isSprinting], [.5,1,.5,false,false]);
  run.advance(50);
  assert.ok(p.isSneaking && p.posY > 1 && p.posZ !== .5 && p.posX !== .5);
  const free = new ReduceRun({ ...defaults, rhythm: 'variable' }, () => ({ moveForward: 1 }));
  free.advance(50);
  assert.ok(free.sim.player.posZ > .5);
});

test('stationary hits stay in survival reach, repeat on cadence and survive counter-hits', () => {
  for (const hit of ['normal', 'sprint', 'stick'] as const) {
    const config = { ...defaults, mode: 'stationary-infinity', hit } as const;
    const run = new ReduceRun(config, () => ({ moveForward: 1, sprint: true, attackClicks: 3 }));
    const { player, entities: [bot] } = run.sim;
    for (let i=1; i<=250; i++) {
      run.advance(50);
      if (i === 1) assert.equal(player.motionZ < -.8, hit !== 'normal');
      assert.equal(run.received, Math.ceil(i/14));
      assert.deepEqual([bot.posX,bot.posY,bot.posZ], [1,1,3]);
    }
    assert.ok(bot.damageTaken > 0 && run.attempts > 10 && !run.done);
    assert.ok(run.distances.value !== null && run.bestStreak > 0);
    assert.equal(run.peakCps, 60);
    assert.equal(run.result('').metrics.custom?.endless, true);
    const back = new ReduceRun(config, () => ({}));
    back.sim.player.posZ = -2;
    back.advance(500);
    assert.equal(back.received, 0);
  }
});
