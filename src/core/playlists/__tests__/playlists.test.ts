import test from 'node:test';
import assert from 'node:assert/strict';
import { activeStep, estimate, modes, readPlaylists, starters, step, validStep } from '../model';
import { playlistConfig, reachedGoal } from '../runtime';
import { useAppStore } from '../../storage/appStore';
import { ScenarioRunner } from '../../../modules/custom-scenarios/engine';
import { examples } from '../../scenarios/examples';

test('playlist starter durations, invalid mode rejection and custom references', () => {
  const lists = starters();
  assert.equal(estimate(lists[0].steps), 'ca. 10 min 0 s');
  assert.equal(Object.keys(modes).length, 12);
  assert.ok(validStep(step('parkour-trainer', 'Wall', 'wall-block-parkour')));
  assert.ok(validStep(step('kb-reducing', 'KB', 'jump-reset')));
  assert.deepEqual(readPlaylists(lists), lists);
  assert.ok(validStep(step('custom-scenarios', 'Clutch', examples[2].id)));
  lists[0].steps[0].subMode = 'bogus';
  assert.deepEqual(readPlaylists(lists), [lists[1]]);
});

test('step goals, result handoff, skip and backup round trip without active state', () => {
  const store = useAppStore.getState;
  const list = starters()[0];
  list.steps = [step('custom-scenarios', 'Clutch', examples[2].id, 1),
    { ...step('wtap-cps', 'Combat', 's-tap'), goalType: 'targetCount', goalValue: 3 },
    { ...step('hotkey-drill', 'Hotkey', 'combo'), goalType: 'manual' }];
  store().savePlaylist(list);
  store().startPlaylist(list);
  const run = new ScenarioRunner(examples[2], () => ({}));
  run.advance(500);
  assert.equal(reachedGoal(run.progress.elapsedMs, 50), false);
  run.advance(500);
  assert.equal(reachedGoal(run.progress.elapsedMs, 0), true);
  store().recordSession(run.result(''));
  assert.equal(store().playlistRun?.phase, 'between');
  assert.equal(activeStep(store().playlistRun), undefined);
  store().nextStep();
  assert.equal(playlistConfig('wtap-cps', { focus: 'free' }).focus, 's-tap');
  assert.equal(reachedGoal(900000, 2), false);
  assert.equal(reachedGoal(100, 3), true);
  store().skipStep();
  store().nextStep();
  assert.equal(reachedGoal(999999, 3000), false);
  store().skipStep();
  assert.equal(store().playlistRun?.phase, 'finished');
  assert.equal(store().playlistRun?.results.length, 3);
  assert.equal(store().playlistRun?.results[1], null);
  const backup = store().exportBackupJson();
  assert.ok(!backup.includes('playlistRun'));
  store().importBackupJson(backup);
  assert.deepEqual(store().playlists[0], list);
  assert.equal(store().playlistRun, null);
  run.dispose();
});
