import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager, isRestartInput } from '../../core/input/inputManager';
import {
  applyMouseDelta, clamp, COMBAT, createInputBridge, TickRecorder, type PhysicsEvent,
} from '../../core/physics/mc189';
import { Mc189Renderer } from '../../core/render/mc189Renderer';
import { useAppStore } from '../../core/storage/appStore';
import { record3dSession } from '../../core/storage/replayDraft';
import type { ModuleId, SessionResult, TimingEvent } from '../../core/types';
import { createAimSimulation, spacingDistance, WALL } from './arena';
import { useAimTrackingConfigStore } from './configStore';
import type { AimTrackingPhase, AimTrackingSnapshot, AimTrackingSummary } from './types';

const MODULE_ID: ModuleId = 'aim-tracking';
export const OPTIMAL_SPACING_MIN = 2.5;
export const OPTIMAL_SPACING_MAX = 3.1;
const HUD_NOTIFY_INTERVAL_MS = 40;
const MAX_STORED_EVENTS = 300;
const ESCAPE_DEBOUNCE_MS = 300;

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const inZone = (distance: number) => distance >= OPTIMAL_SPACING_MIN && distance <= OPTIMAL_SPACING_MAX;

export function computeMinecraftDegPerPixel(percent: number) {
  return applyMouseDelta(0, 0, 1, 0, clamp(percent, 0, 200) / 200).yaw;
}

export type AimTrackingListener = (snapshot: AimTrackingSnapshot) => void;

export class AimTrackingEngine {
  recorder = new TickRecorder({ fullRun: true, rollingBuffer: false });
  private listeners = new Set<AimTrackingListener>();
  private cleanups: (() => void)[] = [];
  private bridge?: ReturnType<typeof createInputBridge>;
  private renderer?: Mc189Renderer;
  private rafId?: number;
  private phase: AimTrackingPhase = 'idle';
  private pointerLockError: string | null = null;
  private runConfig = playlistConfig('aim-tracking', useAimTrackingConfigStore.getState().config);
  private sim = createAimSimulation(this.runConfig, () => ({}));
  private unsubscribeSim?: () => void;
  private startedAtIso = '';
  private elapsedMs = 0;
  private lastFramePerf = 0;
  private lastHudNotifyPerf = 0;
  private pausedAtPerf = 0;
  private onTarget = true;
  private currentDistance = spacingDistance(this.sim);
  private inOptimalSpacing = inZone(this.currentDistance);
  private timeOnTargetMs = 0;
  private timeInSpacingMs = 0;
  private timeCombinedMs = 0;
  private distanceWeightedSum = 0;
  private clickHits = 0;
  private clickMisses = 0;
  private rawEvents: TimingEvent[] = [];
  private summary: AimTrackingSummary | null = null;

  public subscribe(listener: AimTrackingListener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => { this.listeners.delete(listener); };
  }

  public bindCanvas(canvas: HTMLCanvasElement | null) {
    this.unbind();
    if (!canvas) return;
    inputManager.start();
    this.bridge = createInputBridge(inputManager, useAppStore.getState, canvas);
    this.renderer = new Mc189Renderer(canvas, {
      blockColor: (_, block) => block === WALL ? 0x7ea9cc : 0xa8c0d4,
      onLockChange: this.lockChanged,
      onLockError: message => {
        this.pointerLockError = message;
        this.notify();
      },
    });
    this.cleanups.push(
      inputManager.subscribe(event => {
        if (isRestartInput(event) && this.phase !== 'idle') {
          if (this.phase === 'finished') return this.start();
          this.bridge?.restart();
          this.resetRunState();
          this.startedAtIso = new Date().toISOString();
          this.lastHudNotifyPerf = this.lastFramePerf = performance.now();
          if (this.phase === 'paused') this.start();
          else queueMicrotask(() => { if (this.phase === 'running') this.renderCurrentFrame(); });
          this.notify();
          return;
        }
        if (event.code === 'Escape' && event.kind === 'down' && !event.repeat &&
          this.phase === 'paused' && performance.now() - this.pausedAtPerf > ESCAPE_DEBOUNCE_MS) {
          this.finishRun();
        }
      }),
      useAimTrackingConfigStore.subscribe(({ config }) => {
        if (this.phase === 'idle' || this.phase === 'finished') {
          this.runConfig = playlistConfig('aim-tracking', config);
          this.notify();
        }
      }),
      useAppStore.subscribe((state, previous) => {
        if (state.settings.fov !== previous.settings.fov) this.renderCurrentFrame();
      }),
    );
    this.renderCurrentFrame();
  }

