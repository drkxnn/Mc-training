import type { RawInputStatus } from '../types';

interface LockHandlers {
  onRawInput?: (status: RawInputStatus) => void;
  onLockChange?: (locked: boolean) => void;
  onLockError?: (message: string) => void;
}

/** One canvas owns one pending request. Never release a different module's lock. */
export class CanvasPointerLock {
  private readonly doc: Document;
  private pending = false;
  private attempt = 0;
  private tryingRaw = false;
  private awaitingPromise = false;
  private mode: RawInputStatus = 'unknown';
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
    this.doc.addEventListener('visibilitychange', this.visibilityChanged);
    this.doc.defaultView?.addEventListener('blur', this.release);
  }

  private visibilityChanged = () => {
    if (this.doc.hidden) this.release();
  };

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
    if (owned) this.handlers.onRawInput?.(this.mode);
    this.handlers.onLockChange?.(owned);
  };

  private failed = () => {
    // Promise implementations can also dispatch an error for the first
    // request after the fallback has started. Its own promise is authoritative.
    if (!this.pending || this.awaitingPromise || this.doc.pointerLockElement === this.canvas) return;
    if (this.tryingRaw) {
      void this.acquire(false, this.attempt);
      return;
    }
    this.pending = false;
    this.handlers.onLockError?.('Pointer Lock fehlgeschlagen. Kurz warten und erneut in die Szene klicken.');
  };

  request = async () => {
    if (this.disposed || this.doc.hidden || !this.enabled || this.pending || this.locked) return;
    if (!this.canvas.requestPointerLock) {
      this.handlers.onLockError?.('Dieser Browser unterstützt Pointer Lock nicht.');
      return;
    }
    this.pending = true;
    await this.acquire(true, ++this.attempt);
  };

  private async acquire(raw: boolean, attempt: number): Promise<void> {
    this.tryingRaw = raw;
    this.mode = raw ? 'active' : 'fallback';
    this.awaitingPromise = true;
    try {
      const request = raw
        ? this.canvas.requestPointerLock({ unadjustedMovement: true })
        : this.canvas.requestPointerLock();
      if (request === undefined) {
        // Legacy event-only browsers may silently ignore the options object.
        this.mode = 'fallback';
      } else {
        await request;
      }
      if (attempt !== this.attempt) {
        // The permission prompt may resolve after blur or a detached canvas.
        // Leave an already remounted owner of the same element alone.
        if (!this.pending && !this.locked && (!this.disposed || !this.canvas.isConnected) &&
          this.doc.pointerLockElement === this.canvas) this.doc.exitPointerLock();
        return;
      }
      this.awaitingPromise = false;
      if (this.doc.pointerLockElement === this.canvas) this.changed();
    } catch {
      if (attempt !== this.attempt || !this.pending) return;
      this.awaitingPromise = false;
      if (raw) await this.acquire(false, attempt);
      else this.failed();
    }
  }

  release = () => {
    this.attempt++;
    this.awaitingPromise = false;
    this.pending = false;
    if (this.doc.pointerLockElement === this.canvas) this.doc.exitPointerLock();
    if (this.locked) {
      this.locked = false;
      if (!this.disposed) this.handlers.onLockChange?.(false);
    }
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('click', this.request);
    this.doc.removeEventListener('pointerlockchange', this.changed);
    this.doc.removeEventListener('fullscreenchange', this.fullscreenChanged);
    this.doc.removeEventListener('pointerlockerror', this.failed);
    this.doc.removeEventListener('keydown', this.keyDown);
    this.doc.removeEventListener('visibilitychange', this.visibilityChanged);
    this.doc.defaultView?.removeEventListener('blur', this.release);
    this.release();
  }
}
