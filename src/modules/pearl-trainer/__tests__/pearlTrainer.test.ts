import assert from 'node:assert/strict';
import test from 'node:test';
import { InstancedMesh } from 'three';
import {
  predictEnderPearlTrajectory,
  rayTraceBlocks,
  TICK_MS,
  type PhysicsEvent,
  type TickInput,
} from '../../../core/physics/mc189';
import { ProjectileMeshes } from '../../../core/render/projectileMeshes';
import { VoxelMeshes } from '../../../core/render/voxelMeshes';
import {
  buildObstacleArcScenario,
  buildProgressiveScenario,
  buildVoidClutchScenario,
  BRIDGE_BLOCK,
  CLUTCH_PLACED_BLOCK,
  findReachablePearlSolution,
  TARGET_BLOCK,
} from '../arena';
import { DEFAULT_PEARL_TRAINER_CONFIG, DEFAULT_PROGRESSIVE_LEVELS, sanitizePearlTrainerConfig } from '../configStore';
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

test('stationary arc previews share a prediction until look, launch pose, terrain or attempt changes', () => {
  const run = new PearlTrainerRun(makeConfig({
    mode: 'progressive-platforms', runMode: 'practice', showArcPreview: true,
  }), () => ({}), { seed: 42 });
  const arc = () => run.getRenderTrajectories()[0];
  const { player, world } = run.sim;
  player.yaw = player.pitch = 0;
  const first = arc();
  for (let i = 0; i < 80; i++) assert.equal(arc().points, first.points);
  run.sim.look(1, 0, .5);
  const turned = arc();
  assert.notEqual(turned.points, first.points);
  player.posX += .05;
  const moved = arc();
  assert.notEqual(moved.points, turned.points);
  const { x, y, z } = moved.points[2];
  const at = [Math.floor(x), Math.floor(y), Math.floor(z)] as const;
  world.setBlock(...at);
  const blocked = arc();
  assert.ok(blocked.impactPos);
  assert.ok(blocked.points.length < moved.points.length);
  assert.deepEqual(blocked.impactPos, predictEnderPearlTrajectory(run.sim).impact?.pos);
  world.removeBlock(...at);
  assert.deepEqual(arc().points, moved.points);
  assert.notEqual(arc().points, moved.points);
  const old = arc();
  run.manualReset();
  assert.notEqual(arc().points, old.points);
  run.dispose();
});

test('block slot places on a wall in every mode, even with clutch scoring off, and resets both meshes and world', () => {
  for (const mode of ['progressive-platforms', 'void-clutch', 'obstacle-arc'] as const) {
    const config = makeConfig({
      mode,
      hotbar: { swordSlot: 4, pearlSlot: 7, blocksSlot: 9 },
      voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch, blockClutchEnabled: false },
    });
    const run = new PearlTrainerRun(config, () => ({ useClicks: [12], useHeld: true }));
    const { world, player } = run.sim;
    player.yaw = player.prevYaw = player.pitch = player.prevPitch = 0;
    const y = Math.floor(player.posY + player.eyeHeight);
    const z = Math.floor(player.posZ) + 3;
    world.setBlock(0, y, z);
    const blocks = new VoxelMeshes();
    blocks.syncWorld(world);
    const batch = blocks.group.children.find(obj => obj instanceof InstancedMesh);
    assert.ok(batch);
    const count = batch.count;
    run.selectSlot(7);
    run.cycleRoleSlot(1);
    assert.equal(run.activeSlot, 9);
    assert.equal(rayTraceBlocks(world, player)?.face, 'NORTH');
    advanceTicks(run, 1);
    assert.equal(world.getBlock(0, y, z - 1), CLUTCH_PLACED_BLOCK, mode);
    assert.equal(batch.count, count + 1);
    assert.equal(run.sim.rightClickDelayTimer, 4);
    assert.equal(run.blocksPlacedInAttempt, 1);
    assert.equal(run.sim.projectiles.length, 0);
    run.manualReset();
    assert.equal(world.getBlock(0, y, z - 1), undefined);
    assert.equal(batch.count, count);
    assert.equal(run.blocksPlacedInAttempt, 0);
    blocks.dispose();
    run.dispose();
  }
});

