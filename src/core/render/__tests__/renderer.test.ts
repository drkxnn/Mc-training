import assert from 'node:assert/strict';
import test from 'node:test';
import { InstancedMesh, Line, LineSegments, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three';
import {
  createFlatArena, getInterpolatedEntity, getRotationVector, HITBOX, ICE, LivingEntityState,
  BED_FOOT, Mc189Simulation, moveFlying, targetFovModifier, viewBob, VoxelWorld, WATER,
} from '../../physics/mc189';
import { updateCamera } from '../mc189Renderer';
import { VoxelMeshes } from '../voxelMeshes';
import { shadowGround } from '../spatialDepth';
import { ProjectileMeshes } from '../projectileMeshes';
import { CanvasPointerLock } from '../pointerLock';
import { renderPixelRatio } from '../frameMeter';
import { GhostPlayerMesh } from '../ghostMesh';

test('projectile poses interpolate and trails retire on impact without disposing shared geometry', () => {
  const sim = new Mc189Simulation({ disableRandomSpread: true });
  const models = new ProjectileMeshes();
  sim.startBowDraw();
  for (let i = 0; i < 20; i++) sim.stepTick();
  sim.player.yaw = 90;
  const arrow = sim.releaseBow()!;
  sim.stepTick();
  models.sync(sim.projectiles, 0.5, true);
  const [mesh, trail] = models.group.children;
  assert.ok(mesh instanceof Mesh && trail instanceof Line);
  assert.equal(mesh.position.x, (arrow.prevPosX + arrow.posX) / 2);
  assert.ok(mesh.getWorldDirection(new Vector3()).x < -0.999);
  for (const partial of [0, 0.5, 1]) {
    sim.stepTick();
    models.sync(sim.projectiles, partial, true);
    const velocity = new Vector3(arrow.motionX, arrow.motionY, arrow.motionZ).normalize();
    assert.ok(mesh.getWorldDirection(new Vector3()).distanceTo(velocity) < 1e-12);
  }
  let disposed = 0;
  for (const obj of [mesh.geometry, mesh.material, trail.geometry, trail.material]) {
    obj.addEventListener('dispose', () => disposed++);
  }
  arrow.inGround = true;
  models.sync(sim.projectiles, 1, true);
  assert.equal(disposed, 2);
  assert.equal(models.group.children.length, 1);
  models.sync([], 1, false);
  assert.equal(models.group.children.length, 0);
  models.dispose();
  assert.equal(disposed, 4);
});

test('Three camera aligns with the quantized ray, forward and strafe at every heading', () => {
  const sim = new Mc189Simulation();
  const camera = new PerspectiveCamera();
  for (const yaw of [0, 90, 180, -90, -179.9, 41.234, 722]) {
    const p = sim.player;
    p.prevYaw = p.yaw = Math.fround(yaw);
    for (const pitch of [0, 45, -25, 90, -90]) {
      p.prevPitch = p.pitch = pitch;
      updateCamera(camera, sim, 90);
      const look = getRotationVector(yaw, pitch);
      const direction = camera.getWorldDirection(new Vector3());
      assert.ok(direction.distanceTo(new Vector3(look.x, look.y, look.z).normalize()) < 1e-8);
      if (pitch === 0) {
        const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        for (const [strafe, forward] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          p.motionX = p.motionZ = 0;
          moveFlying(p, strafe, forward, 1);
          const movement = new Vector3(p.motionX, 0, p.motionZ).normalize();
          assert.ok(Math.abs(movement.dot(right) + strafe) < 0.0003);
          assert.ok(Math.abs(movement.dot(direction) - forward) < 0.0003);
        }
      }
    }
  }
});

test('eye height and sprint FOV follow fractional ticks without advancing simulation', () => {
  const sim = new Mc189Simulation({ world: createFlatArena(4), player: new LivingEntityState(0, 1, 0, true) });
  const camera = new PerspectiveCamera();
  for (let i = 0; i < 2; i++) sim.stepTick({ sprint: true, moveForward: 1 });
  sim.advance(25);
  const settings = { fovEffects: 100, viewBobbing: false };
  updateCamera(camera, sim, 90, settings);
  assert.equal(camera.position.y, 1 + HITBOX.eyeHeightStanding);
  assert.equal(camera.position.z, (sim.player.prevPosZ + sim.player.posZ) / 2);
  assert.equal(camera.fov, Math.fround(90 * getInterpolatedEntity(sim.player, 0.5).fovModifier));
  assert.ok(camera.fov > 90 && camera.fov < 96);
  sim.stepTick({ sneak: true });
  updateCamera(camera, sim, 90, settings);
  assert.equal(camera.position.y, 1 + Math.fround(HITBOX.eyeHeightStanding + HITBOX.eyeHeightSneakOffset));
  assert.equal(sim.tickCount, 3);
});

test('world edits update the two batches including swaps, growth and world replacement', () => {
  const world = new VoxelWorld();
  const meshes = new VoxelMeshes();
  meshes.syncWorld(world);
  for (let x = 0; x < 130; ++x) world.setBlock(x, 0, 0);
  world.removeBlock(1, 0, 0);
  world.setBlock(0, 0, 0, ICE);
  const [faces, edges] = meshes.group.children;
  assert.ok(faces instanceof InstancedMesh && edges instanceof LineSegments);
  assert.equal(faces.count, 129);
  assert.equal(edges.geometry.drawRange.count, 129 * 24);
  const matrix = new Matrix4();
  faces.getMatrixAt(1, matrix);
  assert.equal(matrix.elements[12], 129.5);
  assert.equal(edges.geometry.attributes.position.getX(24) >= 129, true);
  meshes.syncWorld(createFlatArena(1));
  world.setBlock(1, 0, 0);
  assert.equal(faces.count, 9);
  meshes.dispose();
  assert.equal(meshes.group.children.length, 0);
});

test('FOV effects interpolate sprint and quadratic bow zoom, bob is render-only and reversible', () => {
  const player = new LivingEntityState(0.5, 1, 0.5, true);
  const sim = new Mc189Simulation({ player, world: createFlatArena(16) });
  const cam = new PerspectiveCamera();
  for (let i = 0; i < 10; i++) sim.stepTick({ sprint: true, moveForward: 1 });
  assert.equal(targetFovModifier(player), Math.fround(1.15));
  sim.advance(25);
  const look = getRotationVector(player.yaw, player.pitch);
  const mod = getInterpolatedEntity(player, sim.renderPartialTicks).fovModifier;
  for (const fovEffects of [0, 25, 100]) {
    const bob = updateCamera(cam, sim, 80, { fovEffects, viewBobbing: true });
    assert.equal(cam.fov, Math.fround(80 * Math.fround(1 + (mod - 1) * fovEffects / 100)));
    assert.deepEqual(bob, viewBob(player, 0.5));
    assert.ok(bob && Math.abs(bob.x) + Math.abs(bob.y) > 0);
    assert.equal(updateCamera(cam, sim, 80, { fovEffects, viewBobbing: false }), undefined);
    assert.equal(cam.position.y, player.posY + player.eyeHeight);
    assert.deepEqual(getRotationVector(player.yaw, player.pitch), look);
  }
  for (let t = 1; t <= 25; t++) {
    sim.stepTick({ heldItem: 'bow', useHeld: true });
    const zoom = Math.fround(Math.min(1, Math.fround(t / 20) ** 2));
    assert.equal(targetFovModifier(player), Math.fround(1 - Math.fround(zoom * Math.fround(0.15))));
  }
  assert.ok(player.fovModifier < 0.86);
  updateCamera(cam, sim, 80, { fovEffects: 0, viewBobbing: false });
  assert.equal(cam.fov, 80);
});

test('pixel ratio caps apply only to balanced and performance modes', () => {
  assert.equal(renderPixelRatio('performance', 2.5), 1);
  assert.equal(renderPixelRatio('balanced', 1.25), 1.25);
  assert.equal(renderPixelRatio('balanced', 2.5), 1.5);
  assert.equal(renderPixelRatio('native', 2.5), 2.5);
});

test('contact shadows use the nearest solid top, ignore water and fade over void', () => {
  const world = new VoxelWorld();
  world.setBlock(-1, -2, 0);
  world.setBlock(-1, 0, 0, BED_FOOT);
  world.setBlock(-1, 1, 0, WATER);
  assert.equal(shadowGround(world, -.5, 2, .5), BED_FOOT.bounds.maxY);
  assert.equal(shadowGround(world, -.5, BED_FOOT.bounds.maxY, .5), BED_FOOT.bounds.maxY);
  world.removeBlock(-1, 0, 0);
  assert.equal(shadowGround(world, -.5, 2, .5), -1);
  assert.equal(shadowGround(world, -.5, 12, .5), undefined);
  assert.equal(shadowGround(world, .5, 2, .5), undefined);
  assert.equal(shadowGround(world, .5, Number.MAX_VALUE, .5), undefined);
});

test('lock acquisition, Escape, fullscreen exit, fallback, blur and disposal release only the owned canvas', async () => {
  const events: boolean[] = [];
  const modes: string[] = [];
  const doc = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(), pointerLockElement: null as EventTarget | null,
    exitPointerLock() { this.pointerLockElement = null; },
  });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    async requestPointerLock(options?: PointerLockOptions) {
      if (options?.unadjustedMovement) throw new DOMException('Raw unavailable', 'NotSupportedError');
      doc.pointerLockElement = canvas;
    },
  });
  const lock = new CanvasPointerLock(canvas as unknown as HTMLCanvasElement, {
    onRawInput: mode => modes.push(mode),
    onLockChange: state => events.push(state),
  });
  await lock.request();
  assert.deepEqual(modes, ['fallback']);
  doc.dispatchEvent(new Event('pointerlockchange'));
  doc.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Escape' }));
  assert.equal(doc.pointerLockElement, null);
  await lock.request();
  doc.defaultView.dispatchEvent(new Event('blur'));
  assert.deepEqual(events, [true, false, true, false]);
  await lock.request();
  doc.dispatchEvent(new Event('fullscreenchange'));
  doc.dispatchEvent(new Event('pointerlockchange'));
  assert.equal(doc.pointerLockElement, null);
  await lock.request();
  assert.equal(doc.pointerLockElement, canvas);
  assert.deepEqual(events.slice(4), [true, false, true]);
  lock.release();
  const other = new EventTarget();
  doc.pointerLockElement = other;
  lock.dispose();
  canvas.dispatchEvent(new Event('click'));
  await lock.request();
  assert.equal(doc.pointerLockElement, other);
});

