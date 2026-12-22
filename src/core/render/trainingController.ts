import { held, type Hotbar } from '../ui/hotbar';
import { soundEngine } from '../audio/soundEngine';
import { currentStep, reachedGoal } from '../playlists/runtime';
import { inputManager, isRestartInput } from '../input/inputManager';
import {
  createInputBridge, replayShortcutCode, type GhostFrame, type Mc189Simulation,
  type ReplayClip, type TickInput, type TickRecorder,
} from '../physics/mc189';
import { useAppStore } from '../storage/appStore';
import { record3dSession } from '../storage/replayDraft';
import type { NormalizedInputEvent, SessionResult } from '../types';
import { Mc189Renderer, type Mc189RendererOptions, type RenderTargetBox, type ReplayPlaybackState } from './mc189Renderer';

export interface TrainingRun {
  readonly hotbar: Hotbar;
  readonly recorder: TickRecorder;
  readonly progress: { elapsedMs: number; hits: number };
  sim: Mc189Simulation;
  done: boolean;
  hasValidAttempt?: boolean;
  lastFailClip?: ReplayClip | null;
  lastFailReason?: string;
  getGhostPose?(): GhostFrame | null;
  getTargetBoxes?(): readonly RenderTargetBox[];
  advance(deltaMs: number): void;
  restartAttempt?(): void;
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
  saved = false;
  resultModuleId = '';
  replay: ReplayPlaybackState | null = null;
  run: R;
  private renderer?: Mc189Renderer;
  private bridge?: ReturnType<typeof createInputBridge>;
  private frameId = 0;
  private lastFrame = 0;
  private lastHud = 0;
  private pausedAt = 0;
  private startedAt = '';
  private notify = () => {};
  private extraReservedKeys: readonly string[];

  constructor(
    private create: (read: () => TickInput) => R,
    private options: Mc189RendererOptions = {},
    extraReservedKeys: readonly string[] = [],
  ) {
    this.run = create(this.read);
    this.extraReservedKeys = extraReservedKeys;
  }

  get active() {
    return this.phase === 'running' || this.phase === 'paused';
  }

  get replayShortcut(): string {
    return replayShortcutCode(useAppStore.getState().keybinds, this.extraReservedKeys);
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
      if (event.repeat) return;
      if (isRestartInput(event) && !this.replay?.active && this.phase !== 'idle') {
        this.restart();
        return;
      }
      if (
        event.kind === 'down' &&
        !this.replay?.active &&
        (event.code === 'End' ||
          (event.code === 'Escape' && this.phase === 'paused' && performance.now() - this.pausedAt > 300)) &&
        this.active
      ) {
        this.finish();
        return;
      }
      if (
        event.kind === 'down' &&
        event.code === this.replayShortcut &&
        this.run.lastFailClip &&
        !this.replay?.active
      ) {
        this.startFailReplay();
        return;
      }
      if (this.phase === 'running' && !this.replay?.active) this.run.onInput?.(event);
    });
    this.render();
    return () => {
      this.phase = 'idle';
      this.replay = null;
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
    if (this.replay?.active) this.stopFailReplay();
    void soundEngine.unlock();
    void this.renderer?.pointerLock.request();
  };

  restart = () => {
    if (this.replay?.active) return;
    if (!this.active) return this.start();
    this.bridge?.restart();
    this.run.restartAttempt?.();
    if (!this.run.restartAttempt || this.run.done) {
      this.run.dispose();
      this.run = this.create(this.read);
      this.startedAt = new Date().toISOString();
    }
    this.saved = false;
    this.lastHud = this.lastFrame = performance.now();
    // Submit tick zero after dispatching the input. A busy GPU can delay the
    // next RAF beyond a physics tick. Keep the existing loop and pointer lock.
    if (this.phase === 'paused') this.start();
    else queueMicrotask(() => { if (this.phase === 'running') this.render(); });
    this.notify();
  };

  startFailReplay = () => {
    const clip = this.run.lastFailClip;
    if (!clip || !this.renderer) return;
    if (this.phase === 'running') {
      this.pausedAt = performance.now();
      this.phase = 'paused';
      inputManager.setTrainingActive(false);
      cancelAnimationFrame(this.frameId);
    }
    this.renderer.startReplay(clip, {
      fov: useAppStore.getState().settings.fov,
      onState: state => {
        this.replay = state;
        this.notify();
      },
      onExit: () => {
        this.replay = null;
        this.notify();
      },
    });
  };

  restartFailReplay = () => {
    this.renderer?.restartReplay();
  };

  stopFailReplay = () => {
    this.renderer?.stopReplay();
    this.replay = null;
    this.notify();
  };

  private lockChanged = (locked: boolean) => {
    if (locked) {
      this.error = '';
      if (this.replay?.active) {
        this.renderer?.stopReplay();
        this.replay = null;
      }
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
      this.pausedAt = performance.now();
      this.phase = 'paused';
      inputManager.setTrainingActive(false);
      cancelAnimationFrame(this.frameId);
    }
    this.notify();
  };

  private render() {
    if (!this.renderer || this.replay?.active) return;
    this.renderer.setGhostPose(this.run.getGhostPose?.() ?? null);
    if (this.run.getTargetBoxes) this.renderer.setTargetBoxes(this.run.getTargetBoxes());
    this.renderer.render(this.run.sim, useAppStore.getState().settings.fov, held(this.run.hotbar));
  }

  private frame = (now: number) => {
    if (this.phase !== 'running') return;
    this.bridge?.applyLook(this.run.sim);
    this.run.advance(Math.max(0, now - this.lastFrame));
    this.lastFrame = Math.max(now, this.lastFrame);
    this.render();
    const { elapsedMs, hits } = this.run.progress;
    if (this.run.done || reachedGoal(elapsedMs, hits)) return this.finish();
    if (now - this.lastHud >= 40) {
      this.lastHud = now;
      this.notify();
    }
    this.frameId = requestAnimationFrame(this.frame);
  };

  finish = () => {
    if (!this.active) return;
    if (this.replay?.active) {
      this.renderer?.stopReplay();
      this.replay = null;
    }
    this.phase = 'finished';
    cancelAnimationFrame(this.frameId);
    inputManager.setTrainingActive(false);
    this.renderer?.pointerLock.release();
    const result = this.run.result(this.startedAt);
    this.resultModuleId = result.moduleId;
    const valid = (this.run.hasValidAttempt ?? (result.metrics.totalAttempts > 0)) && result.durationMs > 0;
    this.saved = false;
    if (valid || (currentStep() && result.durationMs > 0)) {
      try {
        record3dSession(result, this.run.recorder);
        this.saved = true;
      } catch {
        this.error = 'Ergebnis konnte nicht dauerhaft gespeichert werden. Browserspeicher prüfen.';
      }
    }
    soundEngine.play('end');
    this.notify();
  };
}
