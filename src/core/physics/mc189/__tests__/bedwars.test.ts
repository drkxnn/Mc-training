import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDamage, checkPlacement, type LivingEntityState, type TickInput } from '..';
import {
  BedwarsMatch, createBedwarsMap, CREDIT_TICKS, defenseCells, RESPAWN_TICKS, STACK_CAP, TEAMS, VOID_Y,
  type MatchEvent,
} from '../bedwars';

function ticks(match: BedwarsMatch, count: number, input?: TickInput) {
  for (let i = 0; i < count; i++) match.stepTick(input);
}

function at(actor: LivingEntityState, x: number, z: number, y = 1) {
  actor.posX = actor.prevPosX = x;
  actor.posY = actor.prevPosY = y;
  actor.posZ = actor.prevPosZ = z;
  actor.motionX = actor.motionZ = 0;
  actor.motionY = -.0784;
}

test('symmetric islands, complete bed shells, protected destinations and build bounds', () => {
  for (const id of ['classic', 'standard'] as const) {
    const map = createBedwarsMap(id, true);
    assert.equal(map.bases.red.forge.z - map.bases.blue.forge.z, id === 'classic' ? 36 : 40);
    for (const team of TEAMS) {
      const base = map.bases[team];
      assert.equal(defenseCells(base).length, 8);
      for (const { x, y, z } of defenseCells(base)) assert.ok(map.world.isPlaced(x, y, z));
      for (const { x, z } of map.diamonds) {
        const d = Math.hypot(x, z - base.forge.z);
        assert.ok(d >= 20 && d <= 24);
      }
      for (const p of [base.forge, base.shop, base.upgrades, ...map.diamonds, ...map.emeralds]) {
        assert.deepEqual(checkPlacement(map.world, {
          type: 'BLOCK', blockPos: { ...p, y: 0 }, face: 'UP', distance: 1, hitVec: p,
        }, []), { type: 'blockPlaceFailed', reason: 'SURFACE_FORBIDDEN' });
      }
    }
    assert.equal(map.world.canPlace!({ x: 0, y: 13, z: 0 }), false);
    assert.equal(map.world.canPlace!({ x: map.limits.x + 1, y: 0, z: 0 }), false);
    assert.equal(map.world.canPlace!({ x: 0, y: 0, z: 8 }), true);
  }
});

test('both forges use the same tick clock and wallet, slow iron and configurable gem cadence', () => {
  const match = new BedwarsMatch({ bot: false });
  ticks(match, 9);
  assert.equal(match.sides.blue.inventory.resources.iron, 0);
  ticks(match, 71);
  for (const team of TEAMS) {
    const side = match.sides[team];
    assert.deepEqual(side.inventory.resources, { iron: 8, gold: 1, diamond: 0, emerald: 0 });
    assert.deepEqual(side.stats.collected, side.inventory.resources);
  }
  const slow = new BedwarsMatch({ bot: false, speed: 'slow', generatorTicks: { diamond: 15 } });
  ticks(slow, 24);
  assert.equal(slow.sides.red.inventory.resources.iron, 0);
  slow.stepTick();
  assert.equal(slow.sides.red.inventory.resources.iron, 1);
  assert.equal(slow.generators.find(g => g.resource === 'diamond')!.count, 1);
  assert.throws(() => new BedwarsMatch({ bot: false, generatorTicks: { iron: 0 } }), RangeError);
});

test('idle generators stack to 48/16/4/4 and walking through picks up each stack only once', () => {
  const match = new BedwarsMatch({ bot: false });
  at(match.player, 3.5, -14.5);
  at(match.sides.red.actor, -2.5, 14.5);
  const diamond = match.generators.find(g => g.resource === 'diamond')!;
  const emerald = match.generators.find(g => g.resource === 'emerald')!;
  ticks(match, 599);
  assert.equal(diamond.count, 0);
  match.stepTick();
  assert.equal(diamond.count, 1);
  ticks(match, 499);
  assert.equal(emerald.count, 0);
  match.stepTick();
  assert.equal(emerald.count, 1);
  ticks(match, 3400);
  for (const g of match.generators) assert.equal(g.count, STACK_CAP[g.resource]);
  at(match.player, diamond.pos.x + .5, diamond.pos.z + .5);
  ticks(match, 5);
  assert.equal(match.sides.blue.inventory.resources.diamond, 4);
  assert.equal(diamond.count, 0);
});

test('mc189 melee uses equipped sword and sharpness before reduction, then armor, protection and absorption', () => {
  function damage(armor: 'leather' | 'iron' | 'diamond', sharpness = false, protection = 0, absorption = 0) {
    const match = new BedwarsMatch({ bot: false });
    const { blue, red } = match.sides;
    at(blue.actor, .5, -1.5);
    at(red.actor, .5, 1);
    blue.inventory.sword = 'iron';
    blue.upgrades.sharpness = sharpness;
    red.inventory.armor = armor;
    red.upgrades.protection = protection;
    red.absorption = absorption;
    match.stepTick({ attackClicks: 1 });
    assert.equal(blue.stats.hits, 1);
    return 20 - red.hp;
  }
  assert.ok(Math.abs(damage('leather') - 7 * .72) < .001);
  assert.ok(Math.abs(damage('iron', true) - 8.25 * .4) < .001);
  assert.ok(damage('diamond') < damage('iron'));
  assert.ok(damage('diamond', false, 4) < damage('diamond'));
  assert.equal(damage('diamond', false, 0, 4), 0);
});

