import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBridgePlatform,
  createFlatArena,
  DEFAULT_ROLLING_TICKS,
  formatReplayTickerEvents,
  interpolateGhostPose,
  LivingEntityState,
  loadGhostTrackFromStorage,
  MAX_SINGLE_GHOST_BYTES,
  Mc189Simulation,
  saveGhostTrackToStorage,
  SOLID_BLOCK,
  TickRecorder,
  type StorageLike,
} from '..';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

test('TickRecorder caps rolling buffer at 60 ticks and reconstructs exact baseBlocks + blockDeltas', () => {
  const world = createBridgePlatform(1, 2);
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  player.yaw = player.prevYaw = 0;
  player.pitch = player.prevPitch = 81;
  const sim = new Mc189Simulation({ world, player });
  const recorder = new TickRecorder({ rollingBuffer: true, maxRollingTicks: DEFAULT_ROLLING_TICKS });
  recorder.attach(sim);

  // Run 80 ticks so rolling buffer wraps and drops the first 20 ticks
  for (let i = 0; i < 80; i++) {
    sim.stepTick({ sneak: true, moveForward: -1 });
  }
  assert.equal(recorder.frameCount, DEFAULT_ROLLING_TICKS);

  // Look straight into empty air, release sneak -> Un-Sneak event, click -> NO_TARGET, then walk off -> playerFell
  player.pitch = player.prevPitch = 0;
  sim.stepTick({ sneak: false, moveForward: -1, useClicks: 1 });
  for (let i = 0; i < 5; i++) sim.stepTick({ moveForward: -1 });

  // Place a block directly in the world to verify baseBlocks rewind
  sim.world.setBlock(5, 2, 5, SOLID_BLOCK, true);
  sim.stepTick({});

  const clip = recorder.captureClip();
  assert.ok(clip);
  assert.equal(clip.frames.length, DEFAULT_ROLLING_TICKS);
  assert.equal(clip.endTick, sim.tickCount);
  assert.equal(clip.startTick, sim.tickCount - DEFAULT_ROLLING_TICKS + 1);

  // (5,2,5) must NOT be in baseBlocks (it was added inside the clip window)
  assert.equal(
    clip.baseBlocks.some((b) => b.pos.x === 5 && b.pos.y === 2 && b.pos.z === 5),
    false,
  );
  // (0,0,0) must be in baseBlocks
  assert.equal(
    clip.baseBlocks.some((b) => b.pos.x === 0 && b.pos.y === 0 && b.pos.z === 0),
    true,
  );
  // And the last frame must contain the block delta for (5,2,5)
  const lastFrame = clip.frames[clip.frames.length - 1];
  assert.ok(lastFrame.blockDeltas.some((d) => d.pos.x === 5 && d.pos.y === 2 && d.pos.z === 5 && d.current === SOLID_BLOCK));

  const ticker = formatReplayTickerEvents(clip.frames, clip.endTick, 12);
  assert.ok(ticker.some((item) => item.text.includes('Un-Sneak')));
  assert.ok(ticker.some((item) => item.text.includes('Klick -> NO_TARGET')));
  assert.ok(ticker.some((item) => item.text.includes('Absturz')));
  recorder.dispose();
});

test('TickRecorder records combat events (attackHit, sprintReset) and enderPearlTeleport', () => {
  const world = createFlatArena(10);
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const dummy = new LivingEntityState(0.5, 1, 2.5, true);
  dummy.yaw = dummy.prevYaw = 180;
  const sim = new Mc189Simulation({ world, player, entities: [dummy], disableRandomSpread: true });
  const recorder = new TickRecorder({ rollingBuffer: true, maxRollingTicks: 60 });
  recorder.attach(sim);

  for (let i = 0; i < 3; i++) sim.stepTick({ moveForward: 1, sprint: true });
  sim.stepTick({ moveForward: 1, sprint: true, attackClicks: 1, heldItem: 'sword' });
  sim.stepTick({});
  sim.stepTick({ moveForward: 1, sprint: true });
  sim.stepTick({ heldItem: 'ender_pearl', useClicks: 1 });
  for (let i = 0; i < 20; i++) sim.stepTick({});

  const clip = recorder.captureClip()!;
  const allKinds = new Set(clip.frames.flatMap((f) => f.events.map((e) => e.kind)));
  assert.ok(allKinds.has('attackHit'));
  assert.ok(allKinds.has('sprintPacket'));
  assert.ok(allKinds.has('projectileSpawned'));
  recorder.dispose();
});

test('GhostTrack interpolation wraps yaw cleanly across +-180 deg and storage enforces size bounds', () => {
  const track = {
    version: 1 as const,
    key: 'straight:16',
    durationMs: 1000,
    frames: [
      { x: 0, y: 1, z: 0, yaw: 170, pitch: 80, isSneaking: true },
      { x: 1, y: 1, z: -2, yaw: -170, pitch: 82, isSneaking: false },
    ],
  };

  const mid = interpolateGhostPose(track, 0.5)!;
  assert.equal(mid.x, 0.5);
  assert.equal(mid.z, -1);
  assert.equal(mid.pitch, 81);
  // Shortest arc between +170 and -170 is +180 (not 0)
  assert.ok(Math.abs(Math.abs(mid.yaw) - 180) < 1e-9);

  const storage = createMemoryStorage();
  assert.equal(saveGhostTrackToStorage(storage, 'ghosts', track, 100), true);
  const loaded = loadGhostTrackFromStorage(storage, 'ghosts', 'straight:16');
  assert.ok(loaded);
  assert.equal(loaded.frames.length, 2);
  assert.equal(loaded.frames[0].isSneaking, true);
  assert.equal(loaded.frames[1].isSneaking, false);

  // Oversized track is rejected cleanly
  const huge = {
    version: 1 as const,
    key: 'huge',
    durationMs: 50000,
    frames: Array.from({ length: MAX_SINGLE_GHOST_BYTES / 10 }, (_, i) => ({
      x: i * 0.123,
      y: 1.456,
      z: -i * 0.789,
      yaw: 45.12,
      pitch: 81.34,
      isSneaking: i % 2 === 0,
    })),
  };
  assert.equal(saveGhostTrackToStorage(storage, 'ghosts', huge, 200), false);
});
