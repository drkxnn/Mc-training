import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWeaknesses } from '../weaknessAnalyzer';
import type { SessionMetrics, SessionResult } from '../../types';

const runs = (moduleId: string, custom: SessionMetrics['custom']): SessionResult[] =>
  ['1','2','3'].map(id => ({ id, moduleId, startedAt: '', endedAt: '', score: 0, durationMs: 2000,
    metrics: { accuracyPercent: 50, avgDeltaMs: null, bestStreak: 1, totalAttempts: 10, hits: 5, misses: 5, custom } }));

test('honest minimum, missing telemetry and exact thresholds', () => {
  const rows = runs('bridge-rhythm', { avgPlaceToUnsneakMs: 80 });
  assert.deepEqual(analyzeWeaknesses(rows.slice(1), ['bridge-rhythm','wtap-cps']).missing.map(m => m.count), [1,3]);
  assert.deepEqual(analyzeWeaknesses([...rows, ...runs('aim-tracking', {}), ...runs('wtap-cps', { sprintKbPercent: 70 })]).top, []);
});

test('top three ranked deterministically with measured values and mode separation', () => {
  const rows = [...runs('bridge-rhythm', { avgPlaceToUnsneakMs: 120 }),
    ...runs('pearl-trainer', { sideWallHits: 5 }), ...runs('aim-tracking', { spacingPercent: 20, timeOnTargetPercent: 81 }),
    ...runs('wtap-cps', { sprintKbPercent: 60 }), ...runs('wtap-cps', { mode: 'cps-static' })];
  const result = analyzeWeaknesses(rows);
  assert.deepEqual(result, analyzeWeaknesses(rows.slice().reverse()));
  assert.deepEqual(result.top.map(w => w.moduleId), ['pearl-trainer','aim-tracking','bridge-rhythm']);
  assert.match(result.top[0].metric, /50,0 %/);
  assert.match(result.top[1].metric, /81,0 %/);
  assert.match(result.top[2].metric, /120,0 ms/);
});

test('fall causes never count ordinary failed placements as falls', () => {
  const rows = runs('bridge-rhythm', { 'fall:UNSNEAK_VOR_PLACE': 2, RECHTSKLICK_COOLDOWN: 20 });
  assert.match(analyzeWeaknesses(rows).top[0].metric, /6× UNSNEAK_VOR_PLACE/);
});

test('all phase 3 drills have dedicated recommendations', () => {
  for (const [moduleId, custom, expected] of [
    ['kb-reducing', { mode: 'jump-reset', perfectPercent: 20 }, 'Perfect Jump Reset'],
    ['parkour-trainer', { wallFalls: 4 }, 'Wand'],
    ['bed-break', { switchLossTicks: 10 }, 'Werkzeugwechsel'],
    ['clutch-trainer', { mode: 'water-mlg' }, 'Water-MLG'],
    ['fireball-jump', { mode: 'tnt-jump' }, 'TNT-Jump'],
  ] as const) {
    const [finding] = analyzeWeaknesses(runs(moduleId, custom)).top;
    assert.ok(finding.metric.includes(expected));
  }
});
