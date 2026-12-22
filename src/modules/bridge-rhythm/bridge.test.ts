import assert from 'node:assert/strict';
import test from 'node:test';
import type { TickInput } from '../../core/physics/mc189';
import { useAppStore } from '../../core/storage/appStore';
import { defaults } from './configStore';
import { BridgeRun, resetCode } from './engine';
import { distances } from './types';

test('straight and diagonal races finish on the platform at each distance', () => {
  for (const axis of ['straight', 'diagonal'] as const) {
    for (const distance of distances) {
      let input: TickInput = { sneak: true, moveForward: -1 };
      const run = new BridgeRun({ ...defaults, mode: 'target-race', raceEndless: false, axis, distance }, () => input);
      run.advance(200);
      assert.equal(run.raceStart, undefined);
      input = { ...input, useHeld: true };
      for (let i = 0; i < 2000 && !run.done; i++) run.advance(50);
      assert.equal(run.done, true);
      assert.equal(run.falls, 0);
      assert.equal(run.bestMs, run.raceMs);
      assert.equal(run.averages.speed, distance * 1000 / run.raceMs);
      assert.equal(run.result('').metrics.custom?.raceMs, run.raceMs);
      run.dispose();
    }
  }
});

test('edge, placement, release, beat and attempt boundaries use physics timestamps', () => {
  let input: TickInput = { sneak: true, moveForward: -1 };
  const run = new BridgeRun({ ...defaults, mode: 'paced-bridge' }, () => input);
  for (let i = 0; i < 15; i++) run.advance(50);
  input = { sneak: true, useClicks: 1 };
  run.advance(50);
  assert.equal(run.last?.edgeToPlaceMs, 100);
  assert.equal(run.last?.beatDeltaMs, 50);
  input = {};
  run.advance(50);
  assert.equal(run.last?.placeToUnsneakMs, 50);
  assert.equal(run.last?.sneakDurationMs, 800);
  const old = run.sim;
  run.reset();
  assert.notEqual(old, run.sim);
  assert.equal(run.sim.world.getBlock(0, 0, -1), undefined);
  assert.equal(run.streak, 0);
  assert.equal(run.bestStreak, 1);
  assert.equal(run.blocks.length, 1);
  assert.notEqual(resetCode({ ...useAppStore.getState().keybinds, sprint: 'KeyR' }), 'KeyR');
});

test('early release, missed clicks, collisions and unguarded falls', () => {
  for (const sneak of [true, false]) {
    let input: TickInput = { sneak, moveForward: -1 };
    const run = new BridgeRun(defaults, () => input);
    if (sneak) for (let i = 0; i < 15; i++) run.advance(50);
    input = { moveForward: -1 };
    for (let i = 0; i < 50 && !run.falls; i++) run.advance(50);
    assert.equal(run.falls, 1);
    assert.match(run.lastFall, sneak ? /UNSNEAK_VOR_PLACE \(-\d+ ms\)/ : /NICHT_GESNEAKT_AN_KANTE/);
    assert.equal(run.sim.player.posY, 1);
    input = { useClicks: 1 };
    run.advance(50);
    assert.equal(run.lastError, 'BLOCK_KOLLIDIERT_MIT_SPIELER');
    run.sim.player.pitch = run.sim.player.prevPitch = 0;
    run.advance(50);
    assert.equal(run.lastError, 'KLICK_INS_LEERE (NO_TARGET)');
  }
});

test('endless free-bridge and target-race do not auto-terminate and tag endless metadata', () => {
  const freeRun = new BridgeRun({ ...defaults, mode: 'free-bridge', goal: 'endless' }, () => ({}));
  for (let i = 0; i < 1300; i++) freeRun.advance(50);
  assert.equal(freeRun.done, false);
  assert.equal(freeRun.isEndless, true);
  assert.equal(freeRun.result('').metrics.custom?.endless, true);
  freeRun.dispose();

  const raceEndless = new BridgeRun({ ...defaults, mode: 'target-race', raceEndless: true }, () => ({}));
  for (let i = 0; i < 1300; i++) raceEndless.advance(50);
  assert.equal(raceEndless.done, false);
  assert.equal(raceEndless.isEndless, true);
  assert.equal(raceEndless.result('').metrics.custom?.endless, true);
  raceEndless.dispose();

  const fixedRace = new BridgeRun({ ...defaults, mode: 'target-race', raceEndless: false }, () => ({}));
  assert.equal(fixedRace.isEndless, false);
  assert.equal(fixedRace.result('').metrics.custom?.endless, undefined);
  fixedRace.dispose();
});
