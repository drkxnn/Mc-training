import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  BEDWARS_FIREBALL_PROFILE, createFlatArena, ENDSTONE, LivingEntityState, Mc189Simulation, PrimedTnt, WOOD_PLANKS, WOOL,
  type Vec3,
} from '../../physics/mc189';
import { bowStage, HeldPose } from '../viewmodel';
import { HeldModels } from '../heldModels';
import { ImpactParticles } from '../impactParticles';
import { Horizon } from '../spatialDepth';
import { VoxelMeshes } from '../voxelMeshes';
import { voxelTexture } from '../voxelTextures';

test('six-tick swing, combined block-hit and equip interpolation only advance with simulation time', () => {
  const sim = new Mc189Simulation(), pose = new HeldPose();
  sim.tickCount = 1;
  pose.update(sim, 'sword');
  const idle = pose.matrix.clone();
  assert.ok(Math.abs(idle.elements[0] - .4 * Math.SQRT1_2) < 1e-6);
  sim.swingTick = sim.tickCount;
  sim.tickCount += 2;
  pose.update(sim, 'sword');
  const swing = pose.matrix.clone();
  assert.ok(swing.elements[12] < idle.elements[12]);
  sim.player.isBlocking = true;
  pose.update(sim, 'sword');
  const blockHit = pose.matrix.clone();
  assert.ok(!blockHit.equals(swing));
  sim.tickCount += 4;
  pose.update(sim, 'sword');
  assert.ok(!pose.matrix.equals(blockHit));
  const tip = new THREE.Vector3(0, 1.6, 0).applyMatrix4(pose.matrix);
  assert.ok(tip.x < 0 && tip.z < 0);
  sim.player.isBlocking = false;
  pose.update(sim, 'sword');
  assert.ok(idle.equals(pose.matrix));
  for (let i = 1; i <= 6; i++) {
    sim.tickCount++;
    sim.renderPartialTicks = .5;
    pose.update(sim, 'bow');
    const before = pose.matrix.clone();
    pose.update(sim, 'bow');
    assert.ok(pose.matrix.equals(before));
    assert.equal(pose.item, i < 3 ? 'sword' : 'bow');
    if (i === 1) assert.ok(Math.abs(before.elements[13] + .64) < 1e-5);
  }
  sim.renderPartialTicks = 1;
  pose.update(sim, 'bow');
  assert.ok(pose.matrix.equals(idle));
});

test('draw thresholds, full-charge tremor and string endpoints track the nocked arrow in 3D', () => {
  assert.deepEqual([0, 1, 13, 14, 17, 18, 30].map(bowStage), [0, 1, 1, 2, 2, 3, 3]);
  const sim = new Mc189Simulation(), pose = new HeldPose(), models = new HeldModels();
  const bow = models.get('bow');
  sim.player.isDrawingBow = true;
  let previousNock = 0;
  for (const ticks of [1, 14, 21]) {
    sim.player.bowChargeTicks = ticks;
    pose.update(sim, 'bow');
    bow.draw!(pose.stage, pose.charge);
    const arrow = bow.root.children.at(-1)!;
    assert.ok(arrow.visible && arrow.position.x > previousNock);
    previousNock = arrow.position.x;
    for (const index of [2, 4]) {
      const cord = bow.root.children[index];
      cord.updateMatrix();
      const nock = new THREE.Vector3(0, index === 2 ? .5 : -.5, 0).applyMatrix4(cord.matrix);
      assert.ok(nock.distanceTo(arrow.position) < 1e-6);
    }
  }
  assert.equal(pose.charge, 1);
  const a = pose.matrix.clone();
  sim.renderPartialTicks = .5;
  pose.update(sim, 'bow');
  assert.ok(!pose.matrix.equals(a));
  assert.ok(Math.abs(pose.matrix.elements[13] - a.elements[13]) < .01);
  models.dispose();
});

test('the classic atlas, directional intensities and outlines survive live changes without a world rebuild', () => {
  const map = voxelTexture('atlas');
  assert.equal(map.magFilter, THREE.NearestFilter);
  assert.equal(map.minFilter, THREE.NearestFilter);
  assert.equal(map.image.width, 16);
  const rows = new Set<string>();
  for (let i = 0; i < map.image.height / 16; i++)
    rows.add(String((map.image.data as Uint8Array).slice(i * 1024, (i + 1) * 1024)));
  assert.equal(rows.size, map.image.height / 16);
  map.dispose();
  const layer = new VoxelMeshes();
  layer.syncWorld(createFlatArena(0).setBlock(1, 0, 0, WOOL).setBlock(2, 0, 0, WOOD_PLANKS).setBlock(3, 0, 0, ENDSTONE));
  const [faces, lines] = layer.group.children;
  assert.ok(faces instanceof THREE.InstancedMesh && lines instanceof THREE.LineSegments);
  layer.apply('mc-classic', 1.2, false);
  assert.equal(new Set(Array.from(faces.geometry.getAttribute('tileIndex').array).slice(0, 4)).size, 4);
  const shades = new Set(Array.from(faces.geometry.getAttribute('color').array as Float32Array, n => Math.round(n * 100)));
  assert.deepEqual(shades, new Set([100, 82, 68, 52]));
  const scene = new THREE.Scene(), sky = new Horizon();
  for (const preset of ['flat-toon', 'modern-clean', 'mc-classic', 'competitive', 'warm-stylized'] as const) {
    for (const dark of [true, false]) {
      sky.apply(scene, preset, dark);
      assert.equal(!!scene.fog, preset !== 'competitive' && preset !== 'flat-toon');
      for (let thickness = 0; thickness <= 3; thickness++) {
        layer.apply(preset, thickness, dark);
        assert.equal(lines.material.visible, thickness !== 0);
        assert.equal(lines.material.opacity, thickness / 3);
        assert.equal(faces.count, 4);
      }
    }
  }
  sky.dispose();
  layer.dispose();
});

