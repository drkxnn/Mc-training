import test from 'node:test';
import assert from 'node:assert/strict';
import { blockDamagePerTick, ENDSTONE, type TickInput } from '..';
import {
  aimedVendor, assignSlot, BedwarsMatch, BLIND_TICKS, buy, EAT_TICKS, inReach, offer, PRODUCT_IDS,
  QUICK_BUY, toolFor, type Fighter, type ProductId,
} from '../bedwars';

function funded(side: Fighter) {
  Object.assign(side.inventory.resources, { iron: 100, gold: 100, diamond: 100, emerald: 100 });
}

function ticks(m: BedwarsMatch, n: number, input?: TickInput) {
  for (let i = 0; i < n; i++) m.stepTick(input);
}

test('catalog, exact wallet debits, insufficient funds, shift-buy and hotbar assignment are team symmetric', () => {
  const match = new BedwarsMatch({ bot: false });
  assert.equal(PRODUCT_IDS.length, 23);
  for (const side of Object.values(match.sides)) {
    const { inventory: inv } = side;
    assert.deepEqual(buy(match.map, side, 'wool'), { ok: false, reason: 'funds' });
    assert.equal(inv.wool, 0);
    inv.resources.iron = 17;
    assert.deepEqual(buy(match.map, side, 'wool', false, 5), { ok: true, cost: 4, quantity: 16, currency: 'iron' });
    assert.equal(side.slots[4], 'wool');
    assert.equal(buy(match.map, side, 'wool', true).ok, true);
    assert.equal(inv.wool, 64);
    assert.equal(inv.resources.iron, 1);
    assert.equal(side.stats.spent.iron, 16);
    assignSlot(side, 'wool', 1);
    assert.equal(side.slots[4], 'sword');
    assert.equal(side.held, 'wool');
  }
});

test('quick buy has all twelve offers, validates slots before payment and keeps the selected layout', () => {
  assert.deepEqual(QUICK_BUY, ['wool', 'wood', 'endstone', 'stoneSword', 'ironArmor', 'shears',
    'pickaxe', 'axe', 'fireball', 'tnt', 'gapple', 'pearl']);
  const { map, sides: { blue } } = new BedwarsMatch({ bot: false });
  funded(blue);
  for (const invalid of [-1, 0, 3.5, 10, NaN, Infinity]) {
    assert.deepEqual(buy(map, blue, 'wool', false, invalid), { ok: false, reason: 'slot' });
  }
  assert.equal(blue.inventory.resources.iron, 100);
  assert.equal(blue.inventory.wool, 0);
  for (const product of QUICK_BUY) {
    funded(blue);
    const { item } = offer(blue, product);
    assert.ok(buy(map, blue, product).ok);
    if (item) assert.ok(blue.slots.includes(item));
    if (product === 'wool') assert.equal(blue.slots[1], 'wool');
  }
  assert.equal(blue.inventory.armor, 'iron');
  assert.equal(blue.inventory.sword, 'stone');
  assert.ok(buy(map, blue, 'wool', false, 8).ok);
  assert.ok(buy(map, blue, 'wool').ok);
  assert.equal(blue.slots[7], 'wool');
  assert.equal(new Set(blue.slots).size, 9);
});

test('both NPCs support an unobstructed ray and inclusive 4.5 reach, no buying through walls or after death', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  blue.actor.yaw = 90;
  assert.equal(aimedVendor(match.map, blue), 'shop');
  blue.actor.yaw = -90;
  assert.equal(aimedVendor(match.map, blue), 'upgrades');
  match.world.setBlock(2, 2, -18);
  assert.equal(aimedVendor(match.map, blue), undefined);
  assert.equal(buy(match.map, blue, 'sharpness').ok, false);
  match.world.removeBlock(2, 2, -18);
  match.player.posX = 2;
  assert.equal(inReach(match.map, blue, 'shop'), true);
  match.player.posX += .001;
  assert.deepEqual(buy(match.map, blue, 'stoneSword'), { ok: false, reason: 'range' });
  assert.equal(blue.inventory.resources.iron, 100);
  match.player.posX = .5;
  match.player.alive = false;
  assert.equal(buy(match.map, blue, 'stoneSword').ok, false);
});

test('permanent gear, tools and sword upgrades reject duplicates and downgrades without charging', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  function purchase(id: ProductId) { return buy(match.map, blue, id).ok; }
  for (const id of ['shears', 'ironArmor', 'diamondArmor', 'stoneSword', 'ironSword', 'stick', 'bow'] as const) {
    assert.ok(purchase(id));
    assert.ok(!purchase(id));
  }
  assert.ok(!purchase('stoneSword') && !purchase('ironArmor'));
  assert.equal(blue.stats.spent.emerald, 6);
  assert.equal(blue.stats.spent.gold, 36);
  for (const key of ['axe', 'pickaxe'] as const) {
    for (const tier of ['wood', 'iron', 'gold', 'diamond']) {
      assert.ok(purchase(key));
      assert.equal(blue.inventory[key], tier);
    }
    assert.ok(!purchase(key));
  }
  assert.equal(blue.stats.spent.iron, 70);
  assert.equal(blue.stats.spent.gold, 54);
  assert.equal(blue.inventory.armor, 'diamond');
  assert.equal(blue.inventory.sword, 'iron');
  assert.equal(blue.inventory.pickaxe, 'diamond');
  assert.deepEqual(toolFor(blue, 'pickaxe'), { toolType: 'pickaxe_diamond', hasteLevel: 0, efficiencyLevel: 3 });
});

