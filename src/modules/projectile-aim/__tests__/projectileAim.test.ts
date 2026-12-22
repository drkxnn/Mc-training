import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AxisAlignedBB,
  eyePosition,
  type TickInput,
} from '../../../core/physics/mc189';
import { TargetBoxMeshes } from '../../../core/render/targetBoxMeshes';
import { aimAngles, BRIDGE_BLOCK } from '../arena';
import {
  DEFAULT_PROJECTILE_AIM_CONFIG,
  sanitizeProjectileAimConfig,
} from '../configStore';
import { ProjectileAimRun } from '../engine';
import type {
  BridgeOrientation,
  ProjectileAimConfig,
  RunnerPattern,
} from '../types';

function makeConfig(overrides: Partial<ProjectileAimConfig> = {}): ProjectileAimConfig {
  return sanitizeProjectileAimConfig({
    ...DEFAULT_PROJECTILE_AIM_CONFIG,
    disableRandomSpread: true,
    ...overrides,
  });
}

function seededRandom(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

test('ProjectileAimConfig is JSON-serializable and sanitizes invalid/out-of-range values', () => {
  const json = JSON.stringify(DEFAULT_PROJECTILE_AIM_CONFIG);
  const parsed = sanitizeProjectileAimConfig(JSON.parse(json));
  assert.deepEqual(parsed, DEFAULT_PROJECTILE_AIM_CONFIG);

  const clamped = sanitizeProjectileAimConfig({
    minDistance: 40,
    maxDistance: 10,
    elevationOffset: 99,
    targetSize: 0.1,
    mode: 'invalid',
  });
  assert.equal(clamped.minDistance, 40);
  assert.equal(clamped.maxDistance, 40);
  assert.equal(clamped.elevationOffset, 15);
  assert.equal(clamped.targetSize, 0.5);
  assert.equal(clamped.mode, 'grid-targets');
});

test('grid-targets: swept-segment check detects real 1.8.9 fireball & bow hits and respawns targets', () => {
  let nextInput: TickInput = {};
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'grid-targets',
      weapon: 'fireball',
      gridVariant: 'gridshot',
      gridTargetCount: 4,
      minDistance: 14,
      maxDistance: 16,
      zoneWidth: 8,
      zoneHeight: 4,
      zoneDepth: 2,
      targetSize: 1.0,
      fireballCooldownEnabled: false,
    }),
    () => {
      const current = nextInput;
      nextInput = {};
      return current;
    },
    { random: seededRandom(7), seed: 7 },
  );

  assert.equal(run.gridTargets.length, 4);
  const firstTarget = run.gridTargets[0];
  const aim = aimAngles(eyePosition(run.sim.player), firstTarget.center);
  run.sim.player.yaw = run.sim.player.prevYaw = aim.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = aim.pitch;

  // Fire a real 1.8.9 fireball at the target box
  nextInput = { useClicks: [100] };
  for (let i = 0; i < 30 && run.hits === 0; i++) {
    run.advance(50);
  }
  assert.equal(run.hits, 1);
  assert.equal(run.shotsFired, 1);
  assert.equal(run.streak, 1);
  assert.equal(run.gridTargets.length, 4);
  assert.ok(!run.gridTargets.some((t) => t.id === firstTarget.id));
  run.dispose();
});

test('bow draw rule blocks undercharged shots and allows full-charge critical arrows', () => {
  let held = false;
  let clicks: number[] = [];
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'grid-targets',
      weapon: 'bow',
      bowDrawRule: 'full',
      allowMovement: false,
    }),
    () => {
      const input: TickInput = {
        useHeld: held,
        useClicks: clicks,
        moveForward: 1, // must be ignored when allowMovement === false
      };
      clicks = [];
      return input;
    },
    { random: seededRandom(11), seed: 11 },
  );

  // Start draw and release after only 8 ticks (< 20) -> must be rejected
  held = true;
  clicks = [50];
  for (let i = 0; i < 8; i++) run.advance(50);
  assert.equal(run.sim.player.isDrawingBow, true);
  assert.equal(run.sim.player.posZ, 0.5); // stationary enforced

  held = false;
  run.advance(50);
  assert.equal(run.shotsFired, 0);
  assert.ok(run.underchargeNotice !== null);

  // Draw for full 20 ticks and release -> spawns real critical 1.8.9 arrow
  held = true;
  clicks = [500];
  for (let i = 0; i < 20; i++) run.advance(50);
  assert.equal(run.sim.player.bowChargeTicks, 20);
  held = false;
  run.advance(50);
  assert.equal(run.shotsFired, 1);
  assert.equal(run.sim.projectiles.length, 1);
  assert.equal(run.sim.projectiles[0].isCritical, true);
  run.dispose();
});

