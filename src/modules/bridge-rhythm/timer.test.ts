import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from './configStore';
import { BridgeRun } from './engine';

test('edge overhang, waiting, and failed placements never start timer or PB', () => {
  for (const mode of ['free-bridge', 'target-race', 'paced-bridge'] as const) {
    let use = false;
    const run = new BridgeRun({ ...defaults, mode, goal: '30s', raceEndless: false },
      () => ({ moveForward: -1, sneak: true, useClicks: Number(use) }));
    run.pbGhost = { version: 1, key: 'test', durationMs: 100,
      frames: [{x: 0,y: 1,z: 0,yaw: 0,pitch: 0,isSneaking: true}] };
    for (let i=0; i<65; i++) run.advance(500);
    assert.ok(run.sim.player.posZ < 0 && !run.done);
    run.sim.player.pitch = 0;
    use = true;
    run.advance(50);
    assert.equal(run.getGhostPose(), null);
    assert.equal(run.raceStart, undefined);
    assert.equal(run.elapsed, 0);
    run.sim.player.pitch = 81;
    run.advance(50);
    assert.equal(run.blocks.length, 1);
    assert.equal(run.raceMs, 0);
    if (mode === 'target-race') assert.ok(run.getGhostPose());
    run.advance(50);
    assert.equal(run.raceMs, 50);
    assert.equal(run.progress.elapsedMs, 50);
  }
});
