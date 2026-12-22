import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, createArena } from '../../core/scenarios/arena';
import { examples } from '../../core/scenarios/examples';
import { parseScenario, validateScenarioHeadless } from '../../core/scenarios/validator';
import { useAppStore } from '../../core/storage/appStore';
import { step, validStep } from '../../core/playlists/model';
import { BlueprintEditor, newBlueprint, paint, zone } from './blueprintEditor';
import { pick } from './editorScene';
import { ScenarioRunner } from './engine';

const look = { yaw: 390, pitch: 25 };
const origin = { x: 0, y: 0, z: 0 };
const top = { pos: origin, face: 'UP' } as const;

test('ray picks existing blocks or empty grid, handles face placement, removal, history and JSON overlays', () => {
  const b = structuredClone(examples[0]);
  const model = new BlueprintEditor(b);
  const sim = createArena(b);
  sim.player.pitch = 90;
  assert.deepEqual(pick(sim, 0), top);
  sim.player.posX = 2.5;
  assert.deepEqual(pick(sim, 0), { pos: { x: 2, y: 0, z: 0 } });
  model.choose('block', 'ladder');
  model.apply({ pos: origin, face: 'EAST' }, false, look);
  assert.equal(buildWorld(model.draft.world).getBlock(1,0,0)?.facing, 'east');
  model.apply({ pos: { x: 0, y: 0, z: 3 }, face: 'UP' }, true, look);
  assert.equal(buildWorld(model.draft.world).getBlock(0,0,3), undefined);
  model.undo();
  assert.ok(buildWorld(model.draft.world).getBlock(0,0,3));
  model.redo();
  const saved = parseScenario(JSON.stringify(model.draft));
  assert.ok(saved.ok);
  assert.equal(buildWorld(saved.value.world).getBlock(0,0,3), undefined);
  assert.equal(buildWorld(saved.value.world).getBlock(1,0,0)?.facing, 'east');
  model.undo();
  model.change({ name: 'Anderer Entwurf' });
  assert.equal(model.canRedo, false);
  assert.deepEqual(b, examples[0]);
});

test('one undo reverts an entire inclusive fill, huge selections are refused before expansion', () => {
  const model = new BlueprintEditor(newBlueprint());
  const original = model.draft;
  model.choose('fill', 'obsidian');
  model.apply({ pos: { x: 5, y: 2, z: 4 } }, false, look);
  assert.equal(model.draft, original);
  model.apply({ pos: { x: 3, y: 0, z: 3 } }, false, look);
  assert.equal(model.draft.world.blocks?.filter(c => c.block === 'obsidian').length, 18);
  model.undo();
  assert.equal(model.draft, original);
  model.redo();
  assert.ok(validateScenarioHeadless(model.draft).ok);
  assert.throws(() => paint(original.world, zone(origin, { x: 256, y: 256, z: 256 }), 'solid'), /16000/);
});

test('player and bot take cell centers, look angles and bot settings, zones use exclusive upper bounds', () => {
  const model = new BlueprintEditor(newBlueprint());
  model.choose('player');
  model.apply(top, false, look);
  assert.deepEqual(model.draft.world.playerSpawn, { x: .5, y: 1, z: .5, yaw: 30, pitch: 25 });
  model.choose('bot');
  model.bot = { type: 'approach', speed: .6, smartBotAi: true, botStartDelaySec: 3 };
  model.apply({ pos: { x: -1, y: 0, z: 4 }, face: 'WEST' }, false, look);
  assert.deepEqual(model.draft.entities.bots[0], { ...model.bot, spawn: { x: -.5, y: 1, z: 4.5, yaw: 30, pitch: 25 } });
  for (const t of ['goal','grid'] as const) {
    model.choose(t);
    model.apply({ pos: { x: 1, y: 0, z: 4 }, face: 'UP' }, false, look);
    model.apply({ pos: { x: 0, y: 0, z: 5 }, face: 'UP' }, false, look);
  }
  assert.deepEqual(model.draft.rules.goalZone, { min: { x: 0, y: 1, z: 4 }, max: { x: 2, y: 2, z: 6 } });
  assert.deepEqual(model.draft.entities.gridTargets?.zone, model.draft.rules.goalZone);
  const store = useAppStore.getState();
  store.saveScenario(model.draft);
  const saved = useAppStore.getState().scenarios.find(s => s.id === model.draft.id)!;
  assert.deepEqual(saved, model.draft);
  assert.ok(validStep(step('custom-scenarios', saved.name, saved.id)));
  store.deleteScenario(saved.id);
});

test('test run scores stable ground on a goal and cannot mutate the editor draft', () => {
  const model = new BlueprintEditor(newBlueprint());
  model.apply({ pos: { x: 0, y: 0, z: 2 } }, false, look);
  model.apply({ pos: { x: 0, y: 0, z: 3 } }, false, look);
  model.change({ rules: { ...model.draft.rules, mode: 'target_count', targetCount: 1 } });
  const before = JSON.stringify(model.draft);
  const run = new ScenarioRunner(model.draft, () => ({ moveForward: 1 }));
  run.advance(500);
  run.advance(500);
  assert.equal(run.wins, 1);
  assert.ok(run.done);
  run.sim.world.removeBlock(0,0,2);
  run.dispose();
  assert.equal(JSON.stringify(model.draft), before);
  assert.ok(model.canUndo);
});
