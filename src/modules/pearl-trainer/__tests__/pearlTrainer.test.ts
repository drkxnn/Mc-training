import assert from 'node:assert/strict';
import test from 'node:test';
import {
  predictEnderPearlTrajectory,
  TICK_MS,
  type TickInput,
} from '../../../core/physics/mc189';
import {
  buildObstacleArcScenario,
  buildProgressiveScenario,
  findReachablePearlSolution,
} from '../arena';
import { DEFAULT_PEARL_TRAINER_CONFIG, DEFAULT_PROGRESSIVE_LEVELS } from '../configStore';
import { PearlTrainerRun } from '../engine';
import type { PearlTrainerConfig } from '../types';

function makeConfig(overrides: Partial<PearlTrainerConfig> = {}): PearlTrainerConfig {
  return {
    ...DEFAULT_PEARL_TRAINER_CONFIG,
    ...overrides,
    hotbar: { ...DEFAULT_PEARL_TRAINER_CONFIG.hotbar, ...(overrides.hotbar ?? {}) },
    progressive: { ...DEFAULT_PEARL_TRAINER_CONFIG.progressive, ...(overrides.progressive ?? {}) },
    voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch, ...(overrides.voidClutch ?? {}) },
    obstacleArc: { ...DEFAULT_PEARL_TRAINER_CONFIG.obstacleArc, ...(overrides.obstacleArc ?? {}) },
  };
}

function advanceTicks(run: PearlTrainerRun, count: number) {
  for (let i = 0; i < count; i++) run.advance(TICK_MS);
}

test('all default progressive levels and obstacle-arc presets are physically reachable via predictEnderPearlTrajectory', () => {
  for (const spec of DEFAULT_PROGRESSIVE_LEVELS) {
    const scenario = buildProgressiveScenario(spec, false, () => 0.5);
    assert.notEqual(
      scenario.validatedPitchDeg,
      null,
      `Level ${spec.level} (${spec.label}) must have a reachable 1.8.9 trajectory`,
    );
    const sol = findReachablePearlSolution(scenario.world, scenario.spawnPos, scenario.target, true);
    assert.ok(sol, `Level ${spec.level} solution verification failed`);
    assert.equal(sol.impact.face, 'UP');
  }

  for (const obstacleType of ['wall', 'elevated-bridge'] as const) {
    const scenario = buildObstacleArcScenario(
      { ...DEFAULT_PEARL_TRAINER_CONFIG.obstacleArc, obstacleType },
      0,
      () => 0.5,
    );
    assert.notEqual(scenario.validatedPitchDeg, null, `Obstacle ${obstacleType} must be reachable`);
  }
});