  private unbind() {
    this.recorder.dispose();
    if (this.phase === 'running' || this.phase === 'paused') this.stop('idle');
    this.unsubscribeSim?.();
    this.unsubscribeSim = undefined;
    for (const unsubscribe of this.cleanups.splice(0)) unsubscribe();
    this.bridge?.dispose();
    this.bridge = undefined;
    this.renderer?.dispose();
    this.renderer = undefined;
  }

  public dispose() {
    this.unbind();
    this.listeners.clear();
  }

  public setHitboxes(show: boolean, expanded: boolean) {
    if (!this.renderer) return;
    this.renderer.showHitboxes = show;
    this.renderer.showExpanded = expanded;
    this.renderCurrentFrame();
  }

  public getSnapshot(): AimTrackingSnapshot {
    const cfg =
      this.phase === 'idle'
        ? playlistConfig('aim-tracking', useAimTrackingConfigStore.getState().config)
        : this.runConfig;
    const isEndless = cfg.durationSec === 0;
    const totalMs = isEndless ? 0 : cfg.durationSec * 1000;
    const remainingMs = isEndless ? 0 : Math.max(0, totalMs - this.elapsedMs);
    const denom = Math.max(1, this.elapsedMs);
    const hasSamples = this.elapsedMs > 0;

    return {
      phase: this.phase,
      pointerLocked: this.phase === 'running',
      pointerLockError: this.pointerLockError,
      strafeProfile: cfg.strafeProfile,
      durationSec: cfg.durationSec,
      isEndless,
      clickTracking: cfg.clickTracking,
      autoSprint: cfg.autoSprint,
      enemyKnockback: cfg.enemyKnockback,
      elapsedMs: Math.round(this.elapsedMs),
      remainingMs: Math.round(remainingMs),
      distanceBlocks: round2(this.currentDistance),
      onTarget: this.onTarget,
      inOptimalSpacing: this.inOptimalSpacing,
      liveTimeOnTargetPercent: hasSamples ? round1((this.timeOnTargetMs / denom) * 100) : 0,
      liveSpacingPercent: hasSamples ? round1((this.timeInSpacingMs / denom) * 100) : 0,
      liveCombinedPercent: hasSamples ? round1((this.timeCombinedMs / denom) * 100) : 0,
      clickHits: this.clickHits,
      clickMisses: this.clickMisses,
      hitCooldownReady: this.sim.leftClickCounter === 0 &&
        this.sim.entities[0].hurtResistantTime <= COMBAT.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor,
      summary: this.summary,
    };
  }

  public start() {
    if (this.phase === 'running') return;
    this.pointerLockError = null;
    void soundEngine.unlock();
    void this.renderer?.pointerLock.request();
  }

  public resume() {
    if (this.phase === 'paused') this.start();
  }

  private lockChanged = (locked: boolean) => {
    if (!locked) {
      if (this.phase === 'running') {
        this.pausedAtPerf = performance.now();
        this.stop('paused');
        this.notify();
      }
      return;
    }
    this.pointerLockError = null;
    if (this.phase !== 'paused') {
      this.resetRunState();
      this.startedAtIso = new Date().toISOString();
      soundEngine.play('start');
    }
    this.phase = 'running';
    inputManager.setTrainingActive(true);
    this.renderCurrentFrame();
    this.lastHudNotifyPerf = this.lastFramePerf = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
    this.notify();
  };

