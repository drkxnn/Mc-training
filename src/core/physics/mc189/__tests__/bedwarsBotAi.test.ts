import test from 'node:test';
import assert from 'node:assert/strict';
import { ENDSTONE, smartBotSkills, stepLivingMovement, WOOD_PLANKS, type SmartBotSkill } from '..';
import {
  BedwarsMatch, buy, defenseCells, EAT_TICKS, findBedwarsPath, inReach, RESOURCES, teamWool, type BedwarsBotState,
} from '../bedwars';
import { BedwarsNavigator, placeFromInventory } from '../bedwars/bedwarsNavigation';

function simulate(skill: SmartBotSkill) {
  const match = new BedwarsMatch({ skill, seed: 42 });
  const ai = match.macro!, red = match.sides.red, bot = red.actor;
  const states = new Set<BedwarsBotState>();
  const places: string[] = [];
  let firstBuild = 0, lastBridge = 0;
  match.world.subscribe((p, block) => {
    if (!block) return;
    assert.equal(block.kind, 'wool');
    assert.ok(red.inventory.wool > 0);
    assert.ok(match.world.isPlaced(p.x, p.y, p.z));
    assert.ok(match.world.canPlace!(p));
    assert.ok(Math.hypot(p.x + .5 - bot.posX, p.y + .5 - bot.posY - bot.eyeHeight, p.z + .5 - bot.posZ) < 5);
    places.push([match.tickCount, p.x, p.y, p.z].join(' '));
    if (p.y === 0) {
      firstBuild ||= match.tickCount;
      lastBridge = match.tickCount;
    }
  });
  for (let t = 0; t < 1100 && !match.winner; t++) {
    const { posX, posY, posZ } = bot;
    const wasNear = inReach(match.map, red, 'shop');
    const spent = red.stats.spent.iron;
    match.stepTick();
    states.add(ai.state);
    assert.ok(Math.hypot(bot.posX - posX, bot.posY - posY, bot.posZ - posZ) < .85, 'illegal jump at ' + t);
    if (red.stats.spent.iron > spent) assert.ok(wasNear);
    for (const resource of RESOURCES) {
      assert.equal(red.inventory.resources[resource],
        red.stats.collected[resource] + red.stats.looted[resource] - red.stats.spent[resource]);
    }
    if (t < 79) assert.equal(red.stats.spent.iron, 0);
  }
  assert.equal(match.botAi!.status(bot).level, skill);
  for (const state of ['GATHER_GEN', 'BUY_SHOP', 'DEFEND_BED', 'BRIDGE_AND_NAVIGATE', 'ATTACK_OPPONENT_BED', 'COMBAT'] as const) {
    assert.ok(states.has(state), skill + ' ' + state);
  }
  assert.equal(red.inventory.wool + places.length, 32);
  assert.equal(ai.stats.defense, 8);
  assert.equal(ai.stats.bridge, 14);
  assert.ok(red.stats.collected.iron >= 8 && red.stats.spent.iron >= 8);
  assert.ok(ai.stats.purchases >= 2 && ai.stats.hits > 0);
  assert.ok(red.stats.bedBreakTick && red.stats.bedBreakTick < match.tickCount);
  assert.equal(match.winner, 'red');
  assert.equal(red.stats.finals, 1);
  assert.equal(red.stats.deaths, 0);
  return { places, duration: match.tickCount, bridgeTicks: lastBridge - firstBuild, stats: red.stats };
}

test('all five tiers gather, pay, build a complete defense, bridge by legal movement and finish a real duel', () => {
  const runs = smartBotSkills.map(simulate);
  assert.deepEqual(simulate('advanced'), runs[2]);
  assert.ok(runs[0].bridgeTicks > runs[2].bridgeTicks && runs[2].bridgeTicks > runs[4].bridgeTicks);
});

test('standard arena routes through both diamond islands and returns to pay for protection', () => {
  const match = new BedwarsMatch({ arena: 'standard', seed: 42 });
  const { red } = match.sides;
  let collected = false;
  for (let tick = 0; tick < 1600 && !match.winner; tick++) {
    match.stepTick();
    if (match.macro!.state === 'COLLECT_DIAMONDS_OR_MID') collected = true;
    if (red.stats.spent.diamond === 0) assert.equal(red.upgrades.protection, 0);
  }
  assert.ok(collected);
  assert.equal(red.stats.collected.diamond, 2);
  assert.equal(red.stats.spent.diamond, 2);
  assert.equal(red.upgrades.protection, 1);
  assert.equal(match.winner, 'red');
});

test('sweat and pro use real emerald drops for armor or a physics-driven pearl', () => {
  for (const skill of ['sweat', 'pro'] as const) {
    const match = new BedwarsMatch({ skill, seed: 42, generatorTicks: { emerald: 100 } });
    const { red } = match.sides;
    let thrown = 0, landed = 0;
    match.subscribe(e => {
      if (e.type === 'projectileSpawned' && e.projectile.type === 'ender_pearl') thrown++;
      if (e.type === 'enderPearlTeleport') landed++;
    });
    for (let tick = 0; tick < 1300 && !match.winner; tick++) match.stepTick();
    assert.ok(red.stats.spent.emerald >= 4);
    assert.equal(red.stats.collected.emerald - red.stats.spent.emerald, red.inventory.resources.emerald);
    assert.equal(thrown, landed);
    assert.ok(landed || red.inventory.armor === 'diamond');
    assert.equal(red.stats.deaths, 0);
    assert.equal(match.winner, 'red');
  }
});