test('own bed resists mining, defense must be removed before both enemy halves break and alert once', () => {
  const own = new BedwarsMatch({ bot: false });
  own.player.pitch = 24;
  ticks(own, 60, { attackHeld: true });
  assert.equal(own.target.type, 'BLOCK');
  assert.equal(own.sides.blue.bedAlive, true);
  assert.equal(own.breaking.progress, undefined);
  const match = new BedwarsMatch({ bot: false, defense: true });
  const events: MatchEvent[] = [];
  match.onMatchEvent(e => events.push(e));
  at(match.player, .5, 12.5);
  match.player.pitch = 31;
  ticks(match, 23, { attackHeld: true });
  assert.ok(match.world.isPlaced(0, 1, 13));
  assert.equal(match.sides.red.bedAlive, true);
  ticks(match, 22, { attackHeld: true });
  assert.equal(match.sides.red.bedAlive, false);
  assert.equal(events.filter(e => e.type === 'bed').length, 1);
  for (const p of match.map.bases.red.bed) assert.equal(match.world.getBlock(p.x, p.y, p.z), undefined);
  assert.ok(match.sides.blue.stats.bedBreakTick! > 24);
});

test('death resets consumables and downgrades tools, spectator cannot act, respawn at exactly 5 s', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  Object.assign(blue.inventory, { armor: 'iron', sword: 'iron', shears: true, pickaxe: 'diamond', axe: 'wood', wool: 32, pearl: 1 });
  blue.upgrades.protection = 1;
  applyDamage(match.player, 100, match.profile, true);
  match.stepTick();
  assert.equal(blue.respawnAt, 1 + RESPAWN_TICKS);
  assert.equal(blue.actor.alive, false);
  assert.equal(blue.inventory.armor, 'iron');
  assert.equal(blue.inventory.shears, true);
  assert.equal(blue.inventory.pickaxe, 'gold');
  assert.equal(blue.inventory.axe, 'wood');
  assert.equal(blue.inventory.sword, 'wood');
  assert.equal(blue.inventory.wool + blue.inventory.pearl, 0);
  ticks(match, 99, { moveForward: 1, attackClicks: 1, useClicks: 1 });
  assert.equal(blue.stats.swings, 0);
  assert.equal(blue.actor.posY, 16);
  assert.equal(blue.actor.alive, false);
  match.stepTick();
  assert.equal(blue.hp, 20);
  assert.equal(blue.actor.alive, true);
  assert.equal(blue.actor.posY, 1);
  assert.equal(blue.upgrades.protection, 1);
  assert.equal(blue.actor.id, 1);
  assert.ok(blue.actor.mitigateDamage);
});

test('void credit includes tick 200 and expires on 201, wallet transfer covers all resources', () => {
  for (const age of [CREDIT_TICKS, CREDIT_TICKS + 1]) {
    const match = new BedwarsMatch({ bot: false });
    const { blue, red } = match.sides;
    applyDamage(red.actor, 1, match.profile, false, blue.actor);
    ticks(match, age - 1);
    const carried = { iron: 19, gold: 8, diamond: 3, emerald: 2 };
    Object.assign(red.inventory.resources, carried);
    at(red.actor, 0, 8, VOID_Y - .01);
    match.stepTick();
    assert.equal(blue.stats.kills, Number(age === CREDIT_TICKS));
    assert.deepEqual(blue.stats.looted, age === CREDIT_TICKS ? carried : { iron: 0, gold: 0, diamond: 0, emerald: 0 });
    assert.equal(red.inventory.resources.gold, 0);
    assert.equal(blue.inventory.resources.gold, blue.stats.collected.gold + blue.stats.looted.gold);
    assert.equal(match.winner, null);
  }
});

test('no bed means immediate final kill and the match clock stops', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue, red } = match.sides;
  const head = match.map.bases.blue.bed[1];
  match.world.removeBlock(head.x, head.y, head.z);
  applyDamage(blue.actor, 50, match.profile, false, red.actor);
  ticks(match, 4);
  assert.equal(match.tickCount, 1);
  assert.equal(match.winner, 'red');
  assert.equal(red.stats.finals, 1);
  assert.equal(blue.respawnAt, null);
});

test('seeded projectiles attribute explosion damage to either shooter and break only placed cover', () => {
  function run() {
    const match = new BedwarsMatch({ bot: false, seed: 248 });
    const { blue, red } = match.sides;
    at(red.actor, .5, 2.5);
    at(blue.actor, .5, -2.5);
    blue.inventory.armor = 'diamond';
    match.world.setBlock(1, 1, -2, { ...match.block }, true);
    red.inventory.fireball = 1;
    match.launchFireball(red.actor);
    ticks(match, 8);
    assert.ok(blue.hp < 20 && blue.hp > 0);
    assert.ok(blue.lastHitTick > 0);
    assert.equal(match.world.getBlock(1, 1, -2), undefined);
    assert.ok(match.world.getBlock(0, 0, -2));
    return [blue.hp, blue.lastHitTick, blue.actor.posX, blue.actor.posY, blue.actor.posZ];
  }
  assert.deepEqual(run(), run());
});

test('fall damage bypasses physical armor, TNT has a 50 tick fuse and never detonates the bed', () => {
  const match = new BedwarsMatch({ bot: false });
  at(match.player, .5, -8, 10);
  match.player.onGround = false;
  match.world.setBlock(0, 0, -8);
  match.sides.blue.inventory.armor = 'diamond';
  ticks(match, 20);
  assert.ok(match.sides.blue.hp < 17);
  at(match.player, .5, -17.5);
  match.player.pitch = 40;
  match.sides.blue.inventory.tnt = 1;
  const tnt = match.placeAndPrimeTnt()!;
  ticks(match, 49);
  assert.equal(tnt.fuse, 1);
  match.stepTick();
  assert.equal(tnt.fuse, 0);
  assert.equal(match.sides.blue.bedAlive, true);
  assert.ok(match.sides.blue.hp > 0);
});
