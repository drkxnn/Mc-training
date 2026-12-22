import assert from 'node:assert/strict';
import test from 'node:test';
import { getMouseOver, type TickInput } from '../../core/physics/mc189';
import { computeModuleStats } from '../../core/storage/appStore';
import type { SessionResult } from '../../core/types';
import { defaults, vanilla, type CombatConfig } from './arena';
import { CombatRun } from './engine';

const forward = { moveForward: 1, sprint: true };
test('proximity counter uses one shared cooldown across all profiles', () => {
  for (const bot of ['approach', 'strafe', 'trade'] as const) {
    const { run, step } = replay({ bot, proximityCounterHit: true });
    run.sim.entities[0].posZ = -1;
    run.combo = 3;
    step({});
    assert.equal(run.spacingHits, 1);
    assert.equal(run.combo, 0);
    assert.ok(run.sim.player.motionZ < 0);
    step({}, 9);
    assert.equal(run.incoming, 1);
    assert.equal(run.result('').metrics.custom?.spacingHits, 1);
  }
  const { run, step } = replay();
  step({}, 40);
  assert.equal(run.incoming, 0);
});
const hit = { ...forward, attackClicks: 1 };
function replay(config: Partial<CombatConfig> = {}) {
  let input: TickInput = {};
  // These timing fixtures use the scripted approach/strafe/trade patterns.
  const run = new CombatRun({ ...defaults, smartBotAi: false, ...config }, () => input);
  function step(keys: TickInput, ticks = 1) {
    input = keys;
    for (let i = 0; i < ticks; i++) run.advance(50);
  }
  return { run, step };
}

test('default combat runs use advanced AI, even without the scripted proximity counter', () => {
  const run = new CombatRun(defaults, () => ({}));
  assert.equal(run.sim.botAi?.status(run.sim.entities[0]).level, 'advanced');
  for (let i = 0; i < 40; i++) run.advance(50);
  assert.ok(run.incoming > 0);
  run.dispose();
});

const techniques = {
  'w-tap': {},
  's-tap': { moveForward: 0, forwardHeld: true, backHeld: true },
  'block-hit': { ...forward, useClicks: 1, useHeld: true },
};

for (const [focus, keys] of Object.entries(techniques)) {
  test(focus + ' measures the tap and confirms the server reset', () => {
    const { run, step } = replay({ focus: focus as keyof typeof techniques });
    step(forward, 4);
    step(hit);
    assert.equal(run.last?.kb, 'SPRINT-KB');
    assert.equal(run.sim.player.serverSprintState, false);
    assert.equal(run.hurtTicks, 9);
    step(keys);
    step(forward, 8);
    assert.equal(run.hurtTicks, 0);
    assert.equal(run.sim.player.serverSprintState, true);
    assert.equal(run.last?.technique, focus);
    assert.equal(run.last?.resetDelayMs, 50);
    assert.equal(run.last?.releaseMs, 50);
    assert.equal(run.last?.sprintResetMs, 100);
    assert.equal(run.stats.focused, 1);
    assert.equal(run.wTapRate, focus === 'w-tap' ? 100 : 0);
    step(hit);
    assert.equal(run.hits.length, 2);
    assert.equal(run.wTapRate, focus === 'w-tap' ? 50 : 0);
    assert.equal(run.bestChain, 2);
    assert.equal(run.stats.sprintPercent, 100);
    assert.equal(run.result('').metrics.custom?.mode, 'combat-3d');
  });
}

test('holding sprint gives base KB, invulnerable clicks do not trigger penalties', () => {
  const { run, step } = replay();
  step(forward, 4);
  step(hit, 2);
  assert.equal(run.hits.length, 1);
  assert.equal(run.penalties, 0);
  step(forward, 8);
  step(hit);
  assert.equal(run.last?.kb, 'BASE-KB');
  assert.equal(run.stats.sprintPercent, 50);
  assert.equal(run.bestCombo, 2);
  assert.equal(run.bestChain, 1);
});

test('one missed swing incurs one 10T penalty, profiles affect actual knockback', () => {
  const { run, step } = replay();
  step({ attackClicks: 1, attackHeld: true }, 3);
  assert.equal(run.penalties, 1);
  assert.equal(run.sim.leftClickCounter, 8);
  assert.equal(run.stats.accuracy, 0);
  const a = replay(), b = replay({ profile: { ...vanilla, knockbackExtraHorizontal: 0 } });
  for (const r of [a, b]) {
    r.step(forward, 4);
    r.step(hit);
  }
  assert.ok(a.run.sim.entities[0].motionZ > b.run.sim.entities[0].motionZ);
});

test('trade needs a reachable target and actually knocks the player back', () => {
  const { run, step } = replay({ bot: 'trade' });
  step({});
  assert.equal(run.incoming, 0);
  for (let i = 0; i < 20 && !run.incoming; i++) step({});
  assert.equal(run.incoming, 1);
  const { player } = run.sim;
  assert.ok(player.hurtResistantTime > 0 && player.motionZ < 0 && player.motionY > 0);
  step({}, 9);
  assert.equal(run.incoming, 1);
});

test('strafe changes direction, timed and hit goals stop the run', () => {
  const { run, step } = replay({ bot: 'strafe', goal: '20s' });
  step({}, 12);
  const dummy = run.sim.entities[0];
  const x = dummy.posX;
  step({}, 19);
  assert.ok(dummy.posX > x);
  step({}, 400);
  assert.ok(run.done);
  assert.equal(run.elapsed, 20000);

  const training = replay({ goal: '20hits' });
  const sim = training.run.sim;
  for (let i = 0; i < 1500 && !training.run.done; i++) {
    const target = getMouseOver(sim.world, sim.player, sim.entities);
    training.step({ attackClicks: Number(target.type === 'ENTITY' && !training.run.hurtTicks) });
  }
  assert.equal(training.run.hits.length, 20);
  assert.ok(training.run.done);
});

test('endless combat run never auto-stops, tags endless: true, and is excluded from highScore', () => {
  const { run, step } = replay({ goal: 'endless' });
  const sim = run.sim;
  for (let i = 0; i < 1400; i++) {
    const target = getMouseOver(sim.world, sim.player, sim.entities);
    step({ attackClicks: Number(target.type === 'ENTITY' && !run.hurtTicks) });
  }
  assert.equal(run.done, false);
  assert.ok(run.elapsed >= 70_000);
  assert.equal(run.result('').metrics.custom?.endless, true);
  run.dispose();

  const fixed: SessionResult = {
    id: 'fixed-1', moduleId: 'wtap-cps', startedAt: '2026-01-01T00:00:00Z',
    endedAt: '2026-01-01T00:01:00Z', durationMs: 30000, score: 400,
    metrics: { accuracyPercent: 80, avgDeltaMs: 50, bestStreak: 5, totalAttempts: 10, hits: 8, misses: 2 },
  };
  const endless: SessionResult = {
    ...fixed, id: 'endless-1', score: 99999,
    metrics: { ...fixed.metrics, custom: { endless: true } },
  };
  const stats = computeModuleStats([fixed, endless], 'wtap-cps');
  assert.equal(stats.sessionsCount, 2);
  assert.equal(stats.highScore, 400);
  assert.equal(stats.avgScore, 400);
});