test('two-layer defenses use matching tools and pro builds cover before mining', () => {
  for (const block of [teamWool('blue'), WOOD_PLANKS, ENDSTONE]) {
    const match = new BedwarsMatch({ skill: 'pro', seed: 123 });
    for (const layer of [1, 2] as const) {
      for (const p of defenseCells(match.map.bases.blue, layer)) {
        if (match.world.canPlace!(p)) match.world.setBlock(p.x, p.y, p.z, block, true);
      }
    }
    let equipped = false;
    for (let tick = 0; tick < 1200 && !match.winner; tick++) {
      match.stepTick();
      if (match.sides.red.actor.heldItem === block.tool) equipped = true;
    }
    assert.ok(equipped);
    assert.ok(match.macro!.stats.blockIn > 0);
    assert.ok(match.macro!.stats.mined >= 3);
    assert.equal(match.sides.blue.bedAlive, false);
    assert.equal(match.winner, 'red');
  }
});

test('intruder interrupts a rush after reaction time, smart combat uses the real red weapon', () => {
  const match = new BedwarsMatch({ skill: 'advanced' });
  const ai = match.macro!;
  for (let i = 0; i < 350; i++) match.stepTick();
  assert.equal(ai.state, 'BRIDGE_AND_NAVIGATE');
  match.player.posZ = match.player.prevPosZ = 18.5;
  match.stepTick();
  assert.notEqual(ai.state as string, 'DEFEND_OWN_BASE');
  for (let i = 0; i < ai.style.reaction; i++) match.stepTick();
  assert.equal(ai.state as string, 'DEFEND_OWN_BASE');
  for (let i = 0; i < 230 && !ai.stats.hits; i++) match.stepTick();
  assert.ok(ai.stats.hits > 0);
  assert.ok(match.sides.blue.hp < 20);
  assert.equal(match.sides.red.actor.attackDamage, 6);
});

test('a wounded bot finishes a purchased apple and can launch only the fireball it bought', () => {
  const match = new BedwarsMatch();
  const { red } = match.sides;
  red.inventory.resources.iron = 40;
  red.inventory.resources.gold = 3;
  assert.ok(buy(match.map, red, 'gapple').ok);
  assert.ok(buy(match.map, red, 'fireball').ok);
  red.actor.damageTaken = 12;
  for (let t = 0; t < EAT_TICKS - 1; t++) match.stepTick();
  assert.equal(red.inventory.gapple, 1);
  assert.equal(red.actor.heldItem, 'gapple');
  match.stepTick();
  assert.equal(red.inventory.gapple, 0);
  assert.equal(red.absorption, 4);
  match.player.posZ = match.player.prevPosZ = 12.5;
  match.stepTick();
  assert.equal(red.inventory.fireball, 0);
  assert.equal(match.projectiles[0]?.owner, red.actor);
  assert.equal(match.projectiles[0]?.type, 'fireball');
  assert.equal(match.launchFireball(red.actor), null);
});

test('a blocked bridge destination redirects the rush without cycling between forge and shop', () => {
  const match = new BedwarsMatch({ skill: 'advanced', seed: 42 });
  for (let x = -5; x <= 5; x++) for (let y = 1; y <= 3; y++) match.world.setBlock(x, y, -12);
  for (let t = 0; t < 1100 && !match.winner; t++) match.stepTick();
  assert.ok(match.macro!.nav.replans < 25);
  assert.equal(match.winner, 'red');
});

test('breaking the bridge forces a real void death, respawn, rebuilding and a second attempt', () => {
  const match = new BedwarsMatch({ skill: 'sweat', seed: 42 });
  let respawn = 0;
  match.onMatchEvent(e => { if (e.type === 'respawn' && e.team === 'red') respawn++; });
  for (let i = 0; i < 325; i++) match.stepTick();
  for (let z = 6; z < 12; z++) for (let x = -2; x <= 2; x++) {
    if (match.world.isPlaced(x, 0, z)) match.world.removeBlock(x, 0, z);
  }
  for (let i = 0; i < 1500 && !match.winner; i++) match.stepTick();
  assert.equal(respawn, 1);
  assert.equal(match.sides.red.stats.deaths, 1);
  assert.ok(match.macro!.stats.defense > 8);
  assert.ok(match.macro!.stats.bridge > 14);
  assert.equal(match.winner, 'red');
});

test('3D navigation replans after 50 motionless ticks, spends one block on a tower and jumps up a ledge', () => {
  const match = new BedwarsMatch({ bot: false });
  const nav = new BedwarsNavigator(), side = match.sides.red, actor = side.actor;
  const from = { x: 0, y: 1, z: 8 }, goal = { x: 0, y: 3, z: 7 };
  actor.posZ = actor.prevPosZ = 8.5;
  match.world.setBlock(0, 0, 8).fillBox({ x: 0, y: 0, z: 7 }, { x: 0, y: 2, z: 7 });
  assert.equal(findBedwarsPath(match.map, from, goal, 0), null);
  side.inventory.wool = 1;
  for (let t = 0; t <= 50; t++) {
    nav.navigate(match, goal, 3);
    match.tickCount++;
  }
  assert.equal(nav.stalled, 1);
  assert.equal(nav.replans, 2);
  for (let t = 0; t < 40; t++) {
    const command = nav.navigate(match, goal, 3);
    stepLivingMovement(actor, command.input, match.world, match.profile);
    if (command.place) placeFromInventory(match, command.place, 'wool');
    match.tickCount++;
  }
  assert.ok(match.world.isPlaced(0, 1, 8));
  assert.equal(side.inventory.wool, 0);
  assert.equal(actor.posY, 3);
  assert.ok(Math.abs(actor.posZ - 7.5) < .15);
});
