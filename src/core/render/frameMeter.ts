import type { AppSettings } from '../types';

export function renderPixelRatio(scale: AppSettings['renderScale'], pixelRatio: number) {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  return scale === 'performance' ? 1 : scale === 'balanced' ? Math.min(1.5, ratio) : ratio;
}

/** Measure submitted scene frames, without a second RAF or per-frame React updates. */
export class FrameMeter {
  private label?: HTMLSpanElement;
  private since = 0;
  private previous = 0;
  private intervals = 0;

  constructor(private canvas: HTMLCanvasElement) {}

  enable(show: boolean) {
    if (!show) return this.dispose();
    if (this.label || !this.canvas.parentElement) return;
    this.label = this.canvas.ownerDocument.createElement('span');
    this.label.className = 'pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white';
    this.label.textContent = '– FPS · – ms';
    this.canvas.parentElement.append(this.label);
    this.previous = this.since = 0;
    this.intervals = 0;
  }

  frame() {
    if (!this.label) return;
    const now = performance.now();
    if (!this.previous || now - this.previous > 1000) {
      this.since = this.previous = now;
      this.intervals = 0;
      return;
    }
    this.previous = now;
    this.intervals++;
    const elapsed = now - this.since;
    if (elapsed < 300) return;
    const ms = elapsed / this.intervals;
    this.label.textContent = Math.round(1000 / ms) + ' FPS · ' + ms.toFixed(1) + ' ms';
    this.since = now;
    this.intervals = 0;
  }

  dispose() {
    this.label?.remove();
    this.label = undefined;
  }
}
