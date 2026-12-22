import test from 'node:test';
import assert from 'node:assert/strict';
import { BedwarsMatch, teamWool } from '../../core/physics/mc189/bedwars';
import { generatorLabel } from '../../core/render/bedwarsMeshes';
import { VoxelMeshes } from '../../core/render/voxelMeshes';
import { BedwarsControls } from './controls';

test('normal input opens the correct NPC, selects purchased gear, and never buys beyond reach', () => {
  const match = new BedwarsMatch({ bot: false });
  const ui = new BedwarsControls(match);
  match.player.yaw = 90;
  ui.onInput({ kind: 'down', code: 'Mouse2', action: 'useItem' });
  assert.equal(ui.menu, 'shop');
  ui.side.inventory.resources.iron = 8;
  ui.purchase('wool', true, 6);
  assert.equal(ui.hotbar.items[5], 'wool');
  assert.equal(ui.hotbar.counts![5], 32);
  ui.closeMenu();
  ui.onInput({ kind: 'down', code: 'KeyU', action: null });
  assert.equal(ui.menu, 'upgrades');
  ui.closeMenu();
  ui.onInput({ kind: 'down', code: 'KeyF', action: 'hotbar6' });
  assert.equal(ui.hotbar.active, 6);
  ui.onInput({ kind: 'wheel', code: 'WheelUp', action: null });
  assert.equal(ui.hotbar.active, 5);
  match.player.posZ = .5;
  ui.onInput({ kind: 'down', code: 'KeyE', action: 'inventory' });
  assert.equal(ui.menu, 'inventory');
  assert.equal(ui.purchase('wool', false).ok, false);
  ui.dispose();
});

test('team colors survive placed rendering and generator labels use the simulation clock', () => {
  const match = new BedwarsMatch({ bot: false });
  const meshes = new VoxelMeshes();
  const pos = match.map.bases.red.bed[0];
  const blue = teamWool('blue'), red = teamWool('red');
  assert.notEqual(meshes.blockColor(pos, blue, true), meshes.blockColor(pos, red, true));
  for (const preset of ['modern-clean', 'flat-toon', 'competitive', 'mc-classic', 'warm-stylized'] as const) {
    meshes.apply(preset, 1, true);
    meshes.syncWorld(match.world);
    assert.equal(meshes.blockColor(pos, red, true), red.tint);
  }
  const gen = match.generators.find(g => g.resource === 'diamond')!;
  assert.match(generatorLabel(gen, 599), /1 s/);
  assert.match(generatorLabel(gen, 600), /30 s/);
  assert.match(generatorLabel({ ...gen, count: 4 }, 620), /Voll/);
  meshes.dispose();
});
