import { Mc189Renderer } from '../../core/render/mc189Renderer';
import { TICK_MS } from '../../core/physics/mc189';
import type { SavedReplay } from '../../core/storage/replayDb';

export const speeds = [0.1, 0.25, 0.5, 1, 1.5, 2];

export function timeLabel(tick: number) {
  const ms = tick * TICK_MS;
  const two = (n: number) => String(n).padStart(2, '0');
  return two(Math.floor(ms / 60000)) + ':' + two(Math.floor(ms / 1000) % 60) + '.' + two(Math.floor(ms / 10) % 100);
}

export class ReplayPlayer {
  private renderer?: Mc189Renderer;
  private position = 0;
  private frameId = 0;
  private previous = 0;
  private notify = () => {};
  speed = 1;
  playing = false;
  error = '';
  get tick() { return Math.floor(this.position); }

  constructor(readonly replay: SavedReplay) {}

  bind(canvas: HTMLCanvasElement, notify: () => void) {
    let active = true;
    const doc = canvas.ownerDocument;
    const pause = () => { if (this.playing) this.toggle(); };
    const pauseOnExit = () => { if (!doc.fullscreenElement) pause(); };
    const visibility = () => { if (doc.hidden) pause(); };
    // Match the training canvas lifecycle. StrictMode's discarded mount must
    // never allocate a second WebGL renderer on the same canvas.
    queueMicrotask(() => {
      if (!active) return;
      const { initialBlocks, frames, durationTicks, fixtures, fov } = this.replay;
      this.notify = notify;
      this.error = '';
      try {
        this.renderer = new Mc189Renderer(canvas, { showHitboxes: this.replay.moduleId !== 'bedwars' });
        this.renderer.startReplay({ baseBlocks: initialBlocks, frames, fixtures, startTick: 0, endTick: durationTicks },
          { controlled: true, fov });
        if (this.position) this.renderer.seekReplay(this.position);
      } catch (e) {
        this.renderer?.dispose();
        this.renderer = undefined;
        this.error = '3D-Wiedergabe fehlgeschlagen. WebGL 2 prüfen. ' + String(e);
        notify();
        return;
      }
      doc.addEventListener('fullscreenchange', pauseOnExit);
      doc.addEventListener('visibilitychange', visibility);
      doc.defaultView?.addEventListener('blur', pause);
      doc.addEventListener('keydown', this.key);
    });
    return () => {
      if (!active) return;
      active = false;
      doc.removeEventListener('fullscreenchange', pauseOnExit);
      doc.removeEventListener('visibilitychange', visibility);
      doc.defaultView?.removeEventListener('blur', pause);
      doc.removeEventListener('keydown', this.key);
      cancelAnimationFrame(this.frameId);
      this.playing = false;
      this.renderer?.dispose();
      this.renderer = undefined;
      this.notify = () => {};
    };
  }

  private key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('input:not([type=range]),select,textarea'))) return;
    if (!['Space', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return;
    e.preventDefault();
    if (e.code === 'Space') {
      if (!e.repeat) this.toggle();
    } else this.seek(this.tick + (e.code === 'ArrowLeft' ? -1 : 1));
  };

  toggle = () => {
    if (!this.renderer) return;
    if (this.playing) {
      this.playing = false;
      cancelAnimationFrame(this.frameId);
    } else {
      if (this.tick >= this.replay.durationTicks) this.seek(0);
      this.playing = true;
      this.previous = performance.now();
      this.frameId = requestAnimationFrame(this.frame);
    }
    this.notify();
  };

  seek(tick: number) {
    if (!Number.isFinite(tick)) return;
    this.playing = false;
    cancelAnimationFrame(this.frameId);
    this.position = Math.max(0, Math.min(this.replay.durationTicks, Math.floor(tick)));
    this.renderer?.seekReplay(this.position);
    this.notify();
  }

  private frame = (now: number) => {
    if (!this.playing) return;
    const before = this.tick;
    const elapsed = Math.max(0, Math.min(150, now - this.previous));
    this.previous = now;
    this.position = Math.min(this.replay.durationTicks, this.position + elapsed * this.speed / TICK_MS);
    this.renderer?.seekReplay(this.position);
    if (this.position === this.replay.durationTicks) this.playing = false;
    else this.frameId = requestAnimationFrame(this.frame);
    if (before !== this.tick || !this.playing) this.notify();
  };
}
