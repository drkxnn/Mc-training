import test from 'node:test';
import assert from 'node:assert/strict';
import { ClutchRun, defaults } from './engine';

for (const mode of ['single-hit', 'double-hit', 'fireball-splash'] as const) {
test(mode + ' side ray, placement, stable save and clean world reset on both sides', () => {
  for (const direction of ['links', 'rechts'] as const) {
    let forward = 0;
    const run = new ClutchRun({ ...defaults, direction, mode }, () => ({ useClicks: 1, moveForward: forward }));
    const sim = run.sim;
    const p = sim.player;
    for (let n = 0; n < 70 && !run.attempts; n++) {
      forward = mode === 'double-hit' && n >= 22 && n < 32 ? 1 : 0;
      const dx = (run.side === 1 ? 1 : 0) + run.side * run.placed - p.posX;
      p.yaw = run.side * 90;
      p.pitch = Math.atan2(p.posY + p.eyeHeight - defaults.height + 0.5, Math.abs(dx)) * 180 / Math.PI;
      run.advance(50);
    }
    assert.equal(run.wins, 1);
    if (mode === 'double-hit') assert.equal(run.blocksPerSave.value, 3);
    assert.ok(run.reactions.value! > 0 && run.blocksPerSave.value! >= 1);
    assert.ok(sim.world.getBlock(run.side, defaults.height - 1, 0));
    assert.equal(run.sim.world.getBlock(run.side, defaults.height - 1, 0), undefined);
  }
});
}

test('double hit respects 10 ticks and endless failures retain a replay', () => {
  const run = new ClutchRun({ ...defaults, goal: 'endless', mode: 'double-hit' }, () => ({}));
  for (let i = 1; i <= 22; i++) {
    run.advance(50);
    if (i === 12 || i === 22) assert.equal(run.sim.player.hurtResistantTime, 20);
  }
  while (run.ticks < 1100) run.advance(50);
  assert.ok(run.attempts > 20 && !run.done && run.lastFailClip);
  assert.equal(run.result('').metrics.custom?.endless, true);
});

test('real splash hits the bridge and sends player into void, fixed goal stops', () => {
  const run = new ClutchRun({ ...defaults, mode: 'fireball-splash', direction: 'links' }, () => ({}));
  const events: string[] = [];
  run.sim.subscribe(e => events.push(e.type));
  for (let n = 0; n < 17; n++) run.advance(50);
  assert.ok(events.includes('projectileHitBlock') && events.includes('fireballExploded'));
  assert.ok(run.sim.player.motionX > 0);
  for (let n = 0; n < 1000; n++) run.advance(50);
  assert.ok(run.done && run.losses === 10);
});
