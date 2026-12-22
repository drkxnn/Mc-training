import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERA, Mc189Simulation, TickRecorder, createFlatArena, reconstructWorldAtTick } from '../../physics/mc189';
import { prepareDraft } from '../replayDraft';
import { readReplayMeta, readSavedReplay } from '../replayValidation';
import { BedwarsRun, defaults } from '../../../modules/bedwars/engine';
import { getReplay, listReplayMetas, saveReplay } from '../replayDb';
import { ReplayPlayer } from '../../../modules/replays/engine';

function fixture() {
  const match = new BedwarsRun(defaults, () => ({}));
  match.advance(500);
  const saved = structuredClone(prepareDraft({ recorder: match.recorder, moduleId: 'bedwars' }));
  match.dispose();
  const { frames, initialBlocks, annotations, fixtures, fov, ...meta } = saved;
  return { meta, data: { frames, initialBlocks, annotations, fixtures, fov } };
}

test('BedWars structured clones retain unswung hands, fixtures, counts and collision bounds', () => {
  const { meta, data } = fixture();
  const saved = readSavedReplay(meta, data);
  assert.ok(saved);
  assert.equal(saved.frames.length, 10);
  assert.equal(saved.frames[0].metrics?.bedwars?.swingTick, -Infinity);
  assert.equal(saved.frames[0].metrics?.bedwars?.generatorCounts.length, saved.fixtures!.generators.length);
  const world = reconstructWorldAtTick(saved, 7);
  const { x, y, z } = saved.fixtures!.bases.blue.bed[0];
  assert.ok(world.getBlock(x, y, z)?.kind?.startsWith('bed_'));
  assert.ok(world.getBlock(x, y, z)?.bounds.constructor.name !== 'Object');
});

test('older recordings load without annotations, camera settings or newer animation fields', () => {
  const sim = new Mc189Simulation({ world: createFlatArena(3) });
  const recorder = new TickRecorder({ fullRun: true });
  recorder.attach(sim);
  sim.throwSnowball();
  sim.stepTick();
  const saved = structuredClone(prepareDraft({ recorder, moduleId: 'projectile-aim' }));
  recorder.dispose();
  const { frames, initialBlocks, createdAt, id, moduleId, title, durationTicks } = saved;
  const meta = { createdAt, id, moduleId, title, durationTicks };
  assert.ok(frames[0].projectiles.length);
  for (const k of ['motionX', 'motionY', 'motionZ']) Reflect.deleteProperty(frames[0].projectiles[0], k);
  for (const k of ['hurtTime', 'animation', 'stride', 'prevStride']) Reflect.deleteProperty(frames[0].player, k);
  const loaded = readSavedReplay(meta, { frames, initialBlocks });
  assert.ok(loaded);
  assert.equal(loaded.fov, CAMERA.defaultFov);
  assert.equal(loaded.truncated, false);
  assert.deepEqual(loaded.annotations, []);
  assert.equal(loaded.annotationCount, 0);
  assert.equal(loaded.frames[0].projectiles[0].type, 'snowball');
});

test('invalid metadata, broken frames and incomplete data are isolated without changing valid recordings', () => {
  const { meta, data } = fixture();
  const first = data.frames[0];
  for (const value of [undefined, null, {}, { ...meta, title: [] }, { ...meta, createdAt: 1 },
    { ...meta, createdAt: '' }, { ...meta, durationTicks: NaN }, { ...meta, durationTicks: 0 }]) {
    assert.equal(readReplayMeta(value), undefined);
  }
  for (const row of [null, {}, { player: undefined }, { player: { ...first.player, x: Infinity } },
    { entities: [null] }, { events: [null] }, { blockDeltas: [{ pos: {}, current: {} }] },
    { targetBoxes: [{ id: 'target', box: {} }] }, { primedTnt: [{}] }, { breaking: {} },
    { projectiles: [null] }, { metrics: { bedwars: { ...first.metrics?.bedwars, resources: null } } },
    { metrics: { bedwars: { ...first.metrics?.bedwars, swingTick: Infinity } } }]) {
    const bad = row && Object.keys(row).length ? { ...first, ...row } : row;
    assert.equal(readSavedReplay(meta, { ...data, frames: [bad, ...data.frames.slice(1)] }), undefined);
  }
  for (const damaged of [{ frames: new Array(10) }, { frames: [] }, { fixtures: {} }, { initialBlocks: [null] }])
    assert.equal(readSavedReplay(meta, { ...data, ...damaged }), undefined);
  assert.deepEqual(readSavedReplay(meta, { ...data, annotations: [{}, null] })?.annotations, []);
  assert.ok(readSavedReplay(meta, data));
});

test('a discarded replay mount allocates no context or frame and stale controls stay idle', async t => {
  const { meta, data } = fixture();
  const player = new ReplayPlayer({ ...meta, ...data });
  const doc = Object.assign(new EventTarget(), { defaultView: new EventTarget() });
  const canvas = Object.assign(new EventTarget(), { ownerDocument: doc, getContext() { assert.fail(); } });
  const cancel = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    if (cancel) globalThis.cancelAnimationFrame = cancel;
    else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  });
  const release = player.bind(canvas as unknown as HTMLCanvasElement, () => assert.fail());
  release();
  release();
  await Promise.resolve();
  player.toggle();
  player.seek(NaN);
  assert.equal(player.error, '');
  assert.equal(player.playing, false);
  assert.equal(player.tick, 0);
});

test('a blocked database rejects promptly and closes a late grant', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  let closed = 0;
  const request = { result: { close() { closed++; } }, onblocked() {}, onsuccess() {} };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => request } });
  const list = listReplayMetas();
  request.onblocked();
  await assert.rejects(list, /blockiert/);
  request.onsuccess();
  assert.equal(closed, 1);
});

test('read validation errors and asynchronous quota aborts settle the caller and close the connection', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });
  let closed = 0;
  const db = {
    close() { closed++; },
    transaction(_names: string[], mode: string) {
      const tx = {
        error: new DOMException('Full', 'QuotaExceededError'), onabort() {}, oncomplete() {},
        objectStore: () => ({ get: () => ({ result: {} }), put() {} }),
      };
      queueMicrotask(() => mode === 'readonly' ? tx.oncomplete() : tx.onabort());
      return tx;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open() {
      const request = { result: db, onsuccess() {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  } });
  await assert.rejects(getReplay('bad'), /beschädigt/);
  const { meta, data } = fixture();
  await assert.rejects(saveReplay({ ...meta, ...data }), { name: 'QuotaExceededError' });
  assert.equal(closed, 2);
});
