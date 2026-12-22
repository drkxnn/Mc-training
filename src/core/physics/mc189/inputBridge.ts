import type { InputManager } from '../../input/inputManager';
import type { AppSettings, KeybindAction, KeybindConfig } from '../../types';
import { MOVEMENT } from './constants';
import type { Mc189Simulation, TickInput } from './simulation';

type InputSource = Pick<InputManager, 'subscribe' | 'isCodePressed'>;
type SettingsSource = () => { settings: Pick<AppSettings, 'mcSensitivity'>; keybinds: KeybindConfig };

/** Inject inputManager and useAppStore.getState so importing the engine never loads React. */
export function createInputBridge(manager: InputSource, getState: SettingsSource, canvas?: Element) {
  const doc = canvas?.ownerDocument;
  let disposed = false;
  const active = () => !disposed && !doc?.hidden && (!canvas || doc?.pointerLockElement === canvas);
  const suppressed = new Set<string>();
  let attack: number[] = [], use: number[] = [];
  let dx = 0, dy = 0;
  function reset() {
    attack = [];
    use = [];
    dx = dy = 0;
    // The global manager can still have keys down across Escape and a re-lock.
    suppressed.clear();
    for (const code of Object.values(getState().keybinds)) {
      if (manager.isCodePressed(code)) suppressed.add(code);
    }
  }

  const unsubscribe = manager.subscribe(event => {
    if (event.repeat) return;
    if (event.code === 'Escape' && event.kind === 'down') return reset();
    if (!active()) {
      if (event.kind === 'down') suppressed.add(event.code);
      return;
    }
    suppressed.delete(event.code);
    if (event.kind === 'up') return;
    const { keybinds } = getState();
    if (event.code === keybinds.attack) attack.push(event.timestamp);
    if (event.code === keybinds.useItem) use.push(event.timestamp);
  });

  function pointerDelta(movementX: number, movementY: number) {
    if (!active()) return;
    dx += movementX;
    dy -= movementY; // browser +Y is down, LWJGL +Y is up
  }

  function move(event: MouseEvent) {
    pointerDelta(event.movementX, event.movementY);
  }
  // pointerLockElement changes before the async event. Presses made after
  // acquisition already belong to this run and must survive the notification.
  function lockChanged() {
    if (!active()) reset();
  }
  if (canvas) reset();
  doc?.addEventListener('mousemove', move);
  doc?.addEventListener('pointerlockchange', lockChanged);
  doc?.addEventListener('visibilitychange', lockChanged);
  doc?.defaultView?.addEventListener('blur', reset);

  return {
    pointerDelta,
    /** Discard stale clicks and look deltas without dropping held movement keys. */
    restart() {
      attack = [];
      use = [];
      dx = dy = 0;
      const { attack: left, useItem: right } = getState().keybinds;
      for (const code of [left, right]) if (manager.isCodePressed(code)) suppressed.add(code);
    },
    /** Sample the latest raw counts before targeting, even on a frame without a tick. */
    applyLook(sim: Mc189Simulation) {
      if (active() && (dx || dy)) sim.look(dx, dy, getState().settings.mcSensitivity / 200);
      dx = dy = 0;
    },
    readInput(): TickInput {
      if (!active()) return {};
      const { keybinds } = getState();
      const down = (key: KeybindAction) =>
        !suppressed.has(keybinds[key]) && manager.isCodePressed(keybinds[key]);
      const axis = (plus: KeybindAction, minus: KeybindAction) =>
        (Number(down(plus)) - Number(down(minus))) * MOVEMENT.inputBaseAxis;
      const attackClicks = attack;
      const input = {
        forwardHeld: down('moveForward'), backHeld: down('moveBack'),
        moveForward: axis('moveForward', 'moveBack'), moveStrafe: axis('moveLeft', 'moveRight'),
        jump: down('jump'), sneak: down('sneak'), sprint: down('sprint'),
        attackHeld: down('attack'), useHeld: down('useItem'),
        attackClicks, attackClicksThisTick: attackClicks.length, useClicks: use,
      };
      attack = [];
      use = [];
      return input;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      doc?.removeEventListener('mousemove', move);
      doc?.removeEventListener('pointerlockchange', lockChanged);
      doc?.removeEventListener('visibilitychange', lockChanged);
      doc?.defaultView?.removeEventListener('blur', reset);
      reset();
    },
  };
}
