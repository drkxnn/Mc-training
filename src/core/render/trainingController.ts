import { soundEngine } from '../audio/soundEngine';
import { inputManager } from '../input/inputManager';
import { createInputBridge, type Mc189Simulation, type TickInput } from '../physics/mc189';
import { useAppStore } from '../storage/appStore';
import type { NormalizedInputEvent, SessionResult } from '../types';
import { Mc189Renderer, type Mc189RendererOptions } from './mc189Renderer';

export interface TrainingRun {
  sim: Mc189Simulation;
  done: boolean;
  advance(deltaMs: number): void;
  onInput?(event: NormalizedInputEvent): void;
  result(startedAt: string): SessionResult;
  dispose(): void;
}

export function mean(values: (number | undefined)[]) {
  const valid = values.filter((x): x is number => x !== undefined);
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

export class TrainingController<R extends TrainingRun> {
  phase: 'idle' | 'running' | 'paused' | 'finished' = 'idle';
  error = '';
  run: R;
  private renderer?: Mc189Renderer;
  private bridge?: ReturnType<typeof createInputBridge>;
  private frameId = 0;
  private lastFrame = 0;
  private lastHud = 0;
  private startedAt = '';
  private notify = () => {};

  constructor(private create: (read: () => TickInput) => R, private options: Mc189RendererOptions = {}) {
    this.run = create(this.read);
  }

  get active() {
    return this.phase === 'running' || this.phase === 'paused';
  }

  private read = () => this.bridge?.readInput() ?? {};

  bind(canvas: HTMLCanvasElement, notify: () => void) {
    inputManager.start();
    this.notify = notify;
    try {
      this.renderer = new Mc189Renderer(canvas, {
        ...this.options,
        onLockChange: this.lockChanged,
        onLockError: message => { this.error = message; notify(); },
      });
    } catch {
      this.error = '3D-Ansicht konnte nicht starten. Bitte WebGL 2 prüfen.';
      notify();
      return () => this.run.dispose();
    }
    this.bridge = createInputBridge(inputManager, useAppStore.getState, canvas);
    const unsubscribe = inputManager.subscribe(event => {
      if (this.phase === 'running' && !event.repeat) this.run.onInput?.(event);
    });
    this.render();
    return () => {
      this.phase = 'idle';
      cancelAnimationFrame(this.frameId);
      inputManager.setTrainingActive(false);
      unsubscribe();
      this.bridge?.dispose();
      this.renderer?.dispose();
      this.renderer = undefined;
      this.run.dispose();
    };
  }

  start = () => {
    void soundEngine.unlock();
    void this.renderer?.pointerLock.request();
  };

  private lockChanged = (locked: boolean) => {
    if (locked) {
      this.error = '';
      if (this.phase !== 'paused') {
        this.run.dispose();
        this.run = this.create(this.read);
        this.startedAt = new Date().toISOString();
        soundEngine.play('start');
      }
      this.phase = 'running';
      inputManager.setTrainingActive(true);
      this.lastFrame = this.lastHud = performance.now();
      this.frameId = requestAnimationFrame(this.frame);
    } else if (this.phase === 'running') {
      this.phase = 'paused';
      inputManager.setTrainingActive(false);
      cancelAnimationFrame(this.frameId);
    }
    this.notify();
  };

  private render() {
    this.renderer?.render(this.run.sim, useAppStore.getState().settings.fov);
  }

  private frame = (now: number) => {
    if (this.phase !== 'running') return;
    this.run.advance(Math.max(0, now - this.lastFrame));
    this.lastFrame = Math.max(now, this.lastFrame);
    this.bridge?.applyLook(this.run.sim);
    this.render();
    if (this.run.done) return this.finish();
    if (now - this.lastHud >= 40) {
      this.lastHud = now;
      this.notify();
    }
    this.frameId = requestAnimationFrame(this.frame);
  };

  finish = () => {
    if (!this.active) return;
    this.phase = 'finished';
    cancelAnimationFrame(this.frameId);
    inputManager.setTrainingActive(false);
    this.renderer?.pointerLock.release();
    const result = this.run.result(this.startedAt);
    try {
      useAppStore.getState().addSession(result);
    } catch {
      this.error = 'Ergebnis konnte nicht dauerhaft gespeichert werden. Browserspeicher prüfen.';
    }
    soundEngine.play('end');
    this.notify();
  };
}
