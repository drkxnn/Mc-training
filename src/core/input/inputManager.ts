import type {
  InputCode,
  InputModifiers,
  KeybindAction,
  KeybindConfig,
  NormalizedInputEvent,
} from '../types';

export type InputListener = (event: NormalizedInputEvent) => void;
export function isRestartInput(event: NormalizedInputEvent) {
  return event.action === 'restartRun' && event.kind !== 'up' && !event.repeat;
}
export type PressedStateListener = (pressedCodes: readonly InputCode[]) => void;

export interface InputManagerOptions {
  ignoreKeyRepeat: boolean;
  preventContextMenuDuringTraining: boolean;
}

export interface CaptureOptions {
  allowWheel?: boolean;
  cancelOnEscape?: boolean;
}

export interface CaptureHandle {
  promise: Promise<InputCode | null>;
  cancel: () => void;
}

interface ActiveCapture {
  allowWheel: boolean;
  cancelOnEscape: boolean;
  resolve: (code: InputCode | null) => void;
}

const MOUSE_LABELS: Record<string, string> = {
  Mouse0: 'LMB (Maus 1)',
  Mouse1: 'MMB (Mausrad-Klick)',
  Mouse2: 'RMB (Maus 2)',
  Mouse3: 'Maus 4 (Zurück)',
  Mouse4: 'Maus 5 (Vorwärts)',
  WheelUp: 'Mausrad Hoch',
  WheelDown: 'Mausrad Runter',
};

