import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReplayAnnotations } from '../../core/analytics/replayAnnotator';
import { analyzeWeaknesses } from '../../core/analytics/weaknessAnalyzer';
import { reconstructWorldAtTick } from '../../core/physics/mc189';
import { step, starters, validStep } from '../../core/playlists/model';
import { playlistConfig } from '../../core/playlists/runtime';
import { useAppStore } from '../../core/storage/appStore';
import { BlockExtensionsRun, defaults, islands } from './engine';

test('island edges, vertical and lateral offsets, surfaces and playlist presets', () => {
  const w = islands(9, -4, 3);
  assert.equal(w.getSurface(0, 0, -1), 'no_place');
  assert.equal(w.getSurface(3, -4, 9), 'buildable_all');
  assert.equal(w.getBlock(3, -4, 10)?.goal, true);
  assert.equal(w.getSurface(2, 0, 3), 'buildable_all');
  for (let z = 0; z < 9; z++) assert.equal(w.getBlock(3, -4, z), undefined);
  for (const preset of ['5b','7b','9b','progressive']) {
    const item = step('block-extensions', 'Saves', preset);
    assert.ok(validStep(item));
    const store = useAppStore.getState();
    store.startPlaylist({ ...starters()[0], steps: [item] });
    try {
      const c = playlistConfig('block-extensions', defaults);
      assert.equal(c.goal, 'endless');
      assert.equal(c.progressive, preset === 'progressive');
      assert.equal(c.gapBlocks, parseInt(preset) || 5);
    } finally { store.stopPlaylist(); }
  }
});

test('real sprint jumps, placement budget, stable goal, 600 ms hold, progression and full replay', () => {
  let jump = false, clicks = 0;
  const run = new BlockExtensionsRun({ ...defaults, progressive: true, blockLimit: 2 },
    () => ({ sprint: true, moveForward: 1, jump, useClicks: clicks }));
  for (const gap of [5, 6]) {
    const sim = run.sim;
    assert.equal(run.gap, gap);
    assert.equal(sim.profile.simulatedPingMs, useAppStore.getState().settings.simulatedPingMs);
    assert.equal(sim.world.getBlock(0, 0, 4), undefined);
    for (let t = 1; t <= 50 && !run.confirmation; t++) {
      jump = t === 23;
      clicks = t === 31 || (gap === 6 && t >= 32) ? 1 : 0;
      const p = sim.player;
      p.pitch = Math.atan2(p.posY + p.eyeHeight - .5, gap - run.placed - p.posZ) * 180 / Math.PI;
      run.advance(50);
      if (t === 34) {
        assert.ok(p.onGround);
        assert.equal(run.stable, 0);
        assert.equal(sim.world.getSurface(0, 0, 4), 'player_placed');
      }
    }
    assert.equal(run.stable, 4);
    assert.equal(run.placed, gap - 4);
    assert.equal(run.remaining, 6 - gap);
    assert.equal(run.peakCps, gap - 4);
    assert.equal(run.confirmation, 12);
    run.advance(500);
    run.advance(50);
    assert.equal(run.sim, sim);
    run.advance(50);
    assert.notEqual(run.sim, sim);
  }
  run.advance(50);
  const full = run.recorder.captureFullRun()!;
  const markers = analyzeReplayAnnotations({ ...full, moduleId: 'block-extensions' });
  assert.deepEqual(markers.map(m => m.title), ['Clean Block-Extension', 'Clean Block-Extension']);
  assert.ok(reconstructWorldAtTick(full, markers[0].tick).isPlaced(0, 0, 4));
  assert.equal(reconstructWorldAtTick(full, full.durationTicks).getBlock(0, 0, 4), undefined);
  assert.equal(run.result('').metrics.custom?.blocksPerSave, 1.5);
  run.dispose();
});

test('falls capture clips and markers, count attempts and never increase the progressive gap', () => {
  for (const goal of [10, 20, 'endless'] as const) {
    const run = new BlockExtensionsRun({ ...defaults, progressive: true, goal }, () => ({ moveForward: 1, sprint: true }));
    for (let i = 0; i < 100 && !run.done; i++) run.advance(500);
    assert.equal(run.done, goal !== 'endless');
    if (goal !== 'endless') assert.equal(run.losses, goal);
    assert.equal(run.gap, 5);
    assert.ok(run.lastFailClip?.frames.length);
    const markers = analyzeReplayAnnotations({ ...run.recorder.captureFullRun()!, moduleId: 'block-extensions' });
    assert.equal(markers.length, run.losses);
    assert.equal(markers[0].title, 'Zu spät platziert / Void-Fall');
    assert.match(analyzeWeaknesses(Array(3).fill(run.result(''))).top[0].metric, /Block-Extensions/);
    run.dispose();
  }
});
