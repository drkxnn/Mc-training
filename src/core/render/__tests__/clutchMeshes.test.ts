import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh } from 'three';
import { ladderBlock, VoxelWorld, WATER, SOURCE_HEIGHT } from '../../physics/mc189';
import { VoxelMeshes } from '../voxelMeshes';

test('water and ladder survive instance growth, replacements, reset and dispose', () => {
  const meshes = new VoxelMeshes();
  const world = new VoxelWorld().setBlock(0, 1, 0, WATER).setBlock(2, 1, 0, ladderBlock('west'));
  meshes.syncWorld(world);
  const [, , water, ladder] = meshes.group.children;
  assert.ok(water instanceof Mesh && ladder instanceof Group);
  assert.ok(water.material.transparent && water.material.opacity < 1);
  assert.equal(water.scale.y, SOURCE_HEIGHT);
  assert.equal(ladder.children.length, 6);
  assert.equal(ladder.position.x, 2.9375);
  let count = 0;
  const rail = ladder.children[0];
  assert.ok(rail instanceof Mesh);
  for (const disposable of [water.geometry, water.material, rail.material]) {
    disposable.addEventListener('dispose', () => count++);
  }
  for (let i = 0; i < 80; i++) world.setBlock(i, 0, 0);
  assert.equal(meshes.group.children.length, 4);
  world.setBlock(0, 1, 0);
  assert.equal(water.parent, null);
  meshes.syncWorld(new VoxelWorld());
  assert.equal(ladder.parent, null);
  world.setBlock(0, 1, 0, WATER);
  assert.equal(meshes.group.children.length, 2);
  meshes.dispose();
  assert.equal(count, 3);
  assert.equal(meshes.group.children.length, 0);
});