test('fireball cooldown toggle respects BedWars cooldownTicks and mix weapon switching cancels bow draw', () => {
  let clicks: number[] = [];
  let held = false;
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'grid-targets',
      weapon: 'mix',
      fireballCooldownEnabled: true,
    }),
    () => {
      const input: TickInput = { useClicks: clicks, useHeld: held };
      clicks = [];
      return input;
    },
    { random: seededRandom(3), seed: 3 },
  );

  // Start drawing bow then switch to fireball via mix hotbar
  held = true;
  clicks = [10];
  run.advance(50);
  assert.equal(run.sim.player.isDrawingBow, true);
  run.selectWeapon('fireball');
  assert.equal(run.activeWeapon, 'fireball');
  assert.equal(run.sim.player.isDrawingBow, false);

  // Fireball 1 succeeds, immediate Fireball 2 is blocked by cooldown
  held = false;
  clicks = [100];
  run.advance(50);
  assert.equal(run.shotsFired, 1);
  assert.ok(run.sim.getFireballCooldownTicks() > 0);

  clicks = [150];
  run.advance(50);
  assert.equal(run.shotsFired, 1);

  // Wait out remaining cooldown ticks -> next fireball launches
  for (let i = 0; i < 10; i++) run.advance(50);
  assert.equal(run.sim.getFireballCooldownTicks(), 0);
  clicks = [700];
  run.advance(50);
  assert.equal(run.shotsFired, 2);
  run.dispose();
});

test('bridge-runner: all 4 orientations and movement patterns run stably without falling off unprovoked', () => {
  const orientations: BridgeOrientation[] = ['lateral', 'straight', 'diagonal', 'sloped'];
  const patterns: RunnerPattern[] = ['walk', 'sprint', 'sprint-jump', 'ninja-rhythm'];

  for (const bridgeOrientation of orientations) {
    for (const runnerPattern of patterns) {
      const run = new ProjectileAimRun(
        makeConfig({
          mode: 'bridge-runner',
          bridgeOrientation,
          runnerPattern,
          runnerBaiting: runnerPattern === 'sprint',
          minDistance: 14,
          maxDistance: 24,
        }),
        () => ({}),
        { random: seededRandom(19), seed: 19 },
      );

      const layout = run.bridgeLayout!;
      const dummy = run.sim.entities[0];
      const startX = dummy.posX;
      const startZ = dummy.posZ;

      for (let i = 0; i < 120; i++) {
        run.advance(50);
        assert.ok(
          dummy.posY >= layout.voidY,
          `Dummy fell off ${bridgeOrientation} bridge during ${runnerPattern} at tick ${i} (y=${dummy.posY})`,
        );
      }

      const moved = Math.hypot(dummy.posX - startX, dummy.posZ - startZ);
      assert.ok(
        moved > 1.0 || run.runnersEscaped > 0,
        `Dummy did not progress on ${bridgeOrientation} bridge with ${runnerPattern}`,
      );
      run.dispose();
    }
  }
});

