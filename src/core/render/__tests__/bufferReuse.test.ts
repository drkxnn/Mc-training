import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { VoxelWorld } from '../../physics/mc189';
import { TrajectoryMeshes } from '../trajectoryMeshes';
import { VoxelMeshes } from '../voxelMeshes';

test('changing pearl arcs reuse one uploaded buffer and release it on growth or removal', () => {
  const arcs = new TrajectoryMeshes();
  const points = Array.from({ length: 225 }, (_, i) => ({ x: i, y: 0, z: 0 }));
  const update = (length: number) => arcs.sync([{ id: 'preview', points: points.slice(0, length), color: 0xffffff }]);
  update(30);
  const line = arcs.group.children[0].children[0];
  assert.ok(line instanceof THREE.Line);
  const original = line.geometry, attr = original.getAttribute('position');
  let released = 0;
  original.addEventListener('dispose', () => released++);
  for (let i = 0; i < 300; i++) {
    points[2].x = i;
    const length = i % 36 + 2;
    update(length);
    assert.equal(line.geometry.getAttribute('position'), attr);
    assert.equal(attr.getX(2), length > 2 ? i : Math.max(2, i - 1));
    assert.equal(line.geometry.drawRange.count, length);
  }
  assert.equal(released, 0);
  update(225);
  assert.equal(released, 1);
  assert.notEqual(line.geometry, original);
  assert.equal(line.geometry.getAttribute('position').getX(224), 224);
  line.geometry.addEventListener('dispose', () => released++);
  update(1);
  assert.equal(line.visible, false);
  arcs.sync([]);
  assert.equal(arcs.group.children.length, 0);
  arcs.dispose();
  assert.equal(released, 2);
});

test('world changes batch full uploads and disconnect the previous world, even before a draw', () => {
  const layer = new VoxelMeshes();
  const first = new VoxelWorld(), second = new VoxelWorld();
  for (let i = 0; i < 1000; i++) first.setBlock(i, 0, 0);
  layer.syncWorld(first);
  const [faces, lines] = layer.group.children;
  assert.ok(faces instanceof THREE.InstancedMesh && lines instanceof THREE.LineSegments);
  assert.equal(faces.instanceMatrix.updateRanges.length, 1);
  assert.equal(lines.geometry.getAttribute('position').updateRanges.length, 1);
  for (let i = 0; i < 50; i++) second.setBlock(i, 1, 0);
  layer.syncWorld(second);
  first.setBlock(0, 4, 1);
  assert.equal(faces.count, 50);
  second.setBlock(0, 2, 0);
  assert.equal(faces.count, 51);
  assert.equal(faces.instanceMatrix.updateRanges[0].count, 50 * 16);
  layer.dispose();
  second.setBlock(0, 3, 0);
  assert.equal(layer.group.children.length, 0);
});
