import test from 'node:test';
import assert from 'node:assert/strict';
import { DrillClock } from '../drillClock';

test('2D reaction, interval and timer clocks exclude repeated pauses and paused finishes', () => {
  const clock = new DrillClock();
  const firstClick = clock.now(100);
  clock.pause(160);
  clock.pause(900);
  assert.equal(clock.now(1000) - firstClick, 60);
  clock.resume(1260);
  clock.resume(1300);
  assert.equal(clock.now(1300) - firstClick, 100);
  clock.pause(1420);
  clock.resume(1900);
  assert.equal(clock.now(1910) - firstClick, 230);
});
