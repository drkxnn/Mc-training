import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeReplayAnnotations } from '../../core/analytics/replayAnnotator';
import { useAppStore } from '../../core/storage/appStore';
import { defaults, ReduceRun, type ReduceConfig } from './engine';

function drill(config: Partial<ReduceConfig>, offset?: number, burst = 3) {
  let tick = 0;
  const run = new ReduceRun({ ...defaults, ...config }, () => ({
    jump: offset !== undefined && tick === 24 + offset,
    moveForward: tick >= 23 ? 1 : 0, sprint: true,
    attackClicks: tick >= 24 && (tick === 24 || config.mode === 'hitselect') ? burst : 0,
  }));
  while (++tick < 100 && !run.attempts) run.advance(50);
  const full = run.recorder.captureFullRun()!;
  const titles = analyzeReplayAnnotations({ ...full, moduleId: 'kb-reducing' }).map(m => m.title);
  const result = run.result('');
  run.dispose();
  return { run, full, titles, result, meta: result.events![0].meta! };
}

test('KB reset measures early, exact, late and absent presses with a live control run', () => {
  for (const delta of [-2, -1, 0, 1, undefined]) {
    const { meta, run, titles } = drill({ mode: 'jump-reset' }, delta);
    assert.equal(meta.jumpDeltaTicks, delta ?? 'none');
    assert.equal(run.wins, Number(delta === 0));
    if (delta === 0) {
      assert.ok(Number(meta.reductionPercent) > 0);
      assert.ok(titles.includes('Perfect Jump Reset'));
    } else assert.ok(run.lastFailClip);
    if (delta === -1) assert.ok(titles.includes('Jump 1 Tick zu früh'));
  }
});

test('KB slowdown stacks only with stick and unrestricted press queue', () => {
  for (const config of [{}, { weapon: 'sword' }, { server: 'capped' }] as const) {
    const { full, meta, titles } = drill(config);
    const slows = full.frames[23].events.filter(e => e.kind === 'kbReduceSlowdownApplied');
    assert.equal(slows.length, Object.keys(config).length ? 1 : 3);
    if (!Object.keys(config).length) assert.ok(titles.includes('Starkes KB-Reduce'));
    assert.equal(meta.impactClicks, 'server' in config ? 1 : 3);
  }
});

test('hitselect requires counter plus three accepted full hits', () => {
  const { meta, run, titles, result } = drill({ mode: 'hitselect', goal: 'endless' });
  assert.equal(meta.combo, 3);
  assert.equal(run.wins, 1);
  assert.ok(titles.includes('Hitselect gelungen'));
  assert.equal(result.metrics.custom?.endless, true);
  assert.equal(run.done, false);
  assert.equal(drill({ mode: 'hitselect' }, undefined, 0).run.wins, 0);
});

test('reset follows delayed velocity, not server damage tick', () => {
  const { settings } = useAppStore.getState();
  useAppStore.setState({ settings: { ...settings, simulatedPingMs: 100 } });
  try {
    assert.equal(drill({ mode: 'jump-reset' }, 1).run.perfect, 1);
  } finally { useAppStore.setState({ settings }); }
});