  private stop(phase: AimTrackingPhase) {
    this.phase = phase;
    if (this.rafId !== undefined) cancelAnimationFrame(this.rafId);
    this.rafId = undefined;
    inputManager.setTrainingActive(false);
    if (phase !== 'paused') this.renderer?.pointerLock.release();
  }

  public finishEarly() {
    if (this.phase === 'running' || this.phase === 'paused') this.finishRun();
  }

  public cancel() {
    this.stop('idle');
    this.pointerLockError = null;
    this.resetRunState();
    this.renderCurrentFrame();
    this.notify();
  }

  private resetRunState() {
    this.runConfig = playlistConfig('aim-tracking', useAimTrackingConfigStore.getState().config);
    this.unsubscribeSim?.();
    // The aim room cannot be edited. Reuse its buffers when resetting actors.
    this.sim = createAimSimulation(this.runConfig, () => this.bridge?.readInput() ?? {}, Math.random, this.sim.world);
    this.recorder.dispose();
    this.recorder = new TickRecorder({ fullRun: true, rollingBuffer: false });
    this.recorder.attach(this.sim);
    this.unsubscribeSim = this.sim.subscribe(this.onPhysics);
    this.elapsedMs = this.timeOnTargetMs = this.timeInSpacingMs = this.timeCombinedMs = 0;
    this.distanceWeightedSum = this.clickHits = this.clickMisses = 0;
    this.currentDistance = spacingDistance(this.sim);
    this.inOptimalSpacing = inZone(this.currentDistance);
    this.onTarget = true;
    this.rawEvents = [];
    this.summary = null;
  }

  private onPhysics = (event: PhysicsEvent) => {
    if (event.type !== 'attackHit' && event.type !== 'attackMiss') return;
    // Blocked clicks and invulnerability were never scored as aim mistakes.
    if (event.type === 'attackMiss' && (event.reason === 'COOLDOWN' || event.reason === 'INVULNERABLE')) return;
    const hit = event.type === 'attackHit';
    const distance = spacingDistance(this.sim, 1);
    if (hit) {
      this.clickHits++;
      soundEngine.play('hit');
    } else {
      this.clickMisses++;
      soundEngine.play('miss', { volumeScale: 0.45 });
    }
    this.rawEvents.push({
      id: 'aim-' + (this.rawEvents.length + 1),
      timestamp: event.inputTimeMs ?? performance.now(),
      action: 'attack', code: useAppStore.getState().keybinds.attack,
      deltaMs: round1(distance * 100),
      outcome: hit ? (inZone(distance) ? 'perfect' : 'good') : 'miss',
      meta: { distanceBlocks: round2(distance), inOptimalSpacing: inZone(distance), onTarget: hit },
    });
  };