test('pooled sparks and crosses honor the original hit ray across an RTT and clear on a new run', () => {
  const effects = new ImpactParticles(() => 0xffffff);
  const cubes = effects.group.children[0];
  assert.ok(cubes instanceof THREE.InstancedMesh);
  const camera = new THREE.PerspectiveCamera();
  for (const crit of [false, true]) {
    const player = new LivingEntityState(.5, 1, .5, !crit);
    if (crit) player.fallDistance = 1;
    const target = new LivingEntityState(.5, 1, 3, true);
    const sim = new Mc189Simulation({ world: createFlatArena(4), player, entities: [target],
      profile: { simulatedPingMs: 100 } });
    const hits: Vec3[] = [];
    sim.subscribe(e => { if (e.type === 'attackHit') hits.push(e.hitVec); });
    effects.bind(sim);
    assert.equal(cubes.count, 0);
    sim.stepTick({ attackClicks: 1 });
    const ray = sim.target;
    assert.ok(ray.type === 'ENTITY');
    player.yaw = 155;
    for (let i = 0; i < sim.rttTicks; i++) sim.stepTick();
    assert.deepEqual(hits, [ray.hitVec]);
    effects.update(sim.tickCount, camera);
    assert.equal(cubes.count, crit ? 14 : 5);
    const pose = new THREE.Matrix4();
    cubes.getMatrixAt(0, pose);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(pose).distanceTo(ray.hitVec) < .1);
    effects.update(sim.tickCount + 20, camera);
    assert.equal(cubes.count, 0);
  }
  effects.dispose();
});

test('placed block shards, TNT and fireball rings use bounded reusable buffers that dispose cleanly', () => {
  let placed = false;
  const effects = new ImpactParticles((_pos, block, wasPlaced) => {
    assert.equal(block.kind, 'wool');
    placed = wasPlaced;
    return 0x0080ff;
  });
  const cubes = effects.group.children[0];
  assert.ok(cubes instanceof THREE.InstancedMesh);
  const geometry = cubes.geometry, camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  scene.add(effects.group);
  const world = createFlatArena(5).setBlock(0, 2, 2, WOOL, true);
  const sim = new Mc189Simulation({ world, player: new LivingEntityState(.5, 1, .5, true), toolType: 'shears' });
  effects.bind(sim);
  for (let i = 0; i < 5; i++) sim.stepTick({ attackHeld: true, attackClicks: i === 0 ? 1 : 0 });
  effects.update(sim.tickCount, camera);
  assert.ok(placed);
  assert.equal(cubes.count, 11);
  const tint = new THREE.Color();
  cubes.getColorAt(0, tint);
  assert.ok(tint.b > tint.g && tint.g > tint.r);
  const blast = new Mc189Simulation({ world: createFlatArena(6).setBlock(0, 2, 2),
    player: new LivingEntityState(.5, 1, .5, true), fireballProfile: BEDWARS_FIREBALL_PROFILE, disableRandomSpread: true });
  effects.bind(blast);
  blast.launchFireball();
  for (let i = 0; i < 4; i++) blast.stepTick();
  effects.update(blast.tickCount, camera);
  assert.equal(cubes.count, 15);
  assert.ok(effects.group.children[1].visible);
  for (let i = 0; i < 9; i++) blast.primedTnt.push(new PrimedTnt(20 + i, { x: 4, y: 1, z: 2 }, () => .5, 1));
  blast.stepTick();
  effects.update(blast.tickCount, camera);
  assert.equal(cubes.geometry, geometry);
  assert.equal(cubes.count, 96);
  assert.equal(effects.group.children.length, 5);
  effects.enable(false);
  assert.equal(cubes.count, 0);
  assert.ok(!effects.group.visible);
  effects.enable(true);
  effects.update(blast.tickCount, camera);
  assert.equal(cubes.count, 0);
  assert.ok(effects.group.children.slice(1).every(r => !r.visible));
  let disposed = false;
  geometry.addEventListener('dispose', () => { disposed = true; });
  effects.dispose();
  assert.ok(disposed);
  assert.equal(scene.children.length, 0);
});
