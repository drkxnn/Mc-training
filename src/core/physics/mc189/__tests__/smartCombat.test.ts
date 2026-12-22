import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFlatArena, getMouseOver, LivingEntityState, Mc189Simulation, onUpdateWalkingPlayer, smartBotSkills,
  smartProfile, stepLivingMovement, type MovementInput, type SmartBotSkill,
} from '..';

function duel(level: SmartBotSkill, seed = 41, distance = 2.8, botActive?: () => boolean) {
  const player = new LivingEntityState(.5, 1, .5 + distance, true);
  const bot = new LivingEntityState(.5, 1, .5, true);
  bot.heldItem = 'sword';
  const sim = new Mc189Simulation({ world: createFlatArena(9), entities: [bot], player, seed,
    smartBotSkill: level, botActive, profile: { entityReachSurvival: 6 } });
  return { player, bot, sim, ai: sim.botAi! };
}

test('default melee AI is advanced and legacy skills serialize as canonical identities', () => {
  assert.deepEqual(smartBotSkills, ['beginner', 'casual', 'advanced', 'sweat', 'pro']);
  for (const [skill, expected] of [[undefined, 'advanced'], ['hard', 'advanced'], ['medium', 'casual']] as const) {
    const bot = new LivingEntityState(.5, 1, .5, true);
    bot.heldItem = 'sword';
    const sim = new Mc189Simulation({ world: createFlatArena(10), player: new LivingEntityState(.5, 1, 8, true),
      entities: [bot], smartBotSkill: skill });
    assert.equal(sim.botAi!.status(bot).level, expected);
    sim.stepTick();
    assert.ok(bot.isSprinting && !bot.onGround);
  }
  assert.equal(new Mc189Simulation({ smartBotAi: false }).botAi, undefined);
});

test('spacing has separate entry and exit distances and clicks wind up only at close range', () => {
  const { player, bot, ai, sim } = duel('advanced');
  function observe(distance: number) {
    player.posZ = player.prevPosZ = bot.posZ + distance;
    for (let t = 0; t < 7; t++) {
      sim.tickCount++;
      ai.input(sim, bot);
    }
    return ai.status(bot);
  }
  assert.equal(observe(4).burst, 0);
  assert.equal(observe(3.2).mode, 'APPROACH');
  assert.equal(observe(2.9).mode, 'SPACING_TRADE');
  assert.equal(observe(3.2).mode, 'SPACING_TRADE');
  assert.ok(ai.status(bot).burst > 0);
  assert.equal(observe(3.5).mode, 'APPROACH');
  assert.equal(observe(4).burst, 0);
});

test('combo escape translates all four reactions into legal controls and delays hitselect for 2–4 ticks', () => {
  const reactions = new Set<string>();
  for (let seed = 1; seed <= 32; seed++) {
    const { bot, ai, sim } = duel('advanced', seed);
    ai.tookHit(bot, 1);
    bot.pendingKnockback = true;
    sim.tickCount = 12;
    ai.tookHit(bot, sim.tickCount);
    const input = ai.input(sim, bot);
    const { escape, pauseUntil } = ai.status(bot);
    reactions.add(escape);
    assert.ok(input.moveForward! <= 0 && !input.sprint);
    assert.equal(input.jump, escape === 'jump');
    if (escape === 'back') assert.equal(input.moveForward, -1);
    if (escape === 'strafe') assert.equal(Math.abs(input.moveStrafe!), 1);
    if (escape === 'hitselect') {
      assert.ok(pauseUntil - sim.tickCount >= 2 && pauseUntil - sim.tickCount <= 4);
      for (; sim.tickCount < pauseUntil; sim.tickCount++) assert.equal(ai.attack(sim, bot), undefined);
      assert.ok(ai.attack(sim, bot));
    }
  }
  assert.deepEqual(reactions, new Set(['jump', 'hitselect', 'strafe', 'back']));
});

test('switching from a sword block to scripted navigation releases the guard and item slowdown', () => {
  let active = true;
  const { bot, sim, ai } = duel('pro', 1, 2.2, () => active);
  assert.ok(ai.attack(sim, bot));
  sim.stepTick();
  assert.ok(bot.isBlocking && bot.isUsingItem);
  active = false;
  sim.stepTick();
  assert.ok(!bot.isBlocking && !bot.isUsingItem);
});