test('raw input is marked active only on grant, unsupported options retry once, rejection stays unlocked', async () => {
  for (const support of ['raw', 'normal', 'denied']) {
    const calls: boolean[] = [], modes: string[] = [], errors: string[] = [];
    const doc = Object.assign(new EventTarget(), {
      pointerLockElement: null as EventTarget | null,
      exitPointerLock() { this.pointerLockElement = null; },
    });
    const canvas = Object.assign(new EventTarget(), {
      ownerDocument: doc,
      async requestPointerLock(options?: PointerLockOptions) {
        calls.push(!!options?.unadjustedMovement);
        if (options && support !== 'raw') throw new TypeError('unsupported option');
        if (support === 'denied') throw new Error('denied');
        doc.pointerLockElement = canvas;
      },
    });
    const lock = new CanvasPointerLock(canvas as unknown as HTMLCanvasElement, {
      onRawInput: mode => modes.push(mode), onLockError: err => errors.push(err),
    });
    await lock.request();
    assert.deepEqual(calls, support === 'raw' ? [true] : [true, false]);
    assert.deepEqual(modes, support === 'raw' ? ['active'] : support === 'normal' ? ['fallback'] : []);
    assert.equal(errors.length, Number(support === 'denied'));
    lock.dispose();
  }
});

test('GhostPlayerMesh updates pose/sneak transforms and disposes all geometries and materials', () => {
  const ghost = new GhostPlayerMesh();
  assert.equal(ghost.group.visible, false);
  ghost.update({ x: 2, y: 1, z: -3, yaw: 45, pitch: 80, isSneaking: false });
  assert.equal(ghost.group.visible, true);
  assert.equal(ghost.group.position.x, 2);
  assert.equal(ghost.group.position.z, -3);
  const standingHitboxY = ghost.group.children[1].position.y;
  ghost.update({ x: 2, y: 1, z: -3, yaw: 45, pitch: 80, isSneaking: true });
  assert.ok(ghost.group.children[1].position.y < standingHitboxY);
  ghost.update(null);
  assert.equal(ghost.group.visible, false);
  ghost.dispose();
  assert.equal(ghost.group.parent, null);
});