test('bridge-runner: fireball splash hitting bridge next to dummy causes real 1.8.9 void knock-off and restores blocks', () => {
  let clicks: number[] = [];
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'bridge-runner',
      weapon: 'fireball',
      bridgeOrientation: 'lateral',
      runnerPattern: 'walk',
      minDistance: 12,
      maxDistance: 12,
      elevationOffset: 0,
      fireballCooldownEnabled: false,
    }),
    () => {
      const input: TickInput = { useClicks: clicks };
      clicks = [];
      return input;
    },
    { random: seededRandom(1), seed: 1 },
  );

  // Let runner walk toward the middle of the bridge
  for (let i = 0; i < 40; i++) run.advance(50);
  const dummy = run.sim.entities[0];
  const layout = run.bridgeLayout!;
  const travelSign = Math.sign(dummy.motionX) || 1;

  // Aim at the lower front face of the bridge 2.5 blocks ahead of the runner (pure splash, below entity box)
  const bridgeTarget = {
    x: dummy.posX + travelSign * 2.5,
    y: 0.35,
    z: 12.15,
  };
  const aim = aimAngles(eyePosition(run.sim.player), bridgeTarget);
  run.sim.player.yaw = run.sim.player.prevYaw = aim.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = aim.pitch;

  clicks = [500];
  let blocksBrokenAtBlast = false;
  for (let i = 0; i < 60 && run.voidKills === 0; i++) {
    run.advance(50);
    if (!blocksBrokenAtBlast) {
      const missing = layout.placedBlocks.some(
        (b) => run.sim.world.getBlock(b.x, b.y, b.z) !== BRIDGE_BLOCK,
      );
      if (missing) blocksBrokenAtBlast = true;
    }
  }

  assert.equal(blocksBrokenAtBlast, true, 'BedWars fireball should destroy placed bridge blocks');
  assert.equal(run.voidKills, 1, 'Explosion knockback should knock runner into void');
  assert.equal(run.kills, 1);
  assert.equal(run.splashKills, 1, 'Bridge-block explosion knock-off should count as splash kill');
  // After respawn, all bridge blocks must be restored
  for (const b of layout.placedBlocks) {
    assert.equal(run.sim.world.getBlock(b.x, b.y, b.z), BRIDGE_BLOCK);
  }
  run.dispose();
});

test('bridge-runner: snowball direct hit applies real 1.8.9 knockback and registers void kill', () => {
  let clicks: number[] = [];
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'bridge-runner',
      weapon: 'snowball',
      bridgeOrientation: 'lateral',
      runnerPattern: 'walk',
      minDistance: 10,
      maxDistance: 10,
      elevationOffset: 0,
    }),
    () => {
      const input: TickInput = { useClicks: clicks };
      clicks = [];
      return input;
    },
    { random: seededRandom(2), seed: 2 },
  );

  // Let runner reach center of the bridge (directly ahead of player at x ≈ 0.5)
  for (let i = 0; i < 45; i++) run.advance(50);
  const dummy = run.sim.entities[0];
  const eye = eyePosition(run.sim.player);
  const approxDist = Math.hypot(dummy.posX - eye.x, dummy.posZ - eye.z);
  const flightTicks = approxDist / 1.45;
  const gravityComp = 0.5 * 0.03 * flightTicks * flightTicks;
  const vx = dummy.posX - dummy.prevPosX;
  const lead = {
    x: dummy.posX + vx * flightTicks,
    y: dummy.posY + 1.0 + gravityComp,
    z: dummy.posZ,
  };
  const aim = aimAngles(eye, lead);
  run.sim.player.yaw = run.sim.player.prevYaw = aim.yaw;
  run.sim.player.pitch = run.sim.player.prevPitch = aim.pitch;

  clicks = [600];
  for (let i = 0; i < 50 && run.voidKills === 0; i++) {
    run.advance(50);
  }

  assert.ok(run.hits >= 1, 'Snowball should hit bridge runner');
  assert.equal(run.voidKills, 1, 'Snowball knockback should push runner off 1-block bridge into void');
  assert.equal(run.directKills, 1);
  run.dispose();
});

