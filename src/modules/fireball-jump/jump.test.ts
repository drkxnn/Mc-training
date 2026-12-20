import test from 'node:test';
import assert from 'node:assert/strict';
import { useAppStore } from '../../core/storage/appStore';
import { defaults, JumpRun, type JumpConfig } from './engine';

function jump(config: Partial<JumpConfig>) {
  let tick = 0;
  const run = new JumpRun({ ...defaults, ...config }, () => ({
    moveForward: tick === 11 ? 0 : 1, sprint: true, jump: tick === 10, useClicks: tick === 11 ? 1 : 0,
  }));
  const p = run.sim.player;
  for (; tick < 90 && !run.attempts; tick++) {
    p.yaw = tick === 11 ? 180 : 0;
    p.pitch = tick === 11 ? 85 : 15;
    run.advance(50);
  }
  return run;
}

test('gap and highground record launch pitch, actual jump/impact ticks and advance one level', () => {
  for (const mode of ['gap-jump', 'highground'] as const) {
    const run = jump({ mode, progressive: true });
    assert.equal(run.wins, 1);
    assert.equal(mode === 'gap-jump' ? run.gap : run.height, mode === 'gap-jump' ? 9 : 4);
    const summary = run.result('');
    assert.equal(summary.metrics.avgDeltaMs, 150);
    assert.equal(summary.events![0].meta!.deltaTicks, 3);
    assert.equal(summary.metrics.custom!.avgPitch, 85);
    assert.ok(run.peaks.value! > 3 && run.distances.value! > 8);
    assert.equal(run.sim.tickCount, 0);
  }
});

test('100 ms global ping delays the same explosion by two ticks', () => {
  const { settings } = useAppStore.getState();
  try {
    useAppStore.setState({ settings: { ...settings, simulatedPingMs: 100 } });
    const run = jump({ goal: 'endless' });
    assert.equal(run.result('').metrics.avgDeltaMs, 250);
    assert.equal(run.result('').metrics.custom?.endless, true);
    assert.equal(run.wins, 1);
  } finally {
    useAppStore.setState({ settings });
  }
});

test('hotbar gate and a single throw per attempt, replay and fixed stop', () => {
  const run = new JumpRun({ ...defaults, requireSwitch: true, goal: 20 }, () => ({ jump: true, useClicks: 2 }));
  run.advance(50);
  assert.equal(run.jumpTick, undefined);
  assert.equal(run.pitch, undefined);
  run.onInput({ action: 'hotbar2', kind: 'down' });
  run.advance(50);
  assert.equal(run.jumpTick, 2);
  assert.equal(run.sim.projectiles.length, 1);
  for (let i = 0; i < 80 && !run.attempts; i++) run.advance(50);
  assert.ok(run.lastFailClip);
  assert.equal(run.slot, 'sword');
  for (let i = 0; i < 2000 && !run.done; i++) {
    run.onInput({ action: 'hotbar2', kind: 'down' });
    run.advance(50);
  }
  assert.ok(run.done && run.attempts === 20);
});