test('void during free flight is a miss with no impact marker, hit or teleport', () => {
  const run = new PearlTrainerRun(makeConfig({
    mode: 'void-clutch',
    voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch, entryMode: 'freefall' },
  }), () => ({ useClicks: 1 }), { random: () => 0.2 });
  const events: PhysicsEvent[] = [];
  run.sim.subscribe(e => events.push(e));
  run.sim.player.pitch = -65;
  run.sim.player.yaw = -90;
  const old = run.sim;
  for (let i = 0; i < 40 && !run.totalAttempts; i++) run.advance(TICK_MS);
  assert.equal(run.misses, 1);
  assert.ok(run.postThrowTrail && run.postThrowTrail.points.at(-1)!.y > 5);
  assert.equal(run.getRenderTrajectories()[0].impactPos, null);
  assert.equal(run.lastDiagnosis?.impactFace, null);
  assert.ok(!events.some(e => e.type === 'projectileHitBlock' ||
    e.type === 'projectileHitEntity' || e.type === 'enderPearlTeleport'));
  assert.equal(old.projectiles.length, 0);
  advanceTicks(run, 5);
  assert.notEqual(run.sim, old);
  assert.equal(run.postThrowTrail, null);
  run.dispose();
});

test('manual reset during a throw retires the projectile and its trail, auto-retry removes placed blocks', () => {
  let input: TickInput = { useClicks: 1 };
  const run = new PearlTrainerRun(makeConfig(), () => input);
  const old = run.sim;
  const models = new ProjectileMeshes();
  old.player.pitch = -40;
  advanceTicks(run, 3);
  models.sync(old.projectiles, 0.5, true);
  assert.equal(models.group.children.length, 2);
  run.manualReset();
  assert.equal(old.projectiles.length, 0);
  models.sync(run.sim.projectiles, 0, true);
  assert.equal(models.group.children.length, 0);
  models.dispose();
  run.selectSlot(run.config.hotbar.blocksSlot);
  run.sim.player.pitch = 55;
  advanceTicks(run, 1);
  assert.equal(run.sim.world.getBlock(0, 1, 1), CLUTCH_PLACED_BLOCK);
  run.selectSlot(run.config.hotbar.pearlSlot);
  run.sim.player.pitch = 90;
  advanceTicks(run, 2);
  assert.equal(run.misses, 1);
  assert.equal(run.postThrowTrail?.impactPos?.y, 1);
  input = {};
  advanceTicks(run, 6);
  assert.equal(run.sim.world.getBlock(0, 1, 1), undefined);
  assert.deepEqual(run.getRenderTrajectories(), []);
  run.dispose();
});

test('bridge offset survives JSON, defaults for older settings and controls both entry modes', () => {
  const configAt = (value?: number) =>
    sanitizePearlTrainerConfig(JSON.parse(JSON.stringify({ voidClutch: { bridgeHeightOffset: value } }))).voidClutch;
  assert.equal(configAt().bridgeHeightOffset, 0);
  assert.equal(configAt(-20).bridgeHeightOffset, -10);
  assert.equal(configAt(16).bridgeHeightOffset, 15);
  assert.equal(configAt(5.8).bridgeHeightOffset, 6);
  for (const offset of [-10, -5, 0, 6, 15]) {
    for (const targetStructure of ['island', 'bridge'] as const) {
      for (const entryMode of ['knockback-bridge', 'freefall'] as const) {
        const cfg = { ...configAt(offset), entryMode, targetStructure };
        const s = buildVoidClutchScenario(cfg, () => 0.3);
        const island = s.endIsland ?? s.target;
        const bridgeY = island.topY + offset;
        assert.equal(s.world.getBlock(0, bridgeY, 1), BRIDGE_BLOCK);
        assert.equal(s.world.getBlock(0, island.topY, island.minZ), TARGET_BLOCK);
        assert.equal(s.spawnPos.y, bridgeY + 1 - (entryMode === 'freefall' ? cfg.freefallDropOffset : 0));
        assert.equal(s.voidResetY, Math.min(bridgeY, island.topY) - 14);
        assert.equal(!!s.knockbackImpulse, entryMode === 'knockback-bridge');
      }
    }
  }
});

test('offset bridge: high arc scores only after impact and stable contact with the actual island top', () => {
  for (const bridgeHeightOffset of [-5, 6]) {
    const run = new PearlTrainerRun(makeConfig({
      mode: 'void-clutch',
      voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch, bridgeHeightOffset, startFacingAway: false },
    }), () => ({ useClicks: 1 }));
    run.sim.player.pitch = -86;
    const predicted = predictEnderPearlTrajectory(run.sim).impact;
    assert.ok(predicted);
    advanceTicks(run, predicted.ticks - 1);
    assert.equal(run.pearlInFlight, true);
    assert.equal(run.totalAttempts, 0);
    advanceTicks(run, 1);
    assert.equal(run.sim.player.onGround, false);
    assert.equal(run.totalAttempts, 0);
    assert.deepEqual(run.getRenderTrajectories()[0].impactPos, predicted.pos);
    for (let i = 0; i < 15 && !run.totalAttempts; i++) run.advance(TICK_MS);
    assert.equal(run.sim.player.posY, run.scenario.target.topY + 1);
    assert.equal(run.cleanLandings, 1);
    assert.equal(run.lastDiagnosis?.flightTimeSec, predicted.ticks / 20);
    run.dispose();
  }
});

