interface LockHandlers {
  onLockChange?: (locked: boolean) => void;
  onLockError?: (message: string) => void;
}

/** One canvas owns one pending request. Never release a different module's lock. */
export class CanvasPointerLock {
  private readonly doc: Document;
  private pending = false;
  private locked = false;
  private disposed = false;
  enabled = true;

  constructor(private canvas: HTMLCanvasElement, private handlers: LockHandlers) {
    this.doc = canvas.ownerDocument;
    canvas.addEventListener('click', this.request);
    this.doc.addEventListener('pointerlockchange', this.changed);
    this.doc.addEventListener('fullscreenchange', this.fullscreenChanged);
    this.doc.addEventListener('pointerlockerror', this.failed);
    this.doc.addEventListener('keydown', this.keyDown);
    this.doc.defaultView?.addEventListener('blur', this.release);
  }

  private fullscreenChanged = () => {
    // Browsers may consume Escape without dispatching a keydown.
    if (!this.doc.fullscreenElement) this.release();
  };

  private keyDown = (event: KeyboardEvent) => {
    if (event.code === 'Escape' || event.key === 'Escape') this.release();
  };

  private changed = () => {
    const owned = this.doc.pointerLockElement === this.canvas;
    if (owned && !this.pending && !this.locked) {
      this.release();
      return;
    }
    if (owned === this.locked) return;
    this.locked = owned;
    this.pending = false;
    this.handlers.onLockChange?.(owned);
  };

  private failed = () => {
    if (!this.pending || this.doc.pointerLockElement === this.canvas) return;
    this.pending = false;
    this.handlers.onLockError?.('Pointer Lock fehlgeschlagen. Kurz warten und erneut in die Szene klicken.');
  };

  request = async () => {
    if (this.disposed || !this.enabled || this.pending || this.locked) return;
    if (!this.canvas.requestPointerLock) {
      this.handlers.onLockError?.('Dieser Browser unterstützt Pointer Lock nicht.');
      return;
    }
    this.pending = true;
    try {
      try {
        await this.canvas.requestPointerLock({ unadjustedMovement: true });
      } catch (error) {
        if (!this.pending) return;
        if (!(error instanceof Error && error.name === 'NotSupportedError')) throw error;
        await this.canvas.requestPointerLock();
      }
      // Promise-based browsers can grant and lose the lock before the
      // queued change event. Observe acquisition at promise completion too.
      if (this.doc.pointerLockElement === this.canvas) this.changed();
    } catch {
      this.failed();
    }
  };

  release = () => {
    this.pending = false;
    if (this.doc.pointerLockElement === this.canvas) this.doc.exitPointerLock();
    if (this.locked) {
      this.locked = false;
      if (!this.disposed) this.handlers.onLockChange?.(false);
    }
  };

  dispose() {
    this.disposed = true;
    this.canvas.removeEventListener('click', this.request);
    this.doc.removeEventListener('pointerlockchange', this.changed);
    this.doc.removeEventListener('fullscreenchange', this.fullscreenChanged);
    this.doc.removeEventListener('pointerlockerror', this.failed);
    this.doc.removeEventListener('keydown', this.keyDown);
    this.doc.defaultView?.removeEventListener('blur', this.release);
    this.release();
  }
}
