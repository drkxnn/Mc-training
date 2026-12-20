import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, ClutchRun } from './engine';

test('successful grabs and landings hold their world for exactly 20 ticks', () => {
  for (const mode of ['water-mlg', 'ladder-clutch'] as const) {
    let tick = 0;
    const run = new ClutchRun({ ...defaults, height: 25, mode }, () => ({ useClicks: Number(++tick === 39) }));
    const original = run.sim;
    for (let i=0; i<60 && !run.confirmation; i++) run.advance(50);
    assert.equal(run.confirmation, 20);
    const successTick = run.ticks;
    assert.match(run.lastLanding, /0 T/);
    run.advance(500);
    run.advance(450);
    assert.equal(run.sim, original);
    assert.equal(run.confirmation, 1);
    run.advance(50);
    assert.notEqual(run.sim, original);
    assert.equal(run.ticks-successTick, 20);
    assert.equal(run.result('').events![0].timestamp, successTick*50);
    assert.equal(run.wins, 1);
  }
});

test('manual retry closes confirmation early and counts the landing exactly once', () => {
  let tick = 0;
  const run = new ClutchRun({ ...defaults, height: 25, mode: 'water-mlg' }, () => ({ useClicks: Number(++tick === 39) }));
  for (let i=0; i<60 && !run.confirmation; i++) run.advance(50);
  run.onInput({ kind: 'down', code: 'KeyR' });
  assert.equal(run.sim.tickCount, 0);
  assert.equal(run.confirmation, 0);
  assert.equal(run.wins, 1);
  assert.equal(run.result('').metrics.hits, 1);
});
