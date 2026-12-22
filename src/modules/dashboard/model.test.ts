import test from 'node:test';
import assert from 'node:assert/strict';
import { starters } from '../../core/playlists/model';
import type { ModuleId, SessionResult } from '../../core/types';
import { bestLabel, overview, timeLabel, warmupFor } from './model';

function attempts(moduleId: ModuleId): SessionResult[] {
  return [1,2,3].map(i => ({
    moduleId, id: moduleId + i, durationMs: 1200, startedAt: '', endedAt: '', score: i * 10,
    metrics: { hits: 1, misses: 9, totalAttempts: 10, accuracyPercent: 10, avgDeltaMs: 330, bestStreak: 1,
      custom: { mode: 'single', endless: true } },
  }));
}

test('the dashboard contains only playable built-in modules, with up to three actionable recommendations', () => {
  const builtIn = ['quickbuy-drill', 'hotkey-drill', 'bed-break', 'bridge-fight'];
  const { groups, stats, top, recent } = overview([
    ...attempts('cps-drift').map(s => ({ ...s, diagnostic: true })),
    ...attempts('custom-scenarios'),
    ...builtIn.flatMap(attempts),
  ]);
  assert.deepEqual(groups.map(g => g.modules.length), [13, 3]);
  assert.ok(groups[0].modules.some(m => m.module.id === 'bedwars' && m.module.name === 'BedWars 1v1 (vs. Bot)'));
  assert.ok(groups.every(g => g.modules.every(m => m.module.dimension === g.dimension &&
    m.module.id !== 'custom-scenarios' && !m.module.name.startsWith('['))));
  assert.equal(stats.totalSessions, 15);
  assert.equal(stats.totalDurationMs, 18000);
  assert.equal(stats.avgAccuracyPercent, 10);
  assert.equal(top.length, 3);
  assert.ok(top.every(w => builtIn.includes(w.moduleId)));
  assert.equal(recent.length, 15);
  assert.equal(bestLabel(groups[1].modules[0].stats), '10 %');
  assert.equal(overview(attempts('quickbuy-drill').slice(0, 2)).top.length, 0);
});

test('the warmup shortcut respects edits and recovers from missing drills or a deleted preset', () => {
  const [warmup] = starters();
  const modified = { ...warmup, steps: [{ ...warmup.steps[0], moduleId: 'custom-scenarios' as const, subMode: 'my-drill' }] };
  assert.equal(warmupFor([modified], [{ id: 'my-drill' }]), modified);
  assert.equal(warmupFor([modified], []).steps[0].moduleId, 'hotkey-drill');
  assert.equal(warmupFor([], []).steps.length, 5);
  assert.equal(timeLabel(3_661_000), '1 h 1 min');
  assert.equal(timeLabel(61_000), '1 min 1 s');
  assert.equal(timeLabel(30), '< 1 s');
});