export function formatInputCode(code: InputCode): string {
  if (code in MOUSE_LABELS) {
    return MOUSE_LABELS[code];
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  return code;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (tag === 'INPUT') {
    const inputType = (target as HTMLInputElement).type.toLowerCase();
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(inputType);
  }
  return target.isContentEditable;
}

function readModifiers(e: KeyboardEvent | MouseEvent | WheelEvent): InputModifiers {
  return {
    shift: e.shiftKey,
    ctrl: e.ctrlKey,
    alt: e.altKey,
    meta: e.metaKey,
  };
}

export class InputManager {
  private started = false;
  private trainingActive = false;
  private overlayActive = false;

  setOverlayActive(active: boolean) {
    this.overlayActive = active;
    if (active) this.clearPressed();
  }
  private options: InputManagerOptions = {
    ignoreKeyRepeat: true,
    preventContextMenuDuringTraining: true,
  };

  private keybinds: Partial<KeybindConfig> = {};
  private codeToAction = new Map<InputCode, KeybindAction>();
  private pressedCodes = new Set<InputCode>();
  private listeners = new Set<InputListener>();
  private pressedListeners = new Set<PressedStateListener>();
  private lastEvent: NormalizedInputEvent | null = null;
  private lastEventTimestamp: number | null = null;
  private activeCapture: ActiveCapture | null = null;

  public start(): void {
    if (this.started || typeof window === 'undefined') {
      return;
    }
    this.started = true;
    window.addEventListener('keydown', this.handleKeyDown, { capture: true });
    window.addEventListener('keyup', this.handleKeyUp, { capture: true });
    window.addEventListener('mousedown', this.handleMouseDown, { capture: true });
    window.addEventListener('mouseup', this.handleMouseUp, { capture: true });
    window.addEventListener('wheel', this.handleWheel, { passive: false, capture: true });
    window.addEventListener('contextmenu', this.handleContextMenu, { capture: true });
    window.addEventListener('blur', this.handleWindowBlur);
    window.document?.addEventListener('visibilitychange', this.handleVisibility);
  }

  public stop(): void {
    if (!this.started || typeof window === 'undefined') {
      return;
    }
    this.started = false;
    window.removeEventListener('keydown', this.handleKeyDown, { capture: true });
    window.removeEventListener('keyup', this.handleKeyUp, { capture: true });
    window.removeEventListener('mousedown', this.handleMouseDown, { capture: true });
    window.removeEventListener('mouseup', this.handleMouseUp, { capture: true });
    window.removeEventListener('wheel', this.handleWheel, { capture: true });
    window.removeEventListener('contextmenu', this.handleContextMenu, { capture: true });
    window.removeEventListener('blur', this.handleWindowBlur);
    window.document?.removeEventListener('visibilitychange', this.handleVisibility);
    this.cancelCapture();
    this.clearPressed();
  }

  public isStarted(): boolean {
    return this.started;
  }

  public setTrainingActive(active: boolean): void {
    this.trainingActive = active;
    if (!active) this.clearPressed();
  }

  public setOptions(partial: Partial<InputManagerOptions>): void {
    this.options = {
      ...this.options,
      ...partial,
    };
  }

  public setKeybinds(keybinds: KeybindConfig): void {
    this.keybinds = { ...keybinds };
    this.codeToAction.clear();
    for (const [action, code] of Object.entries(keybinds) as [KeybindAction, InputCode][]) {
      if (!this.codeToAction.has(code)) {
        this.codeToAction.set(code, action);
      }
    }
  }

  public resolveAction(code: InputCode): KeybindAction | null {
    return this.codeToAction.get(code) ?? null;
  }

  public getPressedCodes(): InputCode[] {
    return Array.from(this.pressedCodes);
  }

  public isCodePressed(code: InputCode): boolean {
    return this.pressedCodes.has(code);
  }

  public isActionPressed(action: KeybindAction): boolean {
    const code = this.keybinds[action];
    return code ? this.pressedCodes.has(code) : false;
  }

  public getLastEvent(): NormalizedInputEvent | null {
    return this.lastEvent;
  }

  public subscribe(listener: InputListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribePressedChange(listener: PressedStateListener): () => void {
    this.pressedListeners.add(listener);
    return () => {
      this.pressedListeners.delete(listener);
    };
  }

  public isCapturing(): boolean {
    return this.activeCapture !== null;
  }

  public captureNextInput(options: CaptureOptions = {}): CaptureHandle {
    this.cancelCapture();
    this.start();

    let resolveFn: (code: InputCode | null) => void = () => {};
    const promise = new Promise<InputCode | null>((resolve) => {
      resolveFn = resolve;
    });

    const capture: ActiveCapture = {
      allowWheel: options.allowWheel ?? true,
      cancelOnEscape: options.cancelOnEscape ?? true,
      resolve: resolveFn,
    };
    this.activeCapture = capture;

    return {
      promise,
      cancel: () => {
        if (this.activeCapture === capture) {
          this.activeCapture = null;
          capture.resolve(null);
        }
      },
    };
  }

  public cancelCapture(): void {
    if (this.activeCapture) {
      const current = this.activeCapture;
      this.activeCapture = null;
      current.resolve(null);
    }
  }

  private completeCapture(code: InputCode | null): void {
    if (!this.activeCapture) return;
    const current = this.activeCapture;
    this.activeCapture = null;
    current.resolve(code);
  }

  private emit(event: NormalizedInputEvent): void {
    this.lastEvent = event;
    this.lastEventTimestamp = event.timestamp;
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private notifyPressedChange(): void {
    const snapshot = this.getPressedCodes();
    for (const listener of this.pressedListeners) {
      listener(snapshot);
    }
  }

  private clearPressed(): void {
    if (this.pressedCodes.size > 0) {
      this.pressedCodes.clear();
      this.notifyPressedChange();
    }
  }

  private createEvent(
    device: NormalizedInputEvent['device'],
    kind: NormalizedInputEvent['kind'],
    code: InputCode,
    repeat: boolean,
    modifiers: InputModifiers,
  ): NormalizedInputEvent {
    const timestamp = performance.now();
    const deltaMs =
      this.lastEventTimestamp === null
        ? null
        : Math.round((timestamp - this.lastEventTimestamp) * 100) / 100;

    return {
      timestamp,
      epochMs: Date.now(),
      device,
      kind,
      code,
      action: this.resolveAction(code),
      repeat,
      deltaMs,
      modifiers,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.overlayActive) return;
    const code = e.code || e.key;
    if (code === 'Escape') this.clearPressed();

    if (this.activeCapture) {
      e.preventDefault();
      e.stopPropagation();
      if (this.activeCapture.cancelOnEscape && code === 'Escape') {
        this.completeCapture(null);
      } else {
        this.completeCapture(code);
      }
      return;
    }

    if (isEditableElement(e.target)) {
      return;
    }

    // A held key can resume repeating after focus returns, without a new press.
    if (e.repeat && (this.options.ignoreKeyRepeat || !this.pressedCodes.has(code))) {
      return;
    }

    if (this.trainingActive && code === 'Space') {
      e.preventDefault();
    }

    if (code !== 'Escape' && !this.pressedCodes.has(code)) {
      this.pressedCodes.add(code);
      this.notifyPressedChange();
    }

    this.emit(this.createEvent('keyboard', 'down', code, e.repeat, readModifiers(e)));
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (this.overlayActive) return;
    const code = e.code || e.key;

    if (this.activeCapture) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const hadCode = this.pressedCodes.delete(code);
    if (hadCode) {
      this.notifyPressedChange();
    }

    if (isEditableElement(e.target)) {
      return;
    }

    this.emit(this.createEvent('keyboard', 'up', code, false, readModifiers(e)));
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.overlayActive) return;
    const code = `Mouse${e.button}`;

    if (this.activeCapture) {
      e.preventDefault();
      e.stopPropagation();
      this.completeCapture(code);
      return;
    }

    const wasPressed = this.pressedCodes.has(code);
    this.pressedCodes.add(code);
    if (!wasPressed) {
      this.notifyPressedChange();
    }

    this.emit(this.createEvent('mouse', 'down', code, false, readModifiers(e)));
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (this.overlayActive) return;
    const code = `Mouse${e.button}`;

    if (this.activeCapture) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const hadCode = this.pressedCodes.delete(code);
    if (hadCode) {
      this.notifyPressedChange();
    }

    this.emit(this.createEvent('mouse', 'up', code, false, readModifiers(e)));
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.overlayActive) return;
    if (e.deltaY === 0) {
      return;
    }
    const code: InputCode = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';

    if (this.activeCapture) {
      if (this.activeCapture.allowWheel) {
        e.preventDefault();
        e.stopPropagation();
        this.completeCapture(code);
      }
      return;
    }

    if (isEditableElement(e.target)) {
      return;
    }

    this.emit(this.createEvent('mouse', 'wheel', code, false, readModifiers(e)));
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.activeCapture || (this.trainingActive && this.options.preventContextMenuDuringTraining)) {
      e.preventDefault();
    }
  };

  private handleVisibility = (): void => {
    if (window.document.hidden) this.clearPressed();
  };

  private handleWindowBlur = (): void => {
    this.clearPressed();
  };
}

export const inputManager = new InputManager();
