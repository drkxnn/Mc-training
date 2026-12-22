import test from 'node:test';
import assert from 'node:assert/strict';
import { inputManager, isRestartInput, type InputListener } from '../../input/inputManager';
import { createInputBridge, Mc189Simulation } from '../../physics/mc189';
import { DEFAULT_KEYBINDS } from '../../storage/appStore';
import type { NormalizedInputEvent } from '../../types';
import { TrainingController } from '../trainingController';
import { ParkourRun, defaults, resetKeys } from '../../../modules/parkour-trainer/engine';
import { CombatRun } from '../../../modules/wtap-cps/engine';
import { defaults as combat } from '../../../modules/wtap-cps/arena';
import { HotkeyDrillEngine } from '../../../modules/hotkey-drill/engine';
import { QuickbuyDrillEngine } from '../../../modules/quickbuy-drill/engine';
import { WtapCpsEngine } from '../../../modules/wtap-cps/cpsEngine';

const restart: NormalizedInputEvent = {
  code: 'KeyN', action: 'restartRun', kind: 'down', repeat: false, device: 'keyboard',
  modifiers: { ctrl: false, alt: false, shift: false, meta: false }, timestamp: 0, deltaMs: null, epochMs: 0,
};

test('rebound restart preserves movement but drops old clicks and raw deltas', () => {
  const keys = { ...DEFAULT_KEYBINDS, restartRun: 'KeyN', hotbar1: 'KeyC' };
  const [checkpoint, start] = resetKeys(keys);
  assert.notEqual(checkpoint, 'KeyC');
  assert.equal(start, 'KeyN');
  assert.equal(resetKeys(DEFAULT_KEYBINDS)[0], 'KeyC');
  assert.equal(isRestartInput(restart), true);
  assert.equal(isRestartInput({ ...restart, repeat: true }), false);
  assert.equal(isRestartInput({ ...restart, kind: 'up' }), false);
  assert.equal(isRestartInput({ ...restart, code: 'KeyR', action: null }), false);
  let dispatch!: InputListener;
  const bridge = createInputBridge({
    subscribe(listener) { dispatch = listener; return () => {}; },
    isCodePressed: code => ['Mouse0', 'Mouse2', 'KeyW'].includes(code),
  }, () => ({ settings: { mcSensitivity: 100 }, keybinds: keys }));
  dispatch({ ...restart, code: 'Mouse0', action: 'attack' });
  dispatch({ ...restart, code: 'Mouse2', action: 'useItem' });
  bridge.pointerDelta(500, 300);
  bridge.restart();
  const next = new Mc189Simulation();
  bridge.applyLook(next);
  const input = bridge.readInput();
  assert.equal(next.player.yaw, 0);
  assert.equal(input.moveForward, 1);
  assert.equal(input.attackHeld || input.useHeld, false);
  assert.deepEqual(input.attackClicks, []);
  assert.deepEqual(input.useClicks, []);
  bridge.dispose();
});

test('restart immediately resets the current attempt without finishing a round or controller', t => {
  const parkour = new TrainingController(read => new ParkourRun(defaults, read));
  const duel = new TrainingController(read => new CombatRun(combat, read));
  for (const controller of [parkour, duel]) {
    controller.phase = 'running';
    const old = controller.run.sim;
    controller.run.advance(150);
    const start = performance.now();
    controller.restart();
    t.diagnostic(`Synchronous ${controller.run.constructor.name} restart: ${(performance.now() - start).toFixed(2)} ms`);
    assert.equal(controller.phase, 'running');
    assert.equal(controller.saved, false);
    assert.notEqual(controller.run.sim, old);
    assert.equal(controller.run.sim.tickCount, 0);
    controller.run.dispose();
  }
});

test('hotkey, quickbuy and CPS drills handle the remapped action without countdown or result', t => {
  let dispatch!: InputListener;
  t.mock.method(inputManager, 'subscribe', (listener: InputListener) => {
    dispatch = listener;
    return () => {};
  });
  for (const drill of [new HotkeyDrillEngine(), new QuickbuyDrillEngine()]) {
    drill.subscribe(() => {});
    try {
      drill.start();
      assert.equal(drill.getSnapshot().phase, 'countdown');
      dispatch(restart);
      assert.equal(drill.getSnapshot().phase, 'running');
      dispatch(restart);
      assert.equal(drill.getSnapshot().summary, null);
      assert.equal(drill.getSnapshot().phase, 'running');
    } finally { drill.dispose(); }
  }
  const cps = new WtapCpsEngine();
  try {
    cps.prepareCpsTest();
    dispatch(restart);
    assert.equal(cps.getSnapshot().phase, 'ready');
    assert.equal(cps.getSnapshot().totalClicks, 0);
  } finally { cps.dispose(); }
});
