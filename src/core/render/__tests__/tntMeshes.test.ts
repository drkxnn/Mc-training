import assert from 'node:assert/strict';
import test from 'node:test';
import { Mesh } from 'three';
import { PrimedTnt, VoxelWorld } from '../../physics/mc189';
import { TntMeshes } from '../tntMeshes';

test('TNT interpolates, flashes, swells and releases each material on reset', () => {
  const meshes = new TntMeshes();
  const t = new PrimedTnt(1, { x: 0, y: 1, z: 2 }, () => 0);
  t.tick(new VoxelWorld());
  meshes.sync([t], 0.5);
  const mesh = meshes.group.children[0];
  assert.ok(mesh instanceof Mesh);
  assert.equal(mesh.position.y, (t.prevPosY + t.posY) / 2 + 0.5);
  assert.equal(mesh.material.emissive.r, 0);
  t.fuse = 0;
  meshes.sync([t], 1);
  assert.equal(mesh.scale.x, 1.3);
  assert.equal(mesh.material.emissive.r, 0.8);
  let releases = 0;
  mesh.material.addEventListener('dispose', () => releases++);
  mesh.geometry.addEventListener('dispose', () => releases++);
  meshes.sync([], 0);
  assert.equal(meshes.group.children.length, 0);
  assert.equal(releases, 1);
  meshes.dispose();
  assert.equal(releases, 2);
});
