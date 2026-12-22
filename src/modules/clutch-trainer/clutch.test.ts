import test from 'node:test';
import assert from 'node:assert/strict';
import { ClutchRun, defaults } from './engine';
import { analyzeReplayAnnotations } from '../../core/analytics/replayAnnotator';

test('water MLG covers 15–40 blocks including the 32-block pass-through and a real launch jump', () => {
  for (let height = 15; height <= 40; height++) {
    for (const jump of height === 32 ? [false,true] : [false]) {
      const r = new ClutchRun({ ...defaults, mode: 'water-mlg', height }, () => ({ jump, useClicks: 1 }));
      while (r.ticks < 100 && !r.attempts) r.advance(50);
      assert.equal(r.wins, Number(height !== 32 || jump), 'height ' + height);
      if (height === 32 && !jump) assert.equal(r.fallDamage.value, 28);
    }
  }
});

test('ladder grabs and water MLG record actual landing delta, damage and clean next arena', () => {
  for (const mode of ['water-mlg', 'ladder-clutch'] as const) {
    for (const click of [0,39]) {
      let tick = 0;
      const r = new ClutchRun({ ...defaults, mode, height: 25 }, () => ({ useClicks: ++tick === click ? 1 : 0 }));
      while (!r.attempts && tick < 100) r.advance(50);
      assert.equal(r.wins, Number(!!click));
      const result = r.result('');
      assert.equal(result.metrics.custom!.avgFallDamage, click ? 0 : 21);
      if (click) assert.equal(result.events![0].meta!.timingDeltaTicks, 0);
      else assert.ok(r.lastFailClip);
      const full = r.recorder.captureFullRun()!;
      const markers = analyzeReplayAnnotations({ ...full, moduleId: 'clutch-trainer' });
      assert.ok(!markers.some(m => m.title === 'Kante verlassen'));
      assert.ok(markers.some(m => m.title === (!click ? 'Fallschaden' : mode === 'water-mlg' ? 'Water-MLG gelungen' : 'Ladder-Clutch')));
      assert.equal(r.sim.bucketFull, true);
      assert.equal(r.sim.world.getBlock(0,1,0), undefined);
    }
  }
});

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
  const run = new ClutchRun({ ...defaults, mode: 'fireball-splash', direction: 'links', goal: 10 }, () => ({}));
  const events: string[] = [];
  run.sim.subscribe(e => events.push(e.type));
  for (let n = 0; n < 17; n++) run.advance(50);
  assert.ok(events.includes('projectileHitBlock') && events.includes('fireballExploded'));
  assert.ok(run.sim.player.motionX > 0);
  for (let n = 0; n < 1000; n++) run.advance(50);
  assert.ok(run.done && run.losses === 10);
});
