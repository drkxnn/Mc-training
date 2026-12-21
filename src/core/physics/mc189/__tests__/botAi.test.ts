import assert from 'node:assert/strict';
import test from 'node:test';
import { createBridgePlatform, createFlatArena, LivingEntityState, Mc189Simulation, smartBotSkills, smartProfile, VoxelWorld } from '..';

function arena(z = 6, world: VoxelWorld = createFlatArena(18), reach = 3) {
  const bot = new LivingEntityState(.5, 1, .5, true);
  const player = new LivingEntityState(.5, 1, z, true);
  const sim = new Mc189Simulation({ player, entities: [bot], world, smartBotAi: true,
    profile: { entityReachSurvival: reach } });
  return { sim, bot, ai: sim.botAi! };
}

test('sprint attack, two released movement ticks, STOP then START and a second real sprint hit', () => {
  const { sim, bot, ai } = arena();
  for (let i = 0; i < 30; i++) {
    sim.stepTick();
    const hit = ai.attack(sim, bot);
    if (!hit) continue;
    assert.ok(hit.sprintBonus && bot.lastSprinting && !bot.serverSprintState);
    for (let t = 0; t < 2; t++) {
      sim.stepTick();
      assert.equal(bot.previousForward, 0);
      assert.ok(!bot.isSprinting && !bot.lastSprinting && !bot.serverSprintState);
      assert.equal(ai.attack(sim, bot), undefined);
    }
    sim.stepTick();
    assert.equal(bot.previousForward, 1);
    assert.ok(bot.lastSprinting && bot.serverSprintState);
    for (let n = 0; n < 50; n++) {
      sim.stepTick();
      const next = ai.attack(sim, bot);
      if (next) {
        assert.ok(next.sprintBonus && next.hitDistance <= 3);
        return;
      }
    }
    assert.fail('second hit missing');
  }
  assert.fail('no sprint hit');
});

test('survival ray remains capped at three even with extended profile, respects occlusion', () => {
  const { sim, ai, bot } = arena(3.96, createFlatArena(5), 6);
  assert.equal(ai.attack(sim, bot), undefined);
  sim.world.setBlock(0, 2, 2);
  sim.stepTick();
  assert.equal(ai.attack(sim, bot), undefined);
  sim.world.removeBlock(0,2,2);
  const hit = ai.attack(sim, bot);
  assert.ok(hit && hit.hitDistance <= 3 && hit.hitDistance > 2.9);
  assert.equal(ai.attack(sim, bot), undefined);
});

test('legal sprint envelope on a single lane and diagonal approach, no lateral falls', () => {
  for (const world of [createBridgePlatform(1, 80), createFlatArena(65)]) {
    const { sim, bot } = arena(60, world);
    let peak = 0;
    for (let tick = 0; tick < 300; tick++) {
      sim.stepTick();
      const speed = Math.hypot(bot.posX-bot.prevPosX, bot.posZ-bot.prevPosZ);
      peak = Math.max(speed, peak);
      assert.ok(speed <= .2874, String(speed));
      assert.ok(bot.onGround);
    }
    assert.ok(peak > .28 && bot.posZ > 56);
    const distance = Math.hypot(bot.posX-.5, bot.posZ-60);
    assert.ok(distance >= 2.6 && distance <= 3.1, String(distance));
  }
});

test('bounded aim, no instantaneous reverse hit, jump reset consumes pending knockback', () => {
  const { sim, bot, ai } = arena(-2);
  sim.stepTick();
  assert.ok(Math.abs(bot.yaw) <= smartProfile.turnDegrees);
  assert.equal(ai.attack(sim, bot), undefined);
  const target = new LivingEntityState(.5,1,2,true);
  const duel = new Mc189Simulation({ world: createFlatArena(6), player: new LivingEntityState(.5,1,.5,true),
    entities: [target], smartBotAi: { ...smartProfile, jumpResetChance: 1 } });
  let reset = false;
  duel.subscribe(e => { if (e.type === 'jumpResetTriggered' && e.entity === target) reset = true; });
  duel.stepTick({ attackClicks: 1 });
  assert.ok(reset);
});

test('all skills fight on one-block bridges without lateral falls, overspeed or reach extensions', () => {
  for (const smartBotSkill of smartBotSkills) {
    const bot = new LivingEntityState(.8, 1, .5, true);
    const player = new LivingEntityState(.35, 1, 6, true);
    const sim = new Mc189Simulation({ world: createBridgePlatform(1, 80), player,
      entities: [bot], smartBotAi: true, smartBotSkill, profile: { entityReachSurvival: 6 } });
    let hits = 0;
    for (let t = 0; t < 100; t++) {
      sim.stepTick();
      assert.ok(bot.onGround && bot.posX > 0 && bot.posX < 1, smartBotSkill);
      assert.ok(Math.hypot(bot.posX-bot.prevPosX, bot.posZ-bot.prevPosZ) <= .2874);
      const sprinting = bot.serverSprintState;
      const hit = sim.botAi!.attack(sim, bot);
      if (hit) {
        hits++;
        assert.ok(hit.hitDistance <= 3);
        assert.equal(hit.sprintBonus, sprinting);
      }
    }
    assert.ok(hits >= 2, smartBotSkill);
  }
});

test('a point-blank hit starts a short S-tap and releases sprint', () => {
  const { sim, bot, ai } = arena(2.4);
  assert.ok(ai.attack(sim, bot));
  sim.stepTick();
  assert.equal(bot.previousForward, -1);
  assert.equal(bot.serverSprintState, false);
  sim.stepTick();
  sim.stepTick();
  assert.ok(bot.previousForward >= 0);
});
