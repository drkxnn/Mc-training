import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBridgePlatform, createFlatArena, getInterpolatedPose, LivingEntityState, Mc189Simulation,
  skillProfiles, smartBotSkills, smartProfile, TickRecorder, wrapAngleTo180,
} from '..';

test('yaw crosses both seams by the short arc in physics, steering and animated head/body poses', () => {
  for (const [from, to, mid] of [[179, -179, 180], [-179, 179, -180], [359, 1, 360], [1, 359, 0]]) {
    const bot = new LivingEntityState(.5, 1, .5, true);
    bot.prevYaw = from;
    bot.yaw = to;
    assert.equal(getInterpolatedPose(bot, .5).yaw, mid);
    assert.equal(getInterpolatedPose(bot, 1).yaw, to);
    bot.yaw = from;
    const rad = to * Math.PI / 180;
    const player = new LivingEntityState(.5 - Math.sin(rad) * 4, 1, .5 + Math.cos(rad) * 4, true);
    const sim = new Mc189Simulation({ player, entities: [bot], smartBotSkill: 'pro', world: createFlatArena(8) });
    for (let t = 0; t < 5; t++) {
      sim.stepTick();
      assert.ok(Math.abs(bot.yaw - bot.prevYaw) < 3);
      assert.ok(Math.abs(wrapAngleTo180(bot.headYaw! - bot.bodyYaw!)) <= 75);
    }
    assert.ok(Math.abs(wrapAngleTo180(bot.yaw - to)) < 1);
  }
});

test('one and two wide bridges remain stable for 400 ticks per skill and seed without opposing knockback', () => {
  for (const width of [1, 2]) for (const smartBotSkill of smartBotSkills) {
    for (let seed = 1; seed <= 12; seed++) {
      const bot = new LivingEntityState(.21 + seed / 25, 1, 1.5, true);
      const player = new LivingEntityState(.5, 1, 8.5, true);
      const sim = new Mc189Simulation({ smartBotSkill, world: createBridgePlatform(width, 32),
        player, entities: [bot], seed });
      let previous = 0, flips = 0;
      for (let t = 0; t < 400; t++) {
        player.posZ = player.prevPosZ = 8.5 + Math.sin(t * .037) * 5;
        player.posX = player.prevPosX = width / 2 + Math.sin(t * .084 + seed) * width * .46;
        sim.stepTick();
        assert.equal(bot.posY, 1, smartBotSkill + ' at tick ' + t);
        const dir = Math.abs(bot.motionX) < .01 ? 0 : Math.sign(bot.motionX);
        if (previous * dir < 0) flips++;
        previous = dir;
      }
      assert.ok(flips < 10, 'excessive lateral reversals ' + flips);
    }
  }
});

test('faster observations and more successful trades with skill, bounded turning, resets and survival rays', () => {
  let prevHits = 0, prevDelay = Infinity, prevChance = 0;
  for (const smartBotSkill of smartBotSkills) {
    const profile = skillProfiles[smartBotSkill];
    const chance = smartProfile.jumpResetChance * profile.jumpScale;
    assert.ok(chance > prevChance && chance < 1);
    assert.ok(profile.reaction < prevDelay && profile.reaction >= 2 && profile.cps <= 12);
    let hits = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const bot = new LivingEntityState(.5, 1, .5, true);
      bot.heldItem = 'sword';
      bot.yaw = bot.prevYaw = 90;
      const player = new LivingEntityState(.5, 1, 3.2, true);
      const sim = new Mc189Simulation({ player, entities: [bot], world: createFlatArena(28), smartBotSkill, seed });
      for (let i = 1; i <= 180; i++) {
        sim.stepTick({ moveStrafe: Math.floor(i / 14) % 2 ? -1 : 1, moveForward: i % 30 < 15 ? -.4 : 0 });
        assert.ok(Math.abs(wrapAngleTo180(bot.yaw - bot.prevYaw)) <= smartProfile.turnDegrees);
        const hit = sim.botAi!.attack(sim, bot);
        if (hit) {
          assert.ok(hit.hitDistance <= 3);
          hits++;
        }
      }
    }
    assert.ok(hits > prevHits, smartBotSkill + ' landed ' + hits);
    prevHits = hits;
    prevDelay = profile.reaction;
    prevChance = chance;
  }
});

test('late counter-hit updates both replay buffers on the same tick, even before a reset', () => {
  const bot = new LivingEntityState(.5, 1, .5, true);
  const player = new LivingEntityState(.5, 1, 2.7, true);
  bot.heldItem = 'sword';
  const sim = new Mc189Simulation({ player, entities: [bot], world: createFlatArena(8), smartBotSkill: 'pro', seed: 1 });
  const recorder = new TickRecorder({ fullRun: true });
  recorder.attach(sim);
  sim.stepTick();
  assert.ok(sim.botAi!.attack(sim, bot));
  for (const frame of [recorder.captureClip()!.frames[0], recorder.captureFullRun()!.frames[0]]) {
    assert.equal(frame.player.hurtTime, 10);
    assert.equal(frame.events.filter(e => e.kind === 'playerHurt').length, 1);
    assert.equal(frame.entities[0].animation?.swingProgress, 1 / 6);
  }
  sim.stepTick();
  const next = recorder.captureFullRun()!.frames[1];
  assert.ok(!next.events.some(e => e.kind === 'playerHurt'));
  assert.equal(next.entities[0].isBlocking, bot.isBlocking);
  bot.heldItem = 'pickaxe';
  sim.stepTick();
  const tool = recorder.captureFullRun()!.frames[2].entities[0];
  assert.equal(tool.isBlocking, false);
  assert.equal(tool.animation?.heldItem, 'pickaxe');
  recorder.dispose();
});