test('progressive-platforms: clean landing advances level, side-wall hit and short miss produce accurate German diagnosis', () => {
  let nextInput: TickInput = {};
  const run = new PearlTrainerRun(
    makeConfig({
      mode: 'progressive-platforms',
      runMode: 'score',
      showArcPreview: true, // must be forced off in score mode
      progressive: { ...DEFAULT_PEARL_TRAINER_CONFIG.progressive, randomizeLateral: false },
    }),
    () => {
      const out = nextInput;
      nextInput = {};
      return out;
    },
    { random: () => 0.5 },
  );

  // Arc preview must be disabled in score mode
  assert.equal(run.arcPreviewEnabled, false);
  assert.equal(run.level, 1);

  // 1. Throw too low (pitch +10 deg -> hits side wall of Level 1 target)
  run.sim.player.yaw = run.sim.player.prevYaw = 0;
  run.sim.player.pitch = run.sim.player.prevPitch = 10;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 60);
  assert.equal(run.sideWallHits, 1);
  assert.ok(run.lastDiagnosis);
  assert.equal(run.lastDiagnosis.outcome, 'SIDE_WALL_HIT');
  assert.match(run.lastDiagnosis.headline, /Side-Wall-Hit:.*zu tief/i);
  assert.match(run.lastDiagnosis.telemetryLine, /Abwurf-Pitch:/);
  assert.equal(run.level, 1);

  // Wait for auto-reset back to aiming on level 1
  advanceTicks(run, 10);

  // 2. Throw short miss (pitch +28 deg -> drops into void well short of target)
  run.sim.player.yaw = run.sim.player.prevYaw = 0;
  run.sim.player.pitch = run.sim.player.prevPitch = 28;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 80);
  assert.equal(run.misses, 1);
  assert.ok(run.lastDiagnosis);
  assert.equal(run.lastDiagnosis.outcome, 'MISS');
  assert.match(run.lastDiagnosis.headline, /zu kurz/i);
  assert.equal(run.level, 1);

  // Wait for auto-reset back to aiming on level 1
  advanceTicks(run, 10);

  // 3. Throw cleanly using verified 1.8.9 trajectory solution
  const sol = findReachablePearlSolution(run.scenario.world, run.scenario.spawnPos, run.scenario.target, true);
  assert.ok(sol);
  run.sim.player.yaw = run.sim.player.prevYaw = sol.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = sol.pitch;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 80);

  assert.equal(run.cleanLandings, 1);
  assert.equal(run.lastDiagnosis?.outcome, 'CLEAN_LANDING');
  assert.equal(run.level, 2);
  run.dispose();
});

test('obstacle-arc: requires hotbar switch, blocks low shot on wall, measures switch-to-throw and clears high arc', () => {
  let nextInput: TickInput = {};
  const run = new PearlTrainerRun(
    makeConfig({
      mode: 'obstacle-arc',
      runMode: 'practice',
      showArcPreview: true,
      obstacleArc: {
        ...DEFAULT_PEARL_TRAINER_CONFIG.obstacleArc,
        obstacleType: 'wall',
        requireHotbarSwitch: true,
        flickTimerSec: 4,
      },
    }),
    () => {
      const out = nextInput;
      nextInput = {};
      return out;
    },
    { random: () => 0.5 },
  );

  // Practice mode allows Arc-Preview and starts on sword slot
  assert.equal(run.arcPreviewEnabled, true);
  assert.equal(run.activeRole, 'sword');
  assert.equal(run.switchRequiredPending, true);

  // Clicking RMB on sword slot must NOT throw a pearl
  nextInput = { useClicks: 1 };
  advanceTicks(run, 2);
  assert.equal(run.pearlInFlight, false);

  // Switch to pearl slot, wait 4 ticks (200ms), then throw straight into the wall
  run.selectSlot(run.config.hotbar.pearlSlot);
  assert.equal(run.activeRole, 'pearl');
  advanceTicks(run, 4);

  run.sim.player.yaw = run.sim.player.prevYaw = 0;
  run.sim.player.pitch = run.sim.player.prevPitch = 0;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 40);

  assert.equal(run.misses, 1);
  assert.match(run.lastDiagnosis?.headline ?? '', /Hindernis getroffen/i);
  assert.ok((run.lastDiagnosis?.switchToThrowMs ?? 0) >= 150);

  // Wait for auto-reset, then throw verified high arc over the wall
  advanceTicks(run, 10);
  run.selectSlot(run.config.hotbar.pearlSlot);
  advanceTicks(run, 2);
  const sol = findReachablePearlSolution(run.scenario.world, run.scenario.spawnPos, run.scenario.target, true);
  assert.ok(sol);
  run.sim.player.yaw = run.sim.player.prevYaw = sol.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = sol.pitch;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 100);

  assert.equal(run.cleanLandings, 1);

  // Practice summary keeps competitive score at 0 while tracking practiceScore
  const summary = run.buildSummary(new Date().toISOString(), false);
  assert.equal(summary.arcPreviewUsed, true);
  assert.equal(summary.score, 0);
  assert.ok(summary.practiceScore > 0);
  run.dispose();
});