for (const level of smartBotSkills) {
  test(level + ' uses only legal input for sprint jumps, ground approach and stable spacing', () => {
    const { sim, bot, ai } = duel(level, 370);
    sim.world.fillBox({ x: -7, y: 0, z: 8 }, { x: 7, y: 0, z: 48 });
    sim.player.posZ = sim.player.prevPosZ = 38;
    const clone = new LivingEntityState(.5, 1, .5, true);
    let controls: MovementInput = {};
    let jumped = false, traded = false;
    const read = ai.input.bind(ai);
    ai.input = (arena, actor) => {
      const prior = [actor.posX, actor.posY, actor.posZ, actor.motionX, actor.motionY, actor.motionZ, actor.yaw, actor.pitch];
      controls = read(arena, actor);
      assert.deepEqual([actor.posX, actor.posY, actor.posZ, actor.motionX, actor.motionY, actor.motionZ, actor.yaw, actor.pitch], prior);
      assert.ok([-1, 0, 1].includes(controls.moveForward!) && [-1, 0, 1].includes(controls.moveStrafe!));
      if (controls.jump) {
        assert.ok(actor.onGround && controls.sprint && Math.hypot(actor.posX - .5, actor.posZ - 38) > 4.8);
        jumped = true;
      }
      return controls;
    };
    for (let i = 0; i < 215; i++) {
      sim.stepTick();
      stepLivingMovement(clone, controls, sim.world, sim.profile);
      onUpdateWalkingPlayer(clone);
      for (const key of ['posX', 'posY', 'posZ', 'motionX', 'motionY', 'motionZ', 'onGround'] as const)
        assert.equal(bot[key], clone[key], key + ' tick ' + i);
      if (ai.status(bot).mode === 'SPACING_TRADE') traded = true;
    }
    const distance = Math.hypot(bot.posX - .5, bot.posZ - 38);
    assert.ok(jumped && traded && bot.onGround && distance > 2.5 && distance < 3.2, String(distance));
    const near = duel(level, 1, 4.75);
    near.sim.stepTick();
    assert.ok(near.bot.isSprinting && near.bot.onGround);
  });

  test(level + ' pauses outside reach, cannot hit through a wall or actor and respects the 3.0 survival ray', () => {
    const { player, bot, sim, ai } = duel(level, 41, 5);
    assert.equal(ai.attack(sim, bot), undefined);
    assert.equal(ai.status(bot).burst, 0);
    player.posZ = 3.91;
    assert.equal(ai.attack(sim, bot), undefined);
    assert.equal(bot.swingProgress ?? 0, 0);
    player.posZ = 3.89;
    sim.world.setBlock(0, 2, 2);
    assert.equal(ai.attack(sim, bot), undefined);
    sim.world.removeBlock(0, 2, 2);
    sim.entities.push(new LivingEntityState(.5, 1, 1.5, true));
    assert.equal(ai.attack(sim, bot), undefined);
    assert.equal(player.damageTaken, 0);
    sim.entities.pop();
    const ray = getMouseOver(sim.world, bot, [player], false, sim.profile);
    assert.ok(ray.type === 'ENTITY' && ray.entity === player);
    const hit = ai.attack(sim, bot);
    assert.ok(hit && hit.hitDistance <= 3 && Math.abs(hit.hitDistance - 2.99) < 1e-5);
    assert.equal(ai.status(bot).mode, 'COMBO_HOLD');
  });

  test(level + ' leaves a combo after two confirmed incoming hits, ignoring immune clicks', () => {
    const bot = new LivingEntityState(.5, 1, 3.2, true);
    bot.heldItem = 'sword';
    bot.yaw = bot.prevYaw = 180;
    // Isolate the decision from separation while retaining normal ray, damage and i-frames.
    const sim = new Mc189Simulation({ world: createFlatArena(8), player: new LivingEntityState(.5, 1, .5, true),
      entities: [bot], smartBotAi: { ...smartProfile, jumpResetChance: 0 }, smartBotSkill: level,
      botSpeed: () => 0, profile: { knockbackHorizontal: 0, knockbackVertical: 0 } });
    const ai = sim.botAi!;
    const read = ai.input.bind(ai);
    let forward = 1;
    ai.input = (...args) => {
      const movement = read(...args);
      forward = movement.moveForward!;
      return movement;
    };
    for (let t = 1; t <= 10; t++) {
      sim.stepTick({ attackClicks: 1 });
      assert.equal(ai.status(bot).incoming, 1);
      assert.notEqual(ai.status(bot).mode, 'COMBO_ESCAPE');
    }
    sim.stepTick({ attackClicks: 1 });
    const info = ai.status(bot);
    assert.equal(info.mode, 'COMBO_ESCAPE');
    assert.equal(info.incoming, 2);
    assert.ok(forward <= 0);
    assert.ok(info.escapeUntil - sim.tickCount >= 2 && info.escapeUntil - sim.tickCount <= 4);
    while (sim.tickCount < info.escapeUntil) {
      if (info.escape === 'hitselect') assert.equal(ai.attack(sim, bot), undefined);
      sim.stepTick();
    }
    assert.notEqual(ai.status(bot).mode, 'COMBO_ESCAPE');
  });

  test(level + ' blocks only with a sword and only for one to three ticks after a landed hit', () => {
    const guard = level !== 'beginner' && level !== 'casual';
    let blocks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { sim, bot, ai } = duel(level, seed, 2.2);
      assert.ok(ai.attack(sim, bot));
      let duration = 0;
      for (let tick = 1; tick <= 4; tick++) {
        sim.stepTick();
        if (!bot.isBlocking) continue;
        duration++;
        assert.ok(guard && tick === duration && bot.isUsingItem && !bot.isSprinting);
        assert.ok(Math.abs(bot.previousForward) <= Math.fround(.2));
        assert.equal(ai.attack(sim, bot), undefined);
      }
      assert.ok(duration <= 3 && !bot.isBlocking && !bot.isUsingItem);
      if (duration) blocks++;
    }
    assert.equal(blocks > 0, guard);
    const other = duel(level);
    other.bot.heldItem = 'kb_stick';
    assert.ok(other.ai.attack(other.sim, other.bot));
    other.sim.stepTick();
    assert.equal(other.bot.isBlocking, false);
  });
}
