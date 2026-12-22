import assert from 'node:assert/strict';
import test from 'node:test';
import { useAppStore } from '../../core/storage/appStore';
import { CpsEngine } from './engine';

test('an hour at ten clicks per second keeps exact live and final statistics, then R clears them', t => {
  const engine = new CpsEngine({ cpsDurationSec: 0, cpsMovingTarget: true, cpsButton: 'attack' });
  t.mock.method(useAppStore.getState(), 'addSession', () => {});
  let now = 0;
  t.mock.method(engine.clock, 'now', () => now);
  // Feed this test through the same click handler without a real window timer.
  Object.assign(engine, { phase: 'running', pointerInsideTargetEl: true });
  const click = {
    kind: 'down', device: 'mouse', code: 'Mouse0', timestamp: 0, action: 'attack',
    modifiers: { ctrl: false, alt: false, shift: false, meta: false }, repeat: false, epochMs: 0, deltaMs: null,
  } as const;
  try {
    for (let i = 0; i < 36000; i++) {
      now += [90, 101, 109][i % 3];
      engine['cursorX'] = 280 + i % 60;
      engine['handleInput'](click);
    }
    const live = engine.getSnapshot();
    assert.equal(live.totalClicks, 36000);
    assert.equal(live.liveStabilityPercent, 92.2);
    assert.equal(live.liveAvgDriftPx, 29.5);
    assert.equal(live.liveMaxDriftPx, 59);
    assert.equal(live.liveTargetHitPercent, 51.7);
    assert.equal(live.peakCps, 11);
    assert.equal(live.recentClicks.length, 40);
    engine.finishEarly();
    const result = engine.getSnapshot().summary!;
    assert.equal(result.stabilityScorePercent, live.liveStabilityPercent);
    assert.equal(result.avgDriftPx, live.liveAvgDriftPx);
    assert.equal(result.targetHitPercent, live.liveTargetHitPercent);
    assert.equal(result.clickSamples.length, 36000);
    assert.equal(result.savedSession?.events?.length, 450);
    assert.equal(result.savedSession?.events?.at(-1)?.id, 'cps-36000');
    engine['handleInput']({ ...click, code: 'KeyR', action: 'restartRun', device: 'keyboard' });
    const fresh = engine.getSnapshot();
    assert.equal(fresh.totalClicks, 0);
    assert.equal(fresh.liveStabilityPercent, 100);
    assert.equal(fresh.liveAvgDriftPx, 0);
    assert.equal(fresh.liveMaxDriftPx, 0);
    assert.equal(fresh.liveTargetHitPercent, null);
  } finally { engine.dispose(); }
});
