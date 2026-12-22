import assert from 'node:assert/strict';
import test from 'node:test';
import { RecentTimingEvents } from '../recentTimingEvents';

test('endless drills keep chronological event tails and independent summaries across resets', () => {
  const history = new RecentTimingEvents(300);
  for (let i = 0; i < 72017; i++) {
    history.push({ id: String(history.total + 1), code: 'Mouse0', timestamp: i * 50,
      deltaMs: 50, outcome: 'perfect', action: 'attack' });
    if (i === 17 || i === 299 || i === 599 || i === 71999) {
      const current = history.snapshot();
      assert.equal(current.length, Math.min(i + 1, 300));
      assert.equal(current.at(-1)?.id, String(i + 1));
    }
  }
  assert.equal(history.total, 72017);
  const old = history.snapshot();
  history.clear();
  assert.equal(history.total, 0);
  assert.deepEqual(history.snapshot(), []);
  assert.deepEqual(old.map(e => Number(e.id)), Array.from({ length: 300 }, (_, i) => 71718 + i));
});
