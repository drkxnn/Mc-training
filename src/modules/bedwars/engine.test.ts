import test from 'node:test';
import assert from 'node:assert/strict';
import { modeOf, reportFor } from '../../core/analytics/runReport';
import { MAX_FULL_TICKS, reconstructWorldAtTick, TICK_MS, TickRecorder } from '../../core/physics/mc189';
import { BedwarsMatch, defenseCells, teamWool } from '../../core/physics/mc189/bedwars';
import { TrainingController } from '../../core/render/trainingController';
import { useAppStore } from '../../core/storage/appStore';
import { matchRecording, prepareDraft } from '../../core/storage/replayDraft';
import { previewsFor } from '../../core/ui/modeCatalog';
import { configuredMode } from '../../core/ui/modeConfig';
import { controlsFor } from '../../core/ui/modeControls';
import { timeLabel } from '../replays/engine';
import { BedwarsRun, defaults } from './engine';

test('BedWars hub offers three independent variants and only allows known match settings', () => {
  assert.deepEqual(previewsFor('bedwars').map(m => m.title),
    ['Classic Rush 1v1', 'Standard Arena 1v1', 'Rematch / Endless Duels']);
  const fields = controlsFor('bedwars', 'classic-rush');
  const bot = fields.find(f => f.key === 'skill');
  assert.ok(bot?.kind === 'choice' && bot.choices.length === 5);
  assert.deepEqual(configuredMode('bedwars', 'classic-rush',
    { autoRematch: true, mode: 'endless-duels', bot: false, speed: 'fake', arena: 'bad', skill: 0 }), defaults);
  assert.equal(configuredMode('bedwars', 'standard-arena').arena, 'standard');
  assert.equal(configuredMode('bedwars', 'endless-duels').autoRematch, false);
  const option = configuredMode('bedwars', 'endless-duels',
    { skill: 'pro', speed: 'slow', defense: true, autoRematch: true, arena: 'standard' });
  const run = new BedwarsRun(option, () => ({}));
  assert.equal(run.sim.map.id, 'standard');
  assert.equal(run.sim.macro?.skill, 'pro');
  assert.equal(run.autoRematch, true);
  assert.equal(run.sim.generators[0].interval, 25);
  for (const p of defenseCells(run.sim.map.bases.blue)) assert.ok(run.sim.world.isPlaced(p.x, p.y, p.z));
  assert.equal(run.hasValidAttempt, false);
  run.advance(50);
  assert.equal(run.result('').metrics.custom?.outcome, 'stopped');
  run.dispose();
});

test('winning result, spent and looted iron and replay markers agree with actual mining and final hit', () => {
  const run = new BedwarsRun(defaults, () => ({}));
  const { sim } = run, red = sim.sides.red.actor;
  for (let i = 0; i < 40; i++) sim.stepTick();
  assert.ok(run.purchase('wool', false).ok);
  // Start the encounter at an exposed enemy bed. Both actions still use the real raycasts.
  sim.player.posZ = sim.player.prevPosZ = 12.5;
  sim.player.pitch = 31;
  for (let i = 0; i < 18 && sim.sides.red.bedAlive; i++) sim.stepTick({ attackHeld: true });
  const bedTick = sim.tickCount;
  assert.equal(sim.sides.red.bedAlive, false);
  sim.player.pitch = 0;
  red.posZ = red.prevPosZ = sim.player.posZ + 2;
  red.damageTaken = 19;
  sim.stepTick({ attackClicks: 1 });
  assert.equal(sim.winner, 'blue');
  const end = sim.tickCount;
  run.advance(500);
  assert.equal(sim.tickCount, end);
  const result = run.result('start'), stats = result.metrics.custom!;
  assert.equal(modeOf(result), 'classic-rush');
  assert.equal(result.durationMs, end * TICK_MS);
  assert.equal(result.metrics.accuracyPercent, 100);
  assert.equal(stats.bedBreakMs, bedTick * TICK_MS);
  assert.deepEqual([stats.outcome, stats.kills, stats.deaths, stats.finals], ['win', 1, 0, 1]);
  assert.deepEqual([stats.collected_iron, stats.spent_iron, stats.looted_iron], [4, 4, 4]);
  const report = reportFor(result);
  assert.deepEqual(report.cards[0], ['Ergebnis', 'Sieg']);
  assert.notEqual(report.cards[1][1], report.extra[0][1]);
  assert.deepEqual(report.cards[3], ['Final Kill', 'Ja']);
  run.dispose();
  const replay = structuredClone(prepareDraft({ moduleId: 'bedwars', recorder: run.recorder }));
  assert.deepEqual(replay.annotations.map(m => [m.tick, m.title]),
    [[bedTick, 'Rotes Bett zerstört'], [end, 'Final Kill · Blau']]);
  assert.deepEqual(replay.annotations.map(m => m.matchEvent), ['bed', 'kill']);
  assert.equal(timeLabel(47), '00:02.35');
  assert.equal(replay.frames[bedTick - 1].blockDeltas.length, 2);
  assert.equal(replay.frames.at(-1)?.entities[0].alive, false);
  assert.equal(replay.frames[39].metrics?.bedwars?.resources.iron, 4);
  assert.equal(replay.frames[40].metrics?.bedwars?.resources.iron, 0);
  assert.equal(replay.frames.at(-1)?.metrics?.bedwars?.held, 'wood_sword');
  assert.equal(replay.fixtures!.generators.length, 8);
  for (const { x, y, z } of replay.fixtures!.bases.red.bed) {
    assert.ok(reconstructWorldAtTick(replay, bedTick - 1).getBlock(x, y, z));
    assert.equal(reconstructWorldAtTick(replay, bedTick).getBlock(x, y, z), undefined);
  }
});