test('void-clutch: knockback pushes off bridge, wall pearl activates clutch window and block placement saves player', () => {
  let nextInput: TickInput = {};
  const run = new PearlTrainerRun(
    makeConfig({
      mode: 'void-clutch',
      runMode: 'score',
      voidClutch: {
        ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch,
        entryMode: 'freefall',
        targetStructure: 'island',
        blockClutchEnabled: true,
        startFacingAway: false,
        freefallDropOffset: 2,
      },
    }),
    () => {
      const out = nextInput;
      nextInput = {};
      return out;
    },
    { random: () => 0.2 }, // deterministic sideSign = -1
  );

  // Aim at the island vertical cliff wall (EAST face at x = 3.0 since random() < 0.5 -> sideSign = +1)
  const p = run.sim.player;
  const eastSide = p.posX > 0.5;
  const wallX = eastSide ? 3.0 : -2.0;
  const wallTarget = { x: wallX, y: 2.0, z: 3.5 };
  const dx = wallTarget.x - p.posX;
  const dy = wallTarget.y - (p.posY + p.eyeHeight);
  const dz = wallTarget.z - p.posZ;
  p.yaw = p.prevYaw = Math.fround((Math.atan2(-dx, dz) * 180) / Math.PI);
  p.pitch = p.prevPitch = Math.fround((-Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI);

  const predicted = predictEnderPearlTrajectory(run.sim, 60);
  assert.ok(predicted.impact);
  assert.notEqual(predicted.impact.face, 'UP');

  // Throw pearl at the cliff wall
  nextInput = { useClicks: 1 };
  for (let i = 0; i < 40 && !run.clutchWindowActive; i++) {
    run.advance(TICK_MS);
  }
  assert.equal(run.clutchWindowActive, true, 'Side wall pearl impact must activate block-clutch window');

  // Switch to blocks, place a block on the cliff face right below player's feet and extend 1 block if needed
  run.selectSlot(run.config.hotbar.blocksSlot);
  const placeY = Math.floor(run.sim.player.posY) - 2;
  const cliffZ = Math.floor(Math.max(2, Math.min(6, run.sim.player.posZ))) + 0.5;
  const wallFacePoint = { x: eastSide ? 2.99 : -1.99, y: placeY + 0.5, z: cliffZ };
  const bdx = wallFacePoint.x - run.sim.player.posX;
  const bdy = wallFacePoint.y - (run.sim.player.posY + run.sim.player.eyeHeight);
  const bdz = wallFacePoint.z - run.sim.player.posZ;
  run.sim.player.yaw = run.sim.player.prevYaw = Math.fround((Math.atan2(-bdx, bdz) * 180) / Math.PI);
  run.sim.player.pitch = run.sim.player.prevPitch = Math.fround(
    (-Math.atan2(bdy, Math.hypot(bdx, bdz)) * 180) / Math.PI,
  );
  nextInput = { useClicks: 1 };
  advanceTicks(run, 1);

  assert.ok(run.blocksPlacedInAttempt >= 1, 'Block must be placed on the cliff face via placement.ts');

  // Move onto the newly placed block (x = 3.5 on east side, -2.5 on west side) and land stably
  const placedCenter = { x: eastSide ? 3.5 : -2.5, z: cliffZ };
  for (let i = 0; i < 35 && run.blockClutchSaves === 0; i++) {
    const mdx = placedCenter.x - run.sim.player.posX;
    const mdz = placedCenter.z - run.sim.player.posZ;
    run.sim.player.yaw = run.sim.player.prevYaw = Math.fround((Math.atan2(-mdx, mdz) * 180) / Math.PI);
    nextInput = { moveForward: Math.hypot(mdx, mdz) > 0.15 ? 1 : 0 };
    run.advance(TICK_MS);
  }
  assert.equal(run.blockClutchSaves, 1);
  assert.equal(run.lastDiagnosis?.outcome, 'CLUTCH_SUCCESS');
  run.dispose();
});