test('team upgrades have progressive costs, real damage, haste and a local heal pool', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  const buyOne = (id: ProductId) => assert.equal(buy(match.map, blue, id).ok, true);
  buyOne('sharpness');
  assert.equal(buy(match.map, blue, 'sharpness').ok, false);
  const leather = blue.mitigate(10, false);
  for (const cost of [2, 4, 8, 16]) {
    assert.equal(offer(blue, 'protection').price, cost);
    buyOne('protection');
  }
  assert.ok(blue.mitigate(10, false) < leather);
  assert.equal(buy(match.map, blue, 'protection').ok, false);
  buyOne('pickaxe');
  const before = blockDamagePerTick(ENDSTONE, toolFor(blue, 'pickaxe'));
  buyOne('haste');
  buyOne('haste');
  assert.ok(blockDamagePerTick(ENDSTONE, toolFor(blue, 'pickaxe')) > before);
  assert.equal(buy(match.map, blue, 'haste').ok, false);
  buyOne('healPool');
  assert.equal(blue.stats.spent.diamond, 41);
  blue.actor.damageTaken = 6;
  ticks(match, 50);
  assert.equal(blue.actor.enchantmentDamage, 1.25);
  assert.equal(blue.hp, 15);
  blue.actor.posZ = .5;
  ticks(match, 60);
  assert.equal(blue.hp, 15);
});

test('trap warns once, slows, blinds and expires, then can be bought again', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue, red } = match.sides;
  funded(red);
  assert.ok(buy(match.map, red, 'trap').ok);
  let alerts = 0;
  match.onMatchEvent(e => { if (e.type === 'trap' && e.team === 'red') alerts++; });
  blue.actor.posZ = 16.5;
  match.stepTick();
  assert.equal(alerts, 1);
  assert.equal(blue.actor.blind, true);
  assert.equal(red.upgrades.trap, false);
  assert.equal(blue.trapTicks, BLIND_TICKS);
  match.stepTick({ sprint: true, moveForward: 1 });
  assert.equal(blue.actor.isSprinting, false);
  assert.ok(blue.actor.motionZ < .05);
  ticks(match, BLIND_TICKS - 1);
  assert.equal(blue.actor.blind, false);
  assert.equal(alerts, 1);
  assert.ok(buy(match.map, red, 'trap').ok);
});

test('apple requires uninterrupted eating, grants two extra hearts and regenerates exactly four HP', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  buy(match.map, blue, 'gapple', false, 3);
  blue.activeSlot = 3;
  match.player.damageTaken = 8;
  ticks(match, 20, { useHeld: true });
  match.stepTick();
  assert.equal(blue.eatTicks, 0);
  assert.equal(blue.inventory.gapple, 1);
  ticks(match, EAT_TICKS, { useHeld: true });
  assert.equal(blue.inventory.gapple, 0);
  assert.equal(blue.absorption, 4);
  ticks(match, 100);
  assert.equal(blue.hp, 16);
  ticks(match, 2300);
  assert.equal(blue.absorption, 0);
  assert.equal(blue.hp, 16);
});

test('held stock is authoritative, failed placements and cancelled bow draws do not spend items', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  blue.activeSlot = 2;
  match.player.pitch = 40;
  match.stepTick({ useClicks: 4, heldItem: 'tnt' });
  assert.equal(match.primedTnt.length, 0);
  buy(match.map, blue, 'wool');
  match.player.pitch = 85;
  match.stepTick({ useClicks: 1 });
  assert.equal(blue.inventory.wool, 16);
  match.player.pitch = 40;
  match.stepTick({ useClicks: 8 });
  assert.equal(blue.inventory.wool, 15);
  assert.equal(match.world.getBlock(0, 1, -16)?.kind, 'wool');
  buy(match.map, blue, 'bow', false, 4);
  blue.activeSlot = 4;
  match.stepTick({ useClicks: 1, useHeld: true });
  assert.equal(match.player.isDrawingBow, false);
  buy(match.map, blue, 'arrows');
  match.stepTick({ useClicks: 1, useHeld: true });
  match.stepTick();
  assert.equal(blue.inventory.arrows, 6);
  ticks(match, 21, { useHeld: true, useClicks: 1 });
  match.stepTick();
  assert.equal(blue.inventory.arrows, 5);
});

test('real utility use consumes only accepted launches and primed TNT', () => {
  const match = new BedwarsMatch({ bot: false });
  const { blue } = match.sides;
  funded(blue);
  buy(match.map, blue, 'tnt');
  assert.equal(match.placeAndPrimeTnt(), null);
  assert.equal(blue.inventory.tnt, 1);
  match.player.pitch = 40;
  assert.ok(match.placeAndPrimeTnt());
  assert.equal(blue.inventory.tnt, 0);
  assert.ok(buy(match.map, blue, 'fireball', true).ok);
  assert.ok(match.launchFireball());
  assert.equal(match.launchFireball(), null);
  assert.equal(blue.inventory.fireball, 1);
  buy(match.map, blue, 'pearl');
  assert.ok(match.throwEnderPearl());
  assert.equal(match.throwEnderPearl(), null);
});
