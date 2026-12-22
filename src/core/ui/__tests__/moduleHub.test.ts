import test from 'node:test';
import assert from 'node:assert/strict';
import { modes } from '../../playlists/model';
import type { SessionResult } from '../../types';
import { modeOf, personalBest, reportFor } from '../../analytics/runReport';
import { previewsFor, type TrainingId } from '../modeCatalog';
import { configuredMode, goalLabel, modeKey, readField, validationMessage } from '../modeConfig';
import { controlsFor } from '../modeControls';

test('all native variants have a preview and a valid default for their goal or opponent', () => {
  const ids = Object.keys(modes).filter(id => id !== 'custom-scenarios') as TrainingId[];
  assert.equal(ids.length, 16);
  for (const id of ids) {
    const previews = previewsFor(id);
    assert.deepEqual(previews.map(p => p.id), modes[id]);
    assert.equal(new Set(previews.map(p => p.title)).size, previews.length);
    for (const { id: mode, title, description } of previews) {
      const key = modeKey(id, mode);
      assert.ok(title && description, key);
      const config = configuredMode(id, mode);
      assert.equal(validationMessage(id, mode, {}), null, key);
      assert.equal(goalLabel(id, mode, config), id === 'bedwars' ? 'Fortgeschritten' : 'Unendlich', key);
      const controls = controlsFor(id, mode);
      assert.equal(new Set(controls.map(c => c.key)).size, controls.length);
      const goal = controls[0];
      assert.equal(goal.kind, 'choice');
      if (goal.kind !== 'choice') continue;
      for (const [value] of goal.choices) {
        const adjusted: object = configuredMode(id, mode, { [goal.key]: value });
        assert.equal(readField(adjusted, goal.key), value, key);
        assert.ok(goalLabel(id, mode, adjusted), key);
      }
    }
  }
  assert.equal(previewsFor('parkour-trainer').length, 10);
  assert.equal(previewsFor('clutch-trainer').length, 5);
});

test('settings never replace a variant, escape validation or affect another launch', () => {
  const bad = { mode: 'free', focus: 'free', smartBotSkill: 'fake', goal: 12, 'profile.knockbackVertical': Infinity };
  const clean = configuredMode('combat-duel', 'w-tap');
  assert.deepEqual(configuredMode('combat-duel', 'w-tap', bad), clean);
  assert.equal(configuredMode('combat-duel', 's-tap', { goal: '20hits' }).goal, '20hits');
  const pearl = configuredMode('pearl-trainer', 'void-clutch', { 'voidClutch.rounds': 10, 'hotbar.pearlSlot': 900 });
  assert.equal(pearl.voidClutch.rounds, 10);
  assert.equal(configuredMode('pearl-trainer', 'void-clutch').voidClutch.rounds, 0);
  assert.ok(pearl.hotbar.pearlSlot <= 9);
  assert.throws(() => configuredMode('cps-drift', 'w-tap'));
  assert.equal(configuredMode('cps-drift', 'cps-tracking').cpsMovingTarget, true);
  assert.equal(configuredMode('cps-drift', 'cps-static').cpsMovingTarget, false);
  const bot = controlsFor('combat-duel', 'free').find(c => c.key === 'smartBotSkill');
  assert.ok(bot?.kind === 'choice' && bot.choices.length === 5);
});

test('a summary highlights only measured improvements in comparable runs', () => {
  function run(id: string, rate: number, mode = 'water-mlg'): SessionResult {
    return { id, moduleId: 'clutch-trainer', startedAt: '', endedAt: '', durationMs: 12000, score: 100,
      metrics: { accuracyPercent: rate, hits: rate / 10, misses: 10 - rate / 10, bestStreak: 2,
        avgDeltaMs: null, totalAttempts: 10, custom: { mode, goal: 'endless', endless: true } } };
  }
  const current = run('a', 40);
  assert.equal(modeOf(current), 'water-mlg');
  const history = [current, run('b', 10, 'ladder-clutch'), { ...run('c', 10), diagnostic: true }];
  assert.equal(personalBest(current, history), null);
  assert.ok(personalBest(current, [...history, run('d', 30)]));
  assert.equal(personalBest(current, [...history, run('d', 40)]), null);
  const { tips, cards } = reportFor(current);
  assert.equal(cards.length, 4);
  assert.deepEqual(cards[3], ['Saves', '4 / 10']);
  assert.ok(tips.length <= 2 && tips.some(tip => tip.includes('Wasser')));
});
