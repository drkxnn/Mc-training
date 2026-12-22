import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDamage, stepLivingMovement } from '..';
import { BedwarsMatch, defenseCells, findBedwarsPath, RESPAWN_TICKS, teamWool } from '../bedwars';
import { BedwarsNavigator, placeFromInventory } from '../bedwars/bedwarsNavigation';
import { nextPurchase } from '../bedwars/bedwarsStrategy';

test('a pending respawn is honored exactly once after a bed break and needs a real final', () => {
  const m = new BedwarsMatch({ bot: false });
  const { red, blue } = m.sides;
  const kill = () => {
    applyDamage(red.actor, 100, m.profile, true, blue.actor);
    m.stepTick();
  };
  kill();
  const bed = m.map.bases.red.bed[0];
  m.world.removeBlock(bed.x, bed.y, bed.z);
  for (let t = 0; t < RESPAWN_TICKS; t++) m.stepTick();
  assert.ok(red.actor.alive);
  assert.equal(blue.stats.finals, 0);
  assert.equal(m.winner, null);
  kill();
  assert.equal(m.winner, 'blue');
  assert.equal(blue.stats.finals, 1);
});

test('both colors of bridge are usable and one to three missing cells cost exactly that much wool', () => {
  for (const gap of [0, 1, 2, 3]) {
    const m = new BedwarsMatch({ bot: false });
    const side = m.sides.red, actor = side.actor, nav = new BedwarsNavigator();
    const goal = { x: 0, y: 1, z: 5 };
    const start = { ...goal, z: 11 };
    actor.posZ = actor.prevPosZ = start.z + .5;
    for (let z = 5; z <= 11; z++) {
      if (z >= 7 && z < 7 + gap) continue;
      m.world.setBlock(0, 0, z, teamWool(z > 8 ? 'red' : 'blue'), true);
    }
    side.inventory.wool = gap;
    assert.equal(findBedwarsPath(m.map, start, goal, gap)?.length, 6);
    for (let tick = 0; tick < 140; tick++) {
      const cmd = nav.navigate(m, goal, 4);
      stepLivingMovement(actor, cmd.input, m.world, m.profile);
      if (cmd.place) placeFromInventory(m, cmd.place, 'wool');
      m.tickCount++;
      assert.ok(actor.posY >= 1);
    }
    assert.ok(Math.abs(actor.posZ - 5.5) < .15);
    assert.equal(side.inventory.wool, 0);
    for (let z = 5; z <= 11; z++) assert.ok(m.world.isPlaced(0, 0, z));
  }
});

test('wealthy rushers build hard inner cover plus wool, leaving the protected forge accessible', () => {
  for (const skill of ['pro', 'sweat'] as const) {
    const m = new BedwarsMatch({ skill, seed: 42 });
    const base = m.map.bases.red;
    Object.assign(m.sides.red.inventory.resources, { iron: 96, gold: 5 });
    for (let t = 0; t < 550 && m.macro!.state !== 'BRIDGE_AND_NAVIGATE'; t++) m.stepTick();
    assert.equal(m.macro!.state, 'BRIDGE_AND_NAVIGATE');
    for (const layer of [1, 2] as const) for (const p of defenseCells(base, layer)) {
      if (m.world.canPlace!(p)) assert.equal(m.world.getBlock(p.x, p.y, p.z)?.kind, layer === 1 ? 'endstone' : 'wool');
    }
    assert.equal(m.world.getBlock(base.forge.x, 1, base.forge.z), undefined);
  }
});

test('a high-ground jump over a contested bridge pays for the supporting block on landing', () => {
  for (const skill of ['pro', 'sweat'] as const) {
    const m = new BedwarsMatch({ skill });
    const side = m.sides.red;
    side.actor.posZ = side.actor.prevPosZ = 11.5;
    side.inventory.wool = 8;
    m.player.posZ = m.player.prevPosZ = 5.5;
    for (let z = 5; z <= 11; z++) m.world.setBlock(0, 0, z, teamWool(z > 7 ? 'red' : 'blue'), true);
    for (let t = 0; t < 14; t++) m.stepTick();
    assert.equal(side.inventory.wool, 7);
    assert.ok(m.world.isPlaced(0, 1, 11));
    assert.equal(side.actor.posY, 2);
    assert.equal(side.actor.onGround, true);
  }
});

test('shopping reacts to the observed material, bridge threat and repeated pushes', () => {
  const m = new BedwarsMatch({ bot: false }), side = m.sides.red;
  side.inventory.wool = 32;
  side.inventory.resources.iron = 40;
  for (const tool of ['shears', 'axe', 'pickaxe'] as const)
    assert.equal(nextPurchase(side, 4, tool, false, 0, true), tool);
  assert.equal(nextPurchase(side, 4, undefined, false, 0, true), 'fireball');
  side.inventory.resources.diamond = 4;
  assert.equal(nextPurchase(side, 4, undefined, false, 2), 'sharpness');
  side.inventory.resources.diamond = 2;
  assert.equal(nextPurchase(side, 4, undefined, false, 2), 'protection');
  side.inventory.resources.diamond = 1;
  assert.equal(nextPurchase(side, 4, undefined, false, 2), 'trap');
});

test('apple use aborts in the open at melee range, and lead aim follows a moving bridge opponent', () => {
  const m = new BedwarsMatch({ skill: 'pro' }), side = m.sides.red;
  side.inventory.gapple = 1;
  side.actor.damageTaken = 12;
  m.stepTick();
  assert.equal(side.eatTicks, 1);
  m.player.posZ = m.player.prevPosZ = 16.5;
  m.stepTick();
  assert.equal(side.eatTicks, 0);
  assert.equal(side.inventory.gapple, 1);
  m.player.posZ = m.player.prevPosZ = 8.5;
  m.player.prevPosX = .3;
  m.world.setBlock(0, 0, 8, teamWool('blue'), true);
  side.actor.damageTaken = 0;
  side.inventory.fireball = 1;
  m.stepTick();
  assert.ok(m.projectiles[0]?.motionX > .05);
  assert.equal(side.inventory.fireball, 0);
});
