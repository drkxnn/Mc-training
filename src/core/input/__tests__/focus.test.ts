import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { InputManager } from '../inputManager';
import { createInputBridge, Mc189Simulation } from '../../physics/mc189';
import { DEFAULT_KEYBINDS } from '../../storage/appStore';
import { CanvasPointerLock } from '../../render/pointerLock';

test('focus loss, hidden tabs and Escape flush movement, clicks and look until a new press', t => {
  const view = new EventTarget();
  const doc = Object.assign(new EventTarget(), { defaultView: view, hidden: false, pointerLockElement: null as Element | null });
  const canvas = { ownerDocument: doc } as unknown as Element;
  doc.pointerLockElement = canvas;
  Object.assign(view, { document: doc });
  const manager = new InputManager();
  Object.assign(globalThis, { window: view, HTMLElement: class {} });
  t.after(() => {
    manager.stop();
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'HTMLElement');
  });
  const key = (code: string, repeat = false) => view.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }));
  manager.setKeybinds(DEFAULT_KEYBINDS);
  manager.setOptions({ ignoreKeyRepeat: false });
  manager.start();
  manager.start();
  const bridge = createInputBridge(manager, () => ({ settings: { mcSensitivity: 100 }, keybinds: DEFAULT_KEYBINDS }), canvas);
  const sim = new Mc189Simulation();
  for (const reset of [
    () => view.dispatchEvent(new Event('blur')),
    () => key('Escape'),
    () => {
      doc.hidden = true;
      doc.dispatchEvent(new Event('visibilitychange'));
      bridge.pointerDelta(500, 300);
      doc.hidden = false;
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  ]) {
    key('KeyW');
    assert.equal(bridge.readInput().moveForward, 1);
    view.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0 }));
    view.dispatchEvent(Object.assign(new Event('mousedown'), { button: 2 }));
    bridge.pointerDelta(35, 40);
    reset();
    key('KeyW', true);
    assert.deepEqual(manager.getPressedCodes(), []);
    const input = bridge.readInput();
    assert.equal(input.moveForward, 0);
    assert.deepEqual(input.attackClicks, []);
    assert.deepEqual(input.useClicks, []);
    bridge.applyLook(sim);
    assert.equal(sim.player.yaw, 0);
    assert.equal(sim.player.pitch, 0);
  }
  bridge.dispose();
  manager.stop();
  for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup', 'wheel', 'contextmenu', 'blur'])
    assert.equal(getEventListeners(view, type).length, 0, type);
  for (const type of ['mousemove', 'visibilitychange', 'pointerlockchange'])
    assert.equal(getEventListeners(doc, type).length, 0, type);
});

test('hidden and unmounted canvases discard a late lock grant and remove listeners', async () => {
  for (const detach of [false, true]) {
    const doc = Object.assign(new EventTarget(), {
      defaultView: new EventTarget(), hidden: false, pointerLockElement: null as EventTarget | null,
      exitPointerLock() { this.pointerLockElement = null; },
    });
    let grant!: () => void;
    const canvas = Object.assign(new EventTarget(), {
      ownerDocument: doc, isConnected: true,
      requestPointerLock() {
        return new Promise<void>(resolve => { grant = () => { doc.pointerLockElement = canvas; resolve(); }; });
      },
    });
    const lock = new CanvasPointerLock(canvas as unknown as HTMLCanvasElement, { onLockChange: () => assert.fail() });
    const pending = lock.request();
    if (detach) {
      lock.dispose();
      canvas.isConnected = false;
    } else {
      doc.hidden = true;
      doc.dispatchEvent(new Event('visibilitychange'));
    }
    grant();
    await pending;
    assert.equal(doc.pointerLockElement, null);
    lock.dispose();
    for (const type of ['keydown', 'pointerlockchange', 'pointerlockerror', 'fullscreenchange', 'visibilitychange'])
      assert.equal(getEventListeners(doc, type).length, 0, type);
    assert.equal(getEventListeners(canvas, 'click').length, 0);
    assert.equal(getEventListeners(doc.defaultView, 'blur').length, 0);
  }
});