  private frame = (now: number) => {
    if (this.phase !== 'running') return;
    const isEndless = this.runConfig.durationSec === 0;
    const duration = this.runConfig.durationSec * 1000;
    const rawDt = Math.max(0, now - this.lastFramePerf);
    const dt = isEndless ? rawDt : clamp(rawDt, 0, duration - this.elapsedMs);
    this.lastFramePerf = Math.max(now, this.lastFramePerf);
    this.bridge?.applyLook(this.sim);
    this.sim.advance(dt);
    this.renderCurrentFrame();
    this.elapsedMs += dt;
    this.distanceWeightedSum += this.currentDistance * dt;
    if (this.onTarget) this.timeOnTargetMs += dt;
    if (this.inOptimalSpacing) this.timeInSpacingMs += dt;
    if (this.onTarget && this.inOptimalSpacing) this.timeCombinedMs += dt;
    if (reachedGoal(this.elapsedMs, this.clickHits) || (!isEndless && this.elapsedMs >= duration)) {
      this.finishRun();
      return;
    }
    if (now - this.lastHudNotifyPerf >= HUD_NOTIFY_INTERVAL_MS) {
      this.lastHudNotifyPerf = now;
      this.notify();
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private renderCurrentFrame() {
    if (!this.renderer) return;
    const target = this.renderer.render(this.sim, useAppStore.getState().settings.fov, 'sword');
    this.onTarget = target.type === 'ENTITY' && target.entity === this.sim.entities[0];
    this.currentDistance = spacingDistance(this.sim);
    this.inOptimalSpacing = inZone(this.currentDistance);
  }

  private finishRun(): void {
    this.stop('finished');

    const durationMs = Math.max(1, Math.round(this.elapsedMs));
    const denom = Math.max(1, this.elapsedMs);

    const timeOnTargetPercent = round1((this.timeOnTargetMs / denom) * 100);
    const spacingPercent = round1((this.timeInSpacingMs / denom) * 100);
    const combinedPercent = round1((this.timeCombinedMs / denom) * 100);
    const avgDistanceBlocks =
      this.elapsedMs > 0 ? round2(this.distanceWeightedSum / denom) : 0;

    const totalClicks = this.clickHits + this.clickMisses;
    const clickAccuracyPercent =
      this.runConfig.clickTracking && totalClicks > 0
        ? round1((this.clickHits / totalClicks) * 100)
        : null;

    // Score emphasizes Combined (Aim + Spacing) + Time on Target + Click Hits
    const score = Math.max(
      0,
      Math.round(
        combinedPercent * 12 +
          timeOnTargetPercent * 6 +
          spacingPercent * 3 +
          this.clickHits * 15 -
          this.clickMisses * 5,
      ),
    );

    let savedSession: SessionResult | null = null;
    const isEndless = this.runConfig.durationSec === 0;
    if (this.clickHits + this.clickMisses > 0 || this.elapsedMs >= 1000 || currentStep('aim-tracking')) {
      const session: SessionResult = {
        id: `${MODULE_ID}-${Date.now()}`,
        moduleId: MODULE_ID,
        startedAt: this.startedAtIso || new Date(Date.now() - durationMs).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent: timeOnTargetPercent,
          avgDeltaMs: null,
          bestStreak: this.clickHits,
          totalAttempts: Math.max(1, totalClicks || Math.round(durationMs / 500)),
          hits: this.runConfig.clickTracking
            ? this.clickHits
            : Math.round((timeOnTargetPercent / 100) * Math.max(1, Math.round(durationMs / 500))),
          misses: this.runConfig.clickTracking
            ? this.clickMisses
            : Math.round(
                ((100 - timeOnTargetPercent) / 100) * Math.max(1, Math.round(durationMs / 500)),
              ),
          custom: {
            profile: this.runConfig.strafeProfile,
            enemyKnockback: this.runConfig.enemyKnockback ? 'ja' : 'nein',
            timeOnTargetPercent,
            spacingPercent,
            combinedPercent,
            avgDistanceBlocks,
            ...(clickAccuracyPercent !== null ? { clickAccuracyPercent } : {}),
            ...(isEndless ? { endless: true } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${this.runConfig.strafeProfile} · Aim ${timeOnTargetPercent.toFixed(1)}% · Spacing ${spacingPercent.toFixed(1)}% · Combined ${combinedPercent.toFixed(1)}%`,
      };
      record3dSession(session, this.recorder);
      savedSession = session;
    }

    this.summary = {
      score,
      durationMs,
      strafeProfile: this.runConfig.strafeProfile,
      enemyKnockback: this.runConfig.enemyKnockback,
      timeOnTargetPercent,
      spacingPercent,
      combinedPercent,
      avgDistanceBlocks,
      clickTrackingEnabled: this.runConfig.clickTracking,
      clickHits: this.clickHits,
      clickMisses: this.clickMisses,
      clickAccuracyPercent,
      savedSession,
    };

    soundEngine.play('end');
    this.notify();
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
