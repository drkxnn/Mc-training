import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeWeaknesses } from '../../analytics/weaknessAnalyzer';
import { modes, readPlaylists, starters } from '../../playlists/model';
import { getAllModules, trainingGroups } from '../../registry/moduleRegistry';
import type { SessionResult } from '../../types';
import { computeGlobalStats, computeModuleStats, DEFAULT_APP_SETTINGS, parseBackupJson } from '../appStore';
import { migrateLimits } from '../endlessMigration';
import { DEFAULT_HOTKEY_DRILL_CONFIG as hotkeys } from '../../../modules/hotkey-drill/configStore';
import { DEFAULT_QUICKBUY_CONFIG as shop } from '../../../modules/quickbuy-drill/configStore';
import { DEFAULT_CPS_CONFIG as cps } from '../../../modules/cps-drift/configStore';
import { DEFAULT_AIM_TRACKING_CONFIG as aim } from '../../../modules/aim-tracking/configStore';
import { DEFAULT_PROJECTILE_AIM_CONFIG as projectile } from '../../../modules/projectile-aim/configStore';
import { DEFAULT_PEARL_TRAINER_CONFIG as pearl } from '../../../modules/pearl-trainer/configStore';
import { defaults as combat } from '../../../modules/combat-duel/arena';
import { defaults as bridge } from '../../../modules/bridge-rhythm/configStore';
import { defaults as fight } from '../../../modules/bridge-fight/engine';
import { defaults as parkour } from '../../../modules/parkour-trainer/engine';
import { defaults as bed } from '../../../modules/bed-break/engine';
import { defaults as clutch } from '../../../modules/clutch-trainer/engine';
import { defaults as jump } from '../../../modules/fireball-jump/engine';
import { defaults as extensions } from '../../../modules/block-extensions/engine';
import { defaults as kb } from '../../../modules/kb-reducing/engine';
import { newBlueprint } from '../../../modules/custom-scenarios/blueprintEditor';

test('registry dimensions, playlist modes and endless defaults agree', () => {
  assert.deepEqual(trainingGroups[1].modules.map(m => m.id), ['hotkey-drill','quickbuy-drill','cps-drift']);
  assert.deepEqual(new Set(getAllModules().map(m => m.id)), new Set([...Object.keys(modes), 'custom-scenarios']));
  for (const value of [hotkeys.runLength, combat.goal, bridge.goal, fight.mode, parkour.mode,
    bed.goal, clutch.goal, jump.goal, extensions.goal, kb.goal, newBlueprint().rules.mode, projectile.goalType])
    assert.equal(value, 'endless');
  for (const limit of [shop.ordersCount, cps.cpsDurationSec, aim.durationSec, pearl.voidClutch.rounds, pearl.obstacleArc.rounds])
    assert.equal(limit, 0);
  assert.ok(bridge.raceEndless && pearl.progressive.endless);
  assert.equal(DEFAULT_APP_SETTINGS.developerMode, false);
});

test('legacy goal migration preserves distinct limits and unrelated controls', () => {
  const migrate = (config: object) => migrateLimits('projectile-aim', { config });
  assert.equal(migrate({ goalType: 'duration', durationSec: 30 }).goalType, 'endless');
  assert.equal(migrate({ goalType: 'duration', durationSec: 60 }).goalType, 'duration');
  assert.equal(migrate({ goalType: 'targets', durationSec: 30 }).goalType, 'targets');
  const config = { ...pearl, voidClutch: { ...pearl.voidClutch, rounds: 10 },
    obstacleArc: { ...pearl.obstacleArc, rounds: 15 } };
  assert.deepEqual(migrateLimits('pearl-trainer', { config }), { ...config, voidClutch: pearl.voidClutch });
  assert.equal(config.voidClutch.rounds, 10);
});

test('legacy playlists split by mode without losing steps', () => {
  const list = starters()[0];
  const steps = ['s-tap', 'cps-tracking'].map((subMode, i) => ({ ...list.steps[i], moduleId: 'wtap-cps', subMode }));
  assert.deepEqual(readPlaylists([{ ...list, steps }])[0].steps.map(s => s.moduleId), ['combat-duel', 'cps-drift']);
});

test('legacy sessions stay readable and diagnostic runs never influence training data', () => {
  const base: SessionResult = { id: 'one', moduleId: 'wtap-cps', startedAt: '', endedAt: '', score: 20,
    durationMs: 2000, metrics: { accuracyPercent: 40, avgDeltaMs: null, bestStreak: 1, totalAttempts: 5, hits: 2, misses: 3 } };
  const sessions = [base, { ...base, id: 'two', metrics: { ...base.metrics, custom: { mode: 'cps-tracking' } } },
    { ...base, moduleId: 'hotkey-drill', id: 'diag-1' }, { ...base, moduleId: 'hotkey-drill', diagnostic: true }];
  assert.equal(computeModuleStats(sessions, 'combat-duel').sessionsCount, 1);
  assert.equal(computeModuleStats(sessions, 'cps-drift').sessionsCount, 1);
  assert.equal(computeModuleStats(sessions, 'hotkey-drill').sessionsCount, 0);
  assert.deepEqual(computeGlobalStats(sessions), { totalSessions: 2, avgAccuracyPercent: 40, totalDurationMs: 4000 });
  assert.deepEqual(analyzeWeaknesses(sessions, ['hotkey-drill']).missing, [{ moduleId: 'hotkey-drill', count: 3 }]);
  const parsed = parseBackupJson(JSON.stringify({ schemaVersion: 1, sessions }));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.payload.sessions.slice(0, 2).map(s => s.moduleId), ['combat-duel','cps-drift']);
  assert.ok(parsed.payload.sessions[2].diagnostic);
});
