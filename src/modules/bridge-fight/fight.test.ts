import test from 'node:test';
import assert from 'node:assert/strict';
import { getMouseOver } from '../../core/physics/mc189';
import { useAppStore } from '../../core/storage/appStore';
import { defaults, FightRun } from './engine';

test('blocker hits a placed block, drops sprint and jumps after a bypass window', () => {
  const run = new FightRun({ ...defaults, bot: 'blocker', blockLimit: 1 }, () => ({ useClicks: 4, useHeld: true }));
  const { player, entities: [bot], world } = run.sim;
  run.onInput({ kind: 'down', action: 'hotbar2' });
  player.pitch = 28;
  bot.posZ = 7.5;
  run.advance(500);
  assert.ok(bot.isSprinting && world.getBlock(0, 1, 3));
  player.pitch = 48;
  run.advance(250);
  assert.ok(bot.isCollidedHorizontally && !bot.isSprinting);
  assert.equal(run.placed, 1);
  assert.equal(run.remaining, 0);
  run.advance(500);
  assert.ok(bot.posY > 1);
  player.posY = -7;
  run.advance(50);
  assert.equal(run.losses, 1);
  assert.equal(run.slot, 'sword');
  assert.equal(run.remaining, 1);
  assert.equal(run.blocks.value, 1);
  assert.equal(run.sim.world.getBlock(0, 1, 3), undefined);
  assert.ok(run.lastFailClip?.frames.some(frame => frame.blockDeltas.length === 1));
});

test('angled sprint hit knocks the opponent into the void, ends at five wins', () => {
  let attack = 0;
  const run = new FightRun({ ...defaults, bot: 'trade-hold', mode: 'first-to-5' }, () => ({ attackClicks: attack }));
  for (let round = 1; round <= 5; round++) {
    const { player, entities: [bot] } = run.sim;
    bot.posX = 0.95;
    bot.posZ = player.posZ + 2;
    player.yaw = -15;
    player.serverSprintState = player.isSprinting = true;
    attack = 1;
    run.advance(50);
    attack = 0;
    for (let i = 0; i < 45 && run.attempts < round; i++) run.advance(50);
    assert.equal(run.voidKills, round);
  }
  assert.ok(run.done);
  assert.equal(run.sprintRate, 100);
  assert.ok(run.hitDistances.value! > 1.5 && run.hitDistances.value! < 2);
  assert.equal(run.result('').metrics.custom?.voidKills, 5);
});

test('delayed hit keeps click distance after turning away', () => {
  const { settings } = useAppStore.getState();
  try {
    useAppStore.setState({ settings: { ...settings, simulatedPingMs: 100 } });
    const run = new FightRun(defaults, () => ({ attackClicks: 1 }));
    const { world, player, entities } = run.sim;
    entities[0].posZ = player.posZ + 2;
    const target = getMouseOver(world, player, entities);
    assert.ok(target.type === 'ENTITY');
    run.advance(50);
    player.yaw = 180;
    run.advance(50);
    assert.equal(run.hitDistances.value, null);
    run.advance(50);
    assert.equal(run.hitDistances.value, target.distance);
  } finally {
    useAppStore.setState({ settings });
  }
});

test('rush trades and first-to-10 stops on losses, endless continues across platform wins', () => {
  const run = new FightRun({ ...defaults, mode: 'first-to-10' }, () => ({}));
  for (let i = 0; i < 200 && !run.done; i++) run.advance(500);
  assert.ok(run.done && run.incoming >= 10 && run.losses === 10);
  const endless = new FightRun({ ...defaults, mode: 'endless', length: 36, width: 2, blockLimit: null }, () => ({}));
  for (let i = 0; i < 12; i++) {
    assert.ok(endless.sim.world.getBlock(1, 0, 35));
    assert.equal(endless.sim.world.getBlock(2, 0, 35), undefined);
    endless.sim.player.posZ = 37;
    endless.advance(50);
  }
  assert.equal(endless.wins, 12);
  assert.ok(!endless.done && endless.result('').metrics.custom?.endless);
});

test('timed mode preserves elapsed ticks across resets and excludes the unfinished round', () => {
  const run = new FightRun({ ...defaults, mode: 'timed' }, () => ({}));
  for (let i = 0; i < 1199; i++) run.advance(50);
  assert.ok(!run.done && run.attempts > 0);
  const rounds = run.attempts;
  run.advance(500);
  assert.ok(run.done);
  assert.equal(run.attempts, rounds);
  assert.equal(run.result('').durationMs, 60000);
});
