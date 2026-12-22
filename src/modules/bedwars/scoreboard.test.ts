import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BedwarsMatch, generatorTier, nextGeneratorEvent, tickGenerators, ticksUntilDrop } from '../../core/physics/mc189/bedwars';
import { generatorLabel } from '../../core/render/bedwarsMeshes';
import { IngameScoreboard, splitText } from '../../core/ui/IngameScoreboard';
import { BedwarsControls, matchMessage, quickBuySlot } from './controls';
import { bedwarsScoreboard, clockText, teamStatus } from './scoreboard';

test('elapsed time rounds down, event countdown rounds up, checkpoint deltas retain their sign', () => {
  assert.equal(clockText(0), '00:00');
  assert.equal(clockText(1199), '00:59');
  assert.equal(clockText(1199, true), '01:00');
  assert.equal(clockText(1, true), '00:01');
  assert.equal(clockText(75600), '63:00');
  assert.deepEqual([undefined, -7, 0, 25].map(splitText), ['–', '−0.35 s', '±0.00 s', '+1.25 s']);
});

test('team lives, active upgrades, scores and next real event reach the scoreboard', () => {
  const match = new BedwarsMatch({ skill: 'pro' });
  const { blue, red } = match.sides;
  match.tickCount = 900;
  assert.equal(teamStatus(blue), '✓');
  blue.actor.alive = false;
  blue.bedAlive = false;
  blue.respawnAt = 950;
  assert.equal(teamStatus(blue), '1');
  red.bedAlive = false;
  assert.equal(teamStatus(red), '1');
  red.actor.alive = false;
  assert.equal(teamStatus(red), '✗');
  Object.assign(blue.upgrades, { sharpness: true, protection: 2, trap: true });
  Object.assign(blue.stats, { kills: 3, finals: 1, bedBreakTick: 700 });
  const board = bedwarsScoreboard(match);
  assert.equal(board.footer, 'Sharp I · Prot II · Trap');
  assert.deepEqual(board.rows, [
    ['Spielzeit', '00:45', 'gold'], ['Dia II in', '02:15', 'cyan'],
    ['B Blau', '1 (DU)', 'blue'], ['R Rot', '✗ (Pro)', 'red'],
    ['Kills', 3], ['Final Kills', 1], ['Betten zerstört', 1],
  ]);
  const html = renderToStaticMarkup(createElement(IngameScoreboard, board));
  assert.match(html, /pointer-events-none/);
  assert.match(html, /BED WARS 1v1/);
  assert.match(html, /02:15/);
  match.tickCount = 14400;
  assert.deepEqual(bedwarsScoreboard(match).rows[1], ['Generatoren', 'Stufe III', 'cyan']);
});

test('every projected diamond and emerald drop matches the live simulation through all four upgrades', () => {
  const { generators, sides } = new BedwarsMatch({ bot: false });
  const gems = generators.filter(g => g.resource === 'diamond' || g.resource === 'emerald');
  const dia = gems.find(g => g.resource === 'diamond')!;
  const emerald = gems.find(g => g.resource === 'emerald')!;
  assert.equal(generatorTier('diamond', 3599), 'I');
  assert.equal(nextGeneratorEvent(3600)?.resource, 'emerald');
  assert.equal(generatorLabel(dia, 3600), 'Diamant II · 20 s');
  assert.equal(generatorLabel(dia, 10800), 'Diamant III · 15 s');
  assert.equal(nextGeneratorEvent(14400), undefined);
  assert.equal(generatorTier('iron', 14400), 'I');
  const due = gems.map(g => ticksUntilDrop(g, 0));
  const drops: number[] = [];
  for (let tick = 1; tick <= 16200; tick++) {
    tickGenerators(gems, sides, tick);
    for (let i = 0; i < gems.length; i++) {
      const gem = gems[i];
      if (gem.count) {
        assert.equal(tick, due[i]);
        if (gem === emerald) drops.push(tick);
        gem.count = 0;
        due[i] = tick + ticksUntilDrop(gem, tick);
      }
      assert.equal(tick + ticksUntilDrop(gem, tick), due[i]);
    }
  }
  assert.deepEqual(drops.slice(5, 8), [6600, 7534, 8267]);
  assert.equal(drops.at(-1)! - drops.at(-2)!, 550);
});

test('number row and numpad buy into the selected slot without repeat, modifiers or invalid charges', () => {
  const ui = new BedwarsControls(new BedwarsMatch({ bot: false }));
  const event = { code: 'Digit1', repeat: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false };
  for (const code of ['Digit0', 'Digit10', 'KeyQ', 'NumpadAdd']) assert.equal(quickBuySlot({ ...event, code }), undefined);
  for (const key of ['altKey', 'ctrlKey', 'metaKey', 'repeat', 'isComposing']) {
    assert.equal(quickBuySlot({ ...event, [key]: true }), undefined);
  }
  ui.side.inventory.resources.iron = 36;
  for (let i = 1; i <= 9; i++) {
    const slot = quickBuySlot({ ...event, code: (i % 2 ? 'Digit' : 'Numpad') + i });
    assert.equal(slot, i);
    assert.ok(ui.purchase('wool', false, slot).ok);
    assert.equal(ui.side.slots[i - 1], 'wool');
    assert.ok(ui.side.slots.includes('sword'));
  }
  assert.equal(ui.side.inventory.wool, 144);
  assert.equal(ui.side.inventory.resources.iron, 0);
  ui.dispose();
});

test('a knockback final shows both Void and Final Kill, a bed loss becomes a separate banner', () => {
  const ui = new BedwarsControls(new BedwarsMatch({ bot: false }));
  assert.match(matchMessage({ type: 'death', team: 'red', void: true, final: true, killer: 'blue', tick: 20 }), /Void.*Final Kill/);
  const pos = ui.sim.map.bases.blue.bed[0];
  ui.sim.world.removeBlock(pos.x, pos.y, pos.z);
  assert.equal(ui.notices[0].banner, true);
  assert.match(ui.notices[0].text, /BETT ZERSTÖRT/);
  ui.dispose();
});
