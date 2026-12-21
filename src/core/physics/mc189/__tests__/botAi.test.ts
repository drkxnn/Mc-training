import assert from 'node:assert/strict';
import test from 'node:test';
import { attackEntity, createBridgePlatform, createFlatArena, LivingEntityState, Mc189Simulation, smartBotSkills, smartProfile, VoxelWorld } from '..';

function arena(z = 6, world: VoxelWorld = createFlatArena(18), reach = 3) {
  const bot = new LivingEntityState(.5, 1, .5, true);
  const player = new LivingEntityState(.5, 1, z, true);
  const sim = new Mc189Simulation({ player, entities: [bot], world, smartBotAi: true,
    profile: { entityReachSurvival: reach } });
  return { sim, bot, ai: sim.botAi! };
}

test('sprint hit, delayed W-tap for 2–4 ticks, STOP then START and a second real sprint hit', () => {
  const { sim, bot, ai } = arena();
  for (let i = 0; i < 30; i++) {
    sim.stepTick();
    const hit = ai.attack(sim, bot);
    if (!hit) continue;
    assert.ok(hit.sprintBonus && bot.lastSprinting && !bot.serverSprintState);
    let delay = 0, released = 0;
    for (let t = 1; t <= 6; t++) {
      sim.stepTick();
      if (bot.previousForward === 0) {
        if (!released) delay = t;
        released++;
        assert.ok(!bot.isSprinting && !bot.lastSprinting && !bot.serverSprintState);
      } else if (released) break;
      assert.equal(ai.attack(sim, bot), undefined);
    }
    assert.ok(delay === 1 || delay === 2);
    assert.ok(released >= 2 && released <= 4);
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
  const { sim, bot, ai } = arena(1.9);
  assert.ok(ai.attack(sim, bot));
  sim.stepTick();
  assert.equal(bot.previousForward, -1);
  assert.equal(bot.serverSprintState, false);
  sim.stepTick();
  sim.stepTick();
  assert.ok(bot.previousForward >= 0);
});

test('looking away and off-axis misses cannot damage the player', () => {
  const { sim, bot, ai } = arena(3);
  bot.yaw = 180;
  assert.equal(ai.attack(sim, bot), undefined);
  assert.equal(sim.player.damageTaken, 0);
  assert.equal(bot.swingProgress ?? 0, 0);
  bot.yaw = 15;
  assert.equal(ai.attack(sim, bot), undefined);
  assert.equal(bot.leftClickCounter, 10);
  assert.ok(bot.swingProgress);
  bot.yaw = 0;
  for (let i = 1; i < 10; i++) {
    sim.stepTick();
    assert.equal(ai.attack(sim, bot), undefined);
    assert.equal(bot.leftClickCounter, 10 - i);
  }
  assert.equal(sim.player.damageTaken, 0);
  sim.stepTick();
  assert.equal(bot.leftClickCounter, 0);
});

test('each skill accelerates through a reverse turn and respects yaw and pitch limits', () => {
  for (const smartBotSkill of smartBotSkills) {
    const bot = new LivingEntityState(.5, 1, .5, true);
    bot.pitch = -85;
    const sim = new Mc189Simulation({ world: createFlatArena(18), player: new LivingEntityState(.5, 1, -2, true),
      entities: [bot], smartBotAi: true, smartBotSkill });
    for (let i = 0; i < 35; i++) {
      sim.stepTick();
      assert.ok(Math.abs(bot.yaw - bot.prevYaw) < smartProfile.turnDegrees);
      assert.ok(Math.abs(bot.pitch - bot.prevPitch) < smartProfile.turnDegrees);
      if (!i) assert.ok(Math.abs(bot.yaw) < smartProfile.turnDegrees / 2);
      assert.ok(Math.abs(bot.bodyYaw! - bot.yaw) <= 75);
    }
    assert.ok(Math.abs(bot.yaw) > 90);
  }
});

test('counter-strafes last at least ten ticks even against rapid changes of direction', () => {
  const { sim, ai, bot } = arena(3.3);
  let side = 0, since = 0, changes = 0;
  for (let tick = 0; tick < 160; tick++) {
    sim.tickCount = tick;
    sim.player.prevPosX = sim.player.posX + (tick % 2 ? .2 : -.2);
    const input = ai.input(sim, bot);
    const next = input.moveStrafe!;
    assert.ok([-1, 0, 1].includes(next));
    if (side !== next) {
      if (changes++) assert.ok(tick - since >= 10);
      side = next;
      since = tick;
    }
  }
  assert.ok(changes > 3);
});

test('a single attack animates for six ticks then returns to rest', () => {
  const { sim, bot, ai } = arena(3);
  assert.ok(ai.attack(sim, bot));
  for (let i = 1; i <= 6; i++) {
    assert.equal(bot.prevSwingProgress, (i - 1) / 6);
    assert.equal(bot.swingProgress, (i % 6) / 6);
    sim.stepTick();
  }
  assert.equal(bot.prevSwingProgress, 0);
  assert.equal(bot.swingProgress, 0);
});

test('direct bot attacks respect entity occlusion even for player-like opponents', () => {
  const { sim, bot } = arena(3);
  bot.isPlayer = true;
  sim.entities.push(new LivingEntityState(.5, 1, 1.5, true));
  assert.equal(attackEntity(bot, sim.player, sim.world).type, 'attackMiss');
  assert.equal(sim.player.damageTaken, 0);
  sim.entities.pop();
  bot.yaw = 180;
  assert.equal(attackEntity(bot, sim.player, sim.world).type, 'attackMiss');
  assert.equal(sim.player.damageTaken, 0);
});

test('strafe and jump observations take 3–5 ticks to reach the aim controller', () => {
  for (const [level, skill] of smartBotSkills.entries()) {
    function setup() {
      const bot = new LivingEntityState(.5, 1, .5, true);
      const sim = new Mc189Simulation({ player: new LivingEntityState(.5, 1, 3, true),
        world: createFlatArena(8), entities: [bot], smartBotAi: true, smartBotSkill: skill });
      return { sim, bot };
    }
    const a = setup(), b = setup();
    for (let i = 0; i < 6; i++) { a.sim.stepTick(); b.sim.stepTick(); }
    const delay = 5 - level;
    for (let i = 0; i <= delay; i++) {
      a.sim.stepTick({ jump: i === 0, moveStrafe: 1 });
      b.sim.stepTick();
      if (i < delay) {
        assert.equal(a.bot.yaw, b.bot.yaw);
        assert.equal(a.bot.pitch, b.bot.pitch);
      } else {
        assert.notEqual(a.bot.yaw, b.bot.yaw);
        assert.notEqual(a.bot.pitch, b.bot.pitch);
      }
    }
  }
});

test('the live ray starts at the sneaking eye height and respects the expanded player box', () => {
  const { sim, bot, ai } = arena(3);
  sim.player.posY = .67;
  assert.equal(ai.attack(sim, bot), undefined);
  const crouched = arena(3);
  crouched.sim.player.posY = .67;
  crouched.bot.isSneaking = true;
  assert.ok(crouched.ai.attack(crouched.sim, crouched.bot));
});

test('damage tint lasts ten ticks including the hit tick, independently of immunity', () => {
  const bot = new LivingEntityState(.5, 1, 3, true);
  const sim = new Mc189Simulation({ world: createFlatArena(18), player: new LivingEntityState(.5, 1, .5, true),
    entities: [bot] });
  for (let tick = 0; tick <= 10; tick++) {
    sim.stepTick({ attackClicks: tick === 0 ? 1 : 0 });
    assert.equal(bot.hurtTime, 10 - tick);
  }
  assert.ok(bot.hurtResistantTime > 0);
});