test('grazing wall teleport stays outside and only a block underfoot saves the fall', () => {
  for (const clutch of [false, true]) {
    let input: TickInput = { useClicks: 1 };
    const run = new PearlTrainerRun(makeConfig({
      mode: 'void-clutch',
      voidClutch: { ...DEFAULT_PEARL_TRAINER_CONFIG.voidClutch, entryMode: 'freefall' },
    }), () => input, { random: () => 0.5 });
    const { player, world } = run.sim;
    player.yaw = -90;
    player.pitch = 29;
    // Tick four starts less than 0.004 blocks outside the island's west face.
    advanceTicks(run, 4);
    assert.ok(run.clutchWindowActive);
    assert.equal(player.boundingBox.maxX, -2);
    assert.deepEqual(world.getCollidingBoundingBoxes(player.boundingBox), []);
    run.selectSlot(run.config.hotbar.blocksSlot);
    player.pitch = clutch ? 85 : 0;
    advanceTicks(run, 1);
    assert.equal(world.getBlock(-3, -1, 3), clutch ? CLUTCH_PLACED_BLOCK : undefined);
    input = {};
    for (let i = 0; i < 30 && !run.totalAttempts; i++) run.advance(TICK_MS);
    assert.equal(run.lastDiagnosis?.outcome, clutch ? 'CLUTCH_SUCCESS' : 'SIDE_WALL_HIT');
    assert.equal(run.cleanLandings, 0);
    run.dispose();
  }
});

test('placing during flight respects held-use delay and level change clears the old world', () => {
  let input: TickInput = { useClicks: 1 };
  const run = new PearlTrainerRun(makeConfig(), () => input);
  const { player, world } = run.sim;
  const sol = findReachablePearlSolution(world, run.scenario.spawnPos, run.scenario.target);
  assert.ok(sol);
  player.yaw = sol.yaw;
  player.pitch = sol.pitch;
  advanceTicks(run, 1);
  assert.ok(run.pearlInFlight);
  run.selectSlot(run.config.hotbar.blocksSlot);
  player.pitch = 55;
  input = { useHeld: true };
  advanceTicks(run, 3);
  assert.equal(run.blocksPlacedInAttempt, 0);
  advanceTicks(run, 1);
  assert.equal(world.getBlock(0, 1, 1), CLUTCH_PLACED_BLOCK);
  input = {};
  advanceTicks(run, 100);
  assert.equal(run.level, 2);
  assert.notEqual(run.sim.world, world);
  assert.equal(world.getBlock(0, 1, 1), undefined);
  assert.equal(run.sim.world.getBlock(0, 1, 1), undefined);
  assert.equal(run.blocksPlacedInAttempt, 0);
  assert.deepEqual(run.getRenderTrajectories(), []);
  run.dispose();
});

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

test('progressive endless mode wraps past maxLevels without finishing and does not save 0-attempt runs', () => {
  let nextInput: TickInput = {};
  const run = new PearlTrainerRun(
    makeConfig({
      mode: 'progressive-platforms',
      runMode: 'practice',
      progressive: {
        ...DEFAULT_PEARL_TRAINER_CONFIG.progressive,
        startLevel: 3,
        maxLevels: 3,
        livesPerLevel: 1,
        endless: true,
        randomizeLateral: false,
      },
    }),
    () => {
      const out = nextInput;
      nextInput = {};
      return out;
    },
    { random: () => 0.5 },
  );

  // 0-attempt abort must not save even after elapsedMs > 1000
  for (let i = 0; i < 30; i++) run.advance(TICK_MS);
  const emptySummary = run.buildSummary(new Date().toISOString(), true);
  assert.equal(emptySummary.savedSession, null);
  assert.equal(run.isEndless, true);

  // Cleanly land level 12 -> wraps back to startLevel (12) instead of finishing
  const sol = findReachablePearlSolution(run.scenario.world, run.scenario.spawnPos, run.scenario.target, false);
  assert.ok(sol);
  run.sim.player.yaw = run.sim.player.prevYaw = sol.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = sol.pitch;
  nextInput = { useClicks: 1 };
  advanceTicks(run, 120);
  assert.equal(run.done, false);
  assert.equal(run.cleanLandings, 1);
  assert.equal(run.level, 3);
  run.dispose();
});
