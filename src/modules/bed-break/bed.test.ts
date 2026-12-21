import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReplayAnnotations } from '../../core/analytics/replayAnnotator';
import { reconstructWorldAtTick, type TickInput } from '../../core/physics/mc189';
import { BedRun, defaults, type BedConfig } from './engine';

function breakBed(config: Partial<BedConfig>) {
  const r = new BedRun({ ...defaults, ...config }, () => ({ attackHeld: true }));
  const sim = r.sim;
  sim.subscribe(e => {
    if (e.type === 'blockBroken' && e.block.kind === 'wool')
      r.onInput({ kind: 'down', action: config.defense === 'wood' ? 'hotbar3' : 'hotbar2' });
  });
  while (r.ticks < 400 && !r.attempts) r.advance(50);
  assert.equal(r.wins, 1);
  const full = structuredClone(r.recorder.captureFullRun()!);
  const world = reconstructWorldAtTick(full, r.ticks);
  assert.equal(world.getBlock(0,1,3), undefined);
  assert.equal(world.getBlock(1,1,3), undefined);
  assert.equal(r.best, r.ticks);
  assert.equal(r.totalSwitch, 0);
  assert.equal(r.totalAir, 0);
  assert.equal(r.sim.world.getBlock(1,1,3)?.kind, 'bed_head');
  assert.ok(analyzeReplayAnnotations({ ...full, moduleId: 'bed-break' }).some(m => m.title === 'Bett zerstört'));
  return r;
}

test('all defense layers, exact bed timing, tool sets, efficiency and haste', () => {
  assert.equal(breakBed({ defense: 'wool' }).ticks, 16);
  assert.equal(breakBed({ shears: false }).ticks, 16);
  assert.equal(breakBed({ defense: 'wood' }).ticks, 31);
  assert.equal(breakBed({ defense: 'endstone' }).ticks, 33);
  const slow = breakBed({ defense: 'butterfly' });
  const fast = breakBed({ defense: 'butterfly', efficiency: 5, haste: 2 });
  assert.ok(fast.ticks < slow.ticks);
});

test('switching in progress loses ticks and jumping incurs a measured air penalty', () => {
  const r = new BedRun(defaults, () => ({ attackHeld: true }));
  r.advance(150);
  r.onInput({ action: 'hotbar2', kind: 'down' });
  r.advance(50);
  assert.equal(r.switchLoss, 3);
  assert.equal(r.recorder.captureFullRun()!.frames[3].metrics?.lostMiningTicks, 3);
  const air = new BedRun(defaults, () => ({ attackHeld: true }));
  for (let i=0; i<10; i++) {
    air.sim.player.onGround = false;
    air.sim.player.motionY = 0;
    air.advance(50);
  }
  assert.equal(air.airLoss, 5);
});

test('rush interrupts exposed players and stores a fail clip', () => {
  const r = new BedRun({ ...defaults, mode: 'block-in-pressure', rushSeconds: 1, goal: 'endless' },
    () => ({}));
  r.advance(500);
  r.advance(500);
  assert.equal(r.sim.entities[0].posZ, -9.5);
  assert.equal(r.sim.world.getBlock(0,1,2)?.kind, 'wool');
  while (!r.attempts && r.ticks < 100) r.advance(50);
  assert.equal(r.feedback, 'Bot-Treffer');
  assert.ok(r.lastFailClip);
  assert.equal(r.result('').metrics.custom?.endless, true);
});

test('build a physical three-sided block-in and roof, then break the bed under pressure', () => {
  let keys: TickInput = {};
  const r = new BedRun({ ...defaults, mode: 'block-in-pressure', rushSeconds: 1 }, () => keys);
  function act(yaw: number, pitch: number, input: TickInput = { useClicks: 1 }) {
    keys = input;
    Object.assign(r.sim.player, { yaw, pitch });
    r.advance(50);
  }
  for (const yaw of [90,-90,180]) {
    act(yaw,58);
    act(yaw,31);
  }
  assert.ok(!r.secured);
  act(180,40,{ jump: true });
  for (let i=0; i<4; i++) act(180,40,{});
  act(180,40);
  for (let i=0; i<7; i++) act(180,40,{});
  act(180,-55);
  assert.ok(r.secured);
  assert.equal(r.blocks, 16);
  for (let i=0; i<45; i++) act(0,40,{});
  r.onInput({ action: 'hotbar1', kind: 'down' });
  for (let i=0; i<30 && !r.attempts; i++) act(0,40,{ attackHeld: true });
  assert.equal(r.wins, 1);
  assert.equal(r.result('').events![0].meta!.blockIn, true);
});

test('both modes restore disabled legacy tools even with random defenses and retain custom tiers', () => {
  for (const mode of ['speed-break', 'block-in-pressure'] as const) {
    const run = new BedRun({ ...defaults, mode, defense: 'random', shears: false, pickaxe: 'none', axe: 'none' }, () => ({}));
    assert.deepEqual(run.items.slice(0, 5), ['shears', 'pickaxe_diamond', 'axe_iron', 'block', 'sword']);
    assert.equal(run.hotbar.items.length, 9);
    run.dispose();
  }
  const custom = new BedRun({ ...defaults, pickaxe: 'iron', axe: 'stone' }, () => ({}));
  assert.deepEqual(custom.items.slice(1, 3), ['pickaxe_iron', 'axe_stone']);
  custom.dispose();
});

test('default pressure hotbar mines wool and breaks the bed by hand without a cover prerequisite', () => {
  const run = new BedRun({ ...defaults, mode: 'block-in-pressure' },
    () => ({ attackHeld: true, useHeld: true }));
  assert.deepEqual(run.hotbar.items, ['shears', 'pickaxe', 'axe', 'blocks', 'sword', 'hand', 'hand', 'hand', 'hand']);
  assert.equal(run.hotbar.active, 4);
  const sim = run.sim;
  const broken: string[] = [];
  let wonAt = 0;
  sim.subscribe(e => {
    if (e.type !== 'blockBroken') return;
    broken.push(e.block.kind + ':' + e.toolType);
    if (e.isBed) wonAt = e.tick;
    else run.onInput({ action: 'hotbar9', kind: 'down' });
  });
  run.onInput({ action: 'hotbar1', kind: 'down' });
  run.advance(50);
  assert.ok(sim.breaking.progress!.curBlockDamageMP > 0);
  while (run.ticks < 50 && !run.attempts) run.advance(50);
  assert.deepEqual(broken, ['wool:shears', 'bed_foot:hand']);
  assert.equal(run.wins, 1);
  assert.equal(wonAt, run.ticks);
  assert.equal(run.result('').events![0].meta!.blockIn, false);
  run.dispose();
});