test('real bot match records its entire bridge, bed loss, death and match end on the final simulation tick', () => {
  const run = new BedwarsRun(defaults, () => ({}));
  const { sim } = run;
  for (let i = 0; !run.done && i < 300; i++) run.advance(500);
  assert.equal(sim.winner, 'red');
  const result = run.result('start');
  const replay = prepareDraft({ moduleId: 'bedwars', recorder: run.recorder });
  assert.equal(result.metrics.custom?.outcome, 'loss');
  assert.equal(result.metrics.custom?.bedLostMs, sim.sides.red.stats.bedBreakTick! * TICK_MS);
  assert.equal(result.metrics.custom?.deaths, 1);
  assert.equal(reportFor(result).extra.find(([k]) => k === 'Treffergenauigkeit')?.[1], '–');
  assert.equal(replay.durationTicks, sim.tickCount);
  assert.equal(replay.annotations.find(a => a.title === 'Blaues Bett zerstört')?.tick, sim.sides.red.stats.bedBreakTick);
  assert.equal(replay.annotations.find(a => a.title === 'Final Kill · Rot')?.tick, sim.tickCount);
  assert.ok(replay.frames.at(-1)?.events.some(e => e.kind === 'matchEnd'));
  assert.ok(replay.frames.some(f => f.breaking));
  const reconstructed = reconstructWorldAtTick(replay, sim.tickCount);
  let placements = 0;
  sim.world.forEachBlock(({ x, y, z }, block) => {
    if (sim.world.isPlaced(x, y, z)) {
      placements++;
      assert.ok(reconstructed.isPlaced(x, y, z));
      assert.equal(reconstructed.getBlock(x, y, z)?.tint, block.tint);
    }
  });
  assert.ok(placements >= 16);
  run.dispose();
});

test('ordinary void kill, five-second absence and respawn remain distinct from final kills', () => {
  const run = new BedwarsRun(defaults, () => ({}));
  const { sim } = run, red = sim.sides.red;
  red.lastHitTick = 0;
  red.actor.posY = -13;
  for (let i = 0; i < 101; i++) sim.stepTick();
  assert.equal(run.done, false);
  assert.equal(run.side.stats.kills, 1);
  assert.equal(run.side.stats.finals, 0);
  const replay = prepareDraft({ moduleId: 'bedwars', recorder: run.recorder });
  assert.equal(replay.annotations[0].title, 'Kill · Blau');
  assert.equal(replay.annotations[0].tick, 1);
  assert.equal(replay.frames[99].entities[0].alive, false);
  assert.ok(replay.frames[100].events.some(e => e.kind === 'respawn'));
  assert.equal(replay.frames[100].entities[0].alive ?? true, true);
  run.dispose();
});

test('match recorder retains the first block and event past the normal five-minute window', () => {
  const sim = new BedwarsMatch({ bot: false });
  const recorder = new TickRecorder({ fullRun: 'match', rollingBuffer: false });
  recorder.attach(sim);
  sim.world.setBlock(0, 1, 9, teamWool('blue'), true);
  recorder.recordEvent({ kind: 'kill', tick: 1, label: 'Kill' });
  for (let i = 0; i <= MAX_FULL_TICKS; i++) sim.stepTick();
  recorder.annotate({ spacingHit: true });
  sim.world.removeBlock(0, 1, 9);
  sim.stepTick();
  const full = recorder.captureFullRun()!;
  assert.equal(full.durationTicks, MAX_FULL_TICKS + 2);
  assert.equal(full.truncated, false);
  assert.equal(full.frames[0].events[0].kind, 'kill');
  assert.ok(full.frames.at(-2)?.metrics?.spacingHit);
  assert.equal(reconstructWorldAtTick(full, 0).isPlaced(0, 1, 9), false);
  assert.equal(reconstructWorldAtTick(full, 1).isPlaced(0, 1, 9), true);
  assert.equal(reconstructWorldAtTick(full, full.durationTicks).isPlaced(0, 1, 9), false);
  recorder.dispose();
});

test('synchronous mouse release publishes one complete result, even if IndexedDB is unavailable', async t => {
  const controller = new TrainingController(read => new BedwarsRun(defaults, read));
  const { run } = controller;
  run.advance(100);
  const submitted = t.mock.method(useAppStore.getState(), 'addSession', () => {});
  const cancel = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    if (cancel) globalThis.cancelAnimationFrame = cancel;
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
    run.dispose();
  });
  const reports: (string | undefined)[] = [];
  // The actual CanvasPointerLock calls its change handler inside release().
  Object.assign(controller, {
    phase: 'running',
    renderer: { pointerLock: { release: () => controller['lockChanged'](false) } },
    notify: () => reports.push(controller.saved ? controller.result?.id : undefined),
  });
  controller.finish();
  controller.finish();
  assert.equal(submitted.mock.callCount(), 1);
  assert.deepEqual(reports, [controller.result!.id]);
  const recording = matchRecording(run.recorder)!;
  assert.equal(await recording.saved, false);
  assert.equal(prepareDraft({ moduleId: 'bedwars', recorder: run.recorder }), recording.replay);
  assert.equal(recording.replay.frames.length, run.sim.tickCount);
});
