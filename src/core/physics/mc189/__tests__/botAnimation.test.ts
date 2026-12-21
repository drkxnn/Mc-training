import assert from 'node:assert/strict';
import test from 'node:test';
import { attackEntity, createFlatArena, LivingEntityState, Mc189Simulation, TickRecorder } from '..';

test('ordinary bots track the player, walk, settle and swing for six recorded ticks', () => {
  const bot = new LivingEntityState(.5, 1, .5, true);
  const player = new LivingEntityState(2.9, 1, .5, true);
  const sim = new Mc189Simulation({ world: createFlatArena(12), player, entities: [bot], smartBotAi: false });
  bot.motionZ = .15;
  bot.bodyYaw = 170;
  sim.stepTick();
  assert.ok(bot.yaw < 0 && bot.yaw > -90 && bot.pitch > 0);
  assert.ok(bot.limbSwing! > 0);
  for (let i = 0; i < 20; i++) {
    assert.ok(Math.abs(bot.yaw - bot.bodyYaw!) <= 75);
    sim.stepTick();
  }
  assert.equal(bot.limbSwingAmount, 0);
  const recorder = new TickRecorder();
  recorder.attach(sim);
  sim.stepTick();
  assert.equal(attackEntity(bot, player, sim.world).type, 'attackHit');
  for (let i = 1; i <= 6; i++) {
    const pose = recorder.captureClip()!.frames.at(-1)!.entities[0];
    assert.equal(pose.animation!.prevSwingProgress, (i - 1) / 6);
    assert.equal(pose.animation!.swingProgress, (i % 6) / 6);
    sim.stepTick();
  }
  assert.equal(bot.prevSwingProgress, 0);
  recorder.dispose();
});

test('a scripted shooter keeps its firing ray while the rig tracks and replays its throw', () => {
  const bot = new LivingEntityState(.5, 1, .5, true);
  const player = new LivingEntityState(4, 1, 4, true);
  const sim = new Mc189Simulation({ world: createFlatArena(12), player, entities: [bot],
    entityInput: () => ({ yaw: -90, sneak: true }), fireballProfile: { cooldownTicks: 10 } });
  const recorder = new TickRecorder();
  recorder.attach(sim);
  sim.stepTick();
  assert.equal(bot.yaw, -90);
  assert.ok(bot.headYaw! < 0 && bot.headYaw! > -45);
  assert.ok(sim.launchFireball(bot));
  const pose = recorder.captureClip()!.frames[0].entities[0];
  assert.equal(pose.yaw, bot.headYaw);
  assert.equal(pose.animation!.sneakAmount, 1);
  assert.equal(pose.animation!.heldItem, 'fireball');
  assert.equal(pose.animation!.swingProgress, 1 / 6);
  for (let i = 0; i < 6; i++) sim.stepTick();
  assert.equal(sim.launchFireball(bot), null);
  assert.equal(bot.swingProgress, 0);
  recorder.dispose();
});