test('fireball-deflect: incoming fireball can be deflected back toward enemy with reaction time & return hit', () => {
  let attackClicks: number[] = [];
  let fakePerf = 1000;
  const run = new ProjectileAimRun(
    makeConfig({
      mode: 'fireball-deflect',
      minDistance: 12,
      maxDistance: 12,
      elevationOffset: 0,
      deflectIntervalMs: 1500,
      deflectVariableInterval: false,
    }),
    () => {
      const input: TickInput = { attackClicks };
      attackClicks = [];
      return input;
    },
    { random: seededRandom(5), seed: 5, nowPerf: () => fakePerf },
  );

  // Step until enemy launches a fireball and it enters deflectable reach
  for (let i = 0; i < 40; i++) {
    fakePerf += 50;
    const incoming = run.sim.projectiles.find(
      (p) => p.type === 'fireball' && p.owner !== run.sim.player,
    );
    if (incoming) {
      const dist = Math.hypot(
        incoming.posX - run.sim.player.posX,
        incoming.posY - (run.sim.player.posY + run.sim.player.eyeHeight),
        incoming.posZ - run.sim.player.posZ,
      );
      if (dist <= 3.6) {
        attackClicks = [fakePerf];
      }
    }
    run.advance(50);
    if (run.returnHits > 0) break;
  }

  assert.equal(run.deflectedCount, 1, 'Player should deflect incoming fireball via attack');
  assert.ok(run.avgReturnAccuracyPercent !== null && run.avgReturnAccuracyPercent > 80);
  assert.equal(run.returnHits, 1, 'Deflected fireball should travel back and hit enemy dummy/zone');
  assert.ok(run.avgTimeToHitMs !== null && run.avgTimeToHitMs >= 0);
  assert.equal(run.avgHitDistanceBlocks, Math.round(run.hitSamples[0].distanceBlocks * 10) / 10);

  const summary = run.buildSummary(new Date().toISOString(), false);
  assert.equal(summary.deflectedCount, 1);
  assert.equal(summary.deflectRatePercent, 100);
  const bot = run.sim.entities[0];
  const spawn = run.deflectArena!.enemyPos;
  assert.ok(bot.motionZ > 0);
  for (let i = 0; i < 20; i++) run.advance(50);
  assert.deepEqual([bot.posX, bot.posY, bot.posZ], [spawn.x, spawn.y, spawn.z]);
  assert.equal(run.returnHits, 1);
  // Also cover a splash-only fall without a scheduled direct-hit reset.
  bot.posY = run.deflectArena!.voidY - 1;
  bot.motionZ = 1;
  bot.hurtResistantTime = 15;
  run.advance(50);
  assert.deepEqual([bot.prevPosX, bot.prevPosY, bot.prevPosZ], [spawn.x, spawn.y, spawn.z]);
  assert.deepEqual([bot.motionX, bot.motionY, bot.motionZ, bot.hurtResistantTime, bot.fallDistance], [0,0,0,0,0]);
  assert.ok(bot.onGround && run.sim.world.getBlock(0, 0, 12));
  for (let i = 0; i < 11; i++) run.advance(50);
  assert.equal(run.incomingFireballs, 1);
  run.advance(50);
  assert.equal(run.incomingFireballs, 2);
  assert.equal(run.returnHits, 1);
  run.dispose();
});

test('TargetBoxMeshes syncs, updates, removes and disposes target box meshes cleanly', () => {
  const meshes = new TargetBoxMeshes();
  const boxA = new AxisAlignedBB(0, 1, 10, 1, 2, 11);
  const boxB = new AxisAlignedBB(2, 1, 10, 3, 2, 11);

  meshes.sync([
    { id: 'a', box: boxA, color: 0xe85d24 },
    { id: 'b', box: boxB, wireframeOnly: true },
  ]);
  assert.equal(meshes.group.children.length, 2);

  meshes.sync([{ id: 'a', box: boxA }]);
  assert.equal(meshes.group.children.length, 1);

  meshes.dispose();
  assert.equal(meshes.group.children.length, 0);
});

test('endless projectile-aim run continues past 60s, tags endless: true, and does not save 0-attempt runs', () => {
  const run = new ProjectileAimRun(
    makeConfig({ mode: 'grid-targets', goalType: 'endless' }),
    () => ({}),
    { random: seededRandom(9), seed: 9 },
  );
  for (let i = 0; i < 1300; i++) run.advance(50);
  assert.equal(run.done, false);
  assert.ok(run.elapsedMs >= 65_000);
  const emptySummary = run.buildSummary(new Date().toISOString(), true);
  assert.equal(emptySummary.savedSession, null);
  run.dispose();
});
