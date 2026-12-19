import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager } from '../../core/input/inputManager';
import { useAppStore } from '../../core/storage/appStore';
import type {
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
} from '../../core/types';
import { useAimTrackingConfigStore } from './configStore';
import { AimTrackingScene, DUMMY_DEPTH, DUMMY_EYE_Y, DUMMY_HEIGHT, DUMMY_WIDTH } from './scene';
import type {
  AimTrackingConfig,
  AimTrackingPhase,
  AimTrackingSnapshot,
  AimTrackingSummary,
  Vec3,
} from './types';

const MODULE_ID: ModuleId = 'aim-tracking';
const PLAYER_EYE_HEIGHT = DUMMY_EYE_Y; // 1.62 blocks
const HITBOX_HALF_X = DUMMY_WIDTH / 2; // 0.3
const HITBOX_HALF_Z = DUMMY_DEPTH / 2; // 0.3
const HITBOX_HEIGHT = DUMMY_HEIGHT; // 1.8

const WALK_SPEED = 4.317; // MC 1.8.9 walking speed (blocks/s)
const SPRINT_SPEED = 5.612; // MC 1.8.9 sprinting speed (blocks/s)
const ARENA_BOUND = 10.8;
const MIN_SEPARATION = 0.72;

export const OPTIMAL_SPACING_MIN = 2.5;
export const OPTIMAL_SPACING_MAX = 3.1;
const HIT_REACH_MAX = 3.15;
const HIT_COOLDOWN_MS = 500;
const HIT_FLASH_MS = 140;
const HUD_NOTIFY_INTERVAL_MS = 40;
const MAX_STORED_EVENTS = 300;
const ESCAPE_DEBOUNCE_MS = 300;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Exact Minecraft 1.8.9 mouse sensitivity angle multiplier (in degrees per raw pixel).
 * `sens` is in [0, 1] where 100% MC sensitivity = 0.5.
 */
export function computeMinecraftDegPerPixel(mcSensitivityPercent: number): number {
  const sens = clamp(mcSensitivityPercent, 0, 200) / 200;
  const f = sens * 0.6 + 0.2;
  const factor = f * f * f * 8;
  return factor * 0.15;
}

/**
 * Computes unit camera view direction vector for Three.js YXZ Euler `(pitchRad, yawRad, 0)`.
 */
function computeViewDirection(yawRad: number, pitchRad: number): Vec3 {
  const cosPitch = Math.cos(pitchRad);
  return {
    x: -Math.sin(yawRad) * cosPitch,
    y: Math.sin(pitchRad),
    z: -Math.cos(yawRad) * cosPitch,
  };
}

/**
 * Ray-vs-AABB intersection (slab method) against the 0.6 x 1.8 x 0.6 dummy hitbox.
 * Returns positive distance along the ray if hit, or null if missed.
 */
export function rayIntersectsHitbox(
  origin: Vec3,
  dir: Vec3,
  dummyPos: Vec3,
): number | null {
  const minX = dummyPos.x - HITBOX_HALF_X;
  const maxX = dummyPos.x + HITBOX_HALF_X;
  const minY = dummyPos.y;
  const maxY = dummyPos.y + HITBOX_HEIGHT;
  const minZ = dummyPos.z - HITBOX_HALF_Z;
  const maxZ = dummyPos.z + HITBOX_HALF_Z;

  let tMin = 0;
  let tMax = 100;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < minX || origin.x > maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (minX - origin.x) * inv;
    let t2 = (maxX - origin.x) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (minY - origin.y) * inv;
    let t2 = (maxY - origin.y) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < minZ || origin.z > maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (minZ - origin.z) * inv;
    let t2 = (maxZ - origin.z) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMax >= 0 ? tMin : null;
}

/**
 * Distance from player eye position to closest point on the dummy's 0.6 x 1.8 x 0.6 hitbox
 * (matches Minecraft 1.8.9 server/client reach calculation).
 */
export function computeEyeToHitboxDistance(eye: Vec3, dummyPos: Vec3): number {
  const cx = clamp(eye.x, dummyPos.x - HITBOX_HALF_X, dummyPos.x + HITBOX_HALF_X);
  const cy = clamp(eye.y, dummyPos.y, dummyPos.y + HITBOX_HEIGHT);
  const cz = clamp(eye.z, dummyPos.z - HITBOX_HALF_Z, dummyPos.z + HITBOX_HALF_Z);
  return Math.hypot(eye.x - cx, eye.y - cy, eye.z - cz);
}

export type AimTrackingListener = (snapshot: AimTrackingSnapshot) => void;

/**
 * Pure TypeScript simulation, raycast, Minecraft camera/movement, and scoring engine
 * for `[05] TRACKING // AIM + STRAFE`.
 */
export class AimTrackingEngine {
  private listeners = new Set<AimTrackingListener>();
  private unsubInput: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;
  private unsubAppSettings: (() => void) | null = null;
  private attached = false;

  private canvas: HTMLCanvasElement | null = null;
  private scene: AimTrackingScene | null = null;
  private rafId: number | null = null;

  private phase: AimTrackingPhase = 'idle';
  private pointerLocked = false;
  private pointerLockError: string | null = null;
  private pendingStartOnLock = false;

  private runConfig: AimTrackingConfig = { ...useAimTrackingConfigStore.getState().config };
  private startedAtIso = '';
  private elapsedMs = 0;
  private lastFramePerf = 0;
  private lastHudNotifyPerf = 0;
  private pausedAtPerf = 0;

  // Player & Dummy physical state (in Minecraft blocks)
  private playerPos: Vec3 = { x: 0, y: 0, z: 3.0 };
  private yawRad = 0; // looking along -Z towards dummy at z=0
  private pitchRad = 0;
  private dummyPos: Vec3 = { x: 0, y: 0, z: 0 };

  // Dummy strafe AI state
  private strafeDir = 1;
  private nextDirFlipSec = 1.4;
  private strafeTimerSec = 0;
  private comboPhaseSec = 0;

  // Live & accumulated metrics
  private onTarget = false;
  private inOptimalSpacing = false;
  private currentDistance = 2.7;

  private trackedTimeMs = 0;
  private timeOnTargetMs = 0;
  private timeInSpacingMs = 0;
  private timeCombinedMs = 0;
  private distanceWeightedSum = 0;

  // Optional LMB click tracking (500ms 1.8.9 invulnerability cooldown)
  private lastHitAtPerf = -Infinity;
  private hitFlashUntilPerf = 0;
  private clickHits = 0;
  private clickMisses = 0;
  private rawEvents: TimingEvent[] = [];

  private summary: AimTrackingSummary | null = null;

  public constructor() {
    this.runConfig = { ...useAimTrackingConfigStore.getState().config };
  }

  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    inputManager.start();
    this.unsubInput = inputManager.subscribe(this.handleInput);
    this.unsubConfig = useAimTrackingConfigStore.subscribe((state) => {
      if (this.phase === 'idle' || this.phase === 'finished') {
        this.runConfig = { ...state.config };
        this.notify();
      }
    });
    this.unsubAppSettings = useAppStore.subscribe(() => {
      this.renderCurrentFrame();
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('pointerlockchange', this.handlePointerLockChange);
      document.addEventListener('pointerlockerror', this.handlePointerLockError);
      document.addEventListener('mousemove', this.handleMouseMove);
    }
  }

  public bindCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.canvas === canvas) return;

    if (this.scene) {
      this.scene.dispose();
      this.scene = null;
    }
    this.canvas = canvas;

    if (this.canvas) {
      const fov = useAppStore.getState().settings.fov;
      this.scene = new AimTrackingScene(this.canvas, fov);
      this.renderCurrentFrame();
    }
  }

  public subscribe(listener: AimTrackingListener): () => void {
    this.attach();
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.stopLoop();
    this.exitPointerLockIfOwned();
    if (this.phase === 'running' || this.phase === 'paused') {
      inputManager.setTrainingActive(false);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
      document.removeEventListener('pointerlockerror', this.handlePointerLockError);
      document.removeEventListener('mousemove', this.handleMouseMove);
    }
    this.scene?.dispose();
    this.scene = null;
    this.canvas = null;
    this.unsubInput?.();
    this.unsubInput = null;
    this.unsubConfig?.();
    this.unsubConfig = null;
    this.unsubAppSettings?.();
    this.unsubAppSettings = null;
    this.attached = false;
    this.listeners.clear();
  }

  public getSnapshot(): AimTrackingSnapshot {
    const cfg =
      this.phase === 'idle'
        ? useAimTrackingConfigStore.getState().config
        : this.runConfig;
    const totalMs = cfg.durationSec * 1000;
    const remainingMs = Math.max(0, totalMs - this.elapsedMs);
    const denom = Math.max(1, this.trackedTimeMs);
    const hasSamples = this.trackedTimeMs > 0;

    return {
      phase: this.phase,
      pointerLocked: this.pointerLocked,
      pointerLockError: this.pointerLockError,
      strafeProfile: cfg.strafeProfile,
      durationSec: cfg.durationSec,
      clickTracking: cfg.clickTracking,
      autoSprint: cfg.autoSprint,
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
      hitCooldownReady: performance.now() - this.lastHitAtPerf >= HIT_COOLDOWN_MS,
      summary: this.summary,
    };
  }

  /**
   * Starts a fresh run and requests Pointer Lock on the 3D canvas.
   * Must be called from a user click/gesture so browsers allow Pointer Lock.
   */
  public start(): void {
    this.attach();
    this.stopLoop();
    inputManager.setTrainingActive(false);
    // A fresh start always begins from 'idle' (also when restarting from a paused run).
    this.phase = 'idle';
    this.runConfig = { ...useAimTrackingConfigStore.getState().config };
    this.resetRunState();
    this.pointerLockError = null;
    this.pendingStartOnLock = true;
    void soundEngine.unlock();

    this.renderCurrentFrame();
    this.requestLock(
      'Pointer Lock wurde vom Browser blockiert. Bitte direkt in die 3D-Szene klicken.',
    );
    this.notify();
  }

  /** Resumes a paused run by re-requesting Pointer Lock. */
  public resume(): void {
    if (this.phase !== 'paused') return;
    this.pointerLockError = null;
    this.pendingStartOnLock = true;
    this.requestLock(
      'Pointer Lock konnte nicht wiederhergestellt werden (Browser-Sperre direkt nach Escape – kurz warten und erneut klicken).',
    );
  }

  /**
   * Requests Pointer Lock on the canvas. Prefers raw/unadjusted mouse movement
   * (no OS acceleration, like Minecraft's raw input) and falls back to the
   * default lock if the browser does not support that option.
   */
  private requestLock(failureMessage: string): void {
    const canvas = this.canvas;
    if (!canvas || typeof canvas.requestPointerLock !== 'function') {
      this.pointerLockError = 'Pointer Lock wird in diesem Browser nicht unterstützt.';
      this.pendingStartOnLock = false;
      this.notify();
      return;
    }

    const fail = () => {
      if (document.pointerLockElement === canvas) return;
      this.pointerLockError = failureMessage;
      this.pendingStartOnLock = false;
      this.notify();
    };

    const plainRequest = () => {
      try {
        const result = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') {
          result.catch(fail);
        }
      } catch {
        fail();
      }
    };

    try {
      const result = (
        canvas.requestPointerLock as (options?: { unadjustedMovement?: boolean }) => unknown
      ).call(canvas, { unadjustedMovement: true }) as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'NotSupportedError') {
            plainRequest();
          } else {
            fail();
          }
        });
      }
    } catch {
      plainRequest();
    }
  }

  /** Finishes a paused or active run early and evaluates collected metrics. */
  public finishEarly(): void {
    if (this.phase !== 'running' && this.phase !== 'paused') return;
    this.finishRun();
  }

  /** Cancels and returns to setup without saving a session. */
  public cancel(): void {
    this.stopLoop();
    this.pendingStartOnLock = false;
    this.exitPointerLockIfOwned();
    inputManager.setTrainingActive(false);
    this.phase = 'idle';
    this.pointerLockError = null;
    this.resetArenaPositions();
    this.renderCurrentFrame();
    this.notify();
  }

  public returnToConfig(): void {
    this.cancel();
  }

  private resetArenaPositions(): void {
    this.playerPos = { x: 0, y: 0, z: 3.1 };
    this.dummyPos = { x: 0, y: 0, z: 0 };
    this.yawRad = 0;
    this.pitchRad = -0.14; // Aiming directly at dummy chest from eye height
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    this.strafeTimerSec = 0;
    this.comboPhaseSec = 0;
    this.nextDirFlipSec = this.rollFlipDuration();
    this.evaluateSpatialMetrics();
  }

  private resetRunState(): void {
    this.elapsedMs = 0;
    this.trackedTimeMs = 0;
    this.timeOnTargetMs = 0;
    this.timeInSpacingMs = 0;
    this.timeCombinedMs = 0;
    this.distanceWeightedSum = 0;
    this.clickHits = 0;
    this.clickMisses = 0;
    this.lastHitAtPerf = -Infinity;
    this.hitFlashUntilPerf = 0;
    this.rawEvents = [];
    this.summary = null;
    this.startedAtIso = '';
    this.resetArenaPositions();
  }

  private rollFlipDuration(): number {
    switch (this.runConfig.strafeProfile) {
      case 'fast-strafes':
        return 0.28 + Math.random() * 0.38;
      case 'combo-circle':
        return 0.85 + Math.random() * 0.75;
      case 'long-strafes':
      default:
        return 1.15 + Math.random() * 0.8;
    }
  }

  private handlePointerLockChange = (): void => {
    const isLocked = this.canvas !== null && document.pointerLockElement === this.canvas;
    this.pointerLocked = isLocked;

    if (isLocked) {
      this.pointerLockError = null;
      if (this.pendingStartOnLock || this.phase === 'paused') {
        this.pendingStartOnLock = false;
        const isFreshStart = this.phase !== 'paused';
        this.phase = 'running';
        if (isFreshStart) {
          this.startedAtIso = new Date().toISOString();
          soundEngine.play('start');
        }
        inputManager.setTrainingActive(true);
        this.lastFramePerf = performance.now();
        this.lastHudNotifyPerf = this.lastFramePerf;
        this.startLoop();
        this.notify();
      }
      return;
    }

    // Pointer lock was exited (typically via Escape)
    this.pendingStartOnLock = false;
    if (this.phase === 'running') {
      this.pauseRun();
    }
  };

  private pauseRun(): void {
    this.stopLoop();
    inputManager.setTrainingActive(false);
    this.phase = 'paused';
    this.pausedAtPerf = performance.now();
    this.exitPointerLockIfOwned();
    this.renderCurrentFrame();
    this.notify();
  }

  private handlePointerLockError = (): void => {
    this.pendingStartOnLock = false;
    this.pointerLockError =
      'Pointer Lock fehlgeschlagen. Klicke erneut auf "Start (Pointer Lock)".';
    this.notify();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.phase !== 'running' || !this.pointerLocked) return;

    const mcSens = useAppStore.getState().settings.mcSensitivity;
    const degPerPx = computeMinecraftDegPerPixel(mcSens);
    const radPerPx = degPerPx * (Math.PI / 180);

    // Clamp extreme single-frame browser pointer-lock spikes
    const mx = clamp(e.movementX, -400, 400);
    const my = clamp(e.movementY, -400, 400);

    this.yawRad -= mx * radPerPx;
    this.pitchRad = clamp(this.pitchRad - my * radPerPx, -Math.PI / 2, Math.PI / 2);
  };

  private handleInput = (event: NormalizedInputEvent): void => {
    if (event.repeat || event.kind !== 'down') return;

    if (event.code === 'Escape') {
      if (this.phase === 'running') {
        // 1st Escape: pause (browser usually exits Pointer Lock itself as well)
        this.pauseRun();
      } else if (
        this.phase === 'paused' &&
        performance.now() - this.pausedAtPerf > ESCAPE_DEBOUNCE_MS
      ) {
        // 2nd Escape while paused: end the run cleanly and evaluate it
        this.finishRun();
      } else if (this.pendingStartOnLock) {
        this.pendingStartOnLock = false;
        this.notify();
      }
      return;
    }

    if (
      this.phase === 'running' &&
      this.pointerLocked &&
      this.runConfig.clickTracking &&
      event.action === 'attack'
    ) {
      this.handleAttackClick(event);
    }
  };

  private handleAttackClick(event: NormalizedInputEvent): void {
    const now = event.timestamp;
    this.evaluateSpatialMetrics();

    if (this.onTarget && this.currentDistance <= HIT_REACH_MAX) {
      // 1.8.9 500ms invulnerability window: only register a hit when cooldown is ready
      if (now - this.lastHitAtPerf >= HIT_COOLDOWN_MS) {
        this.lastHitAtPerf = now;
        this.hitFlashUntilPerf = now + HIT_FLASH_MS;
        this.clickHits += 1;
        soundEngine.play('hit');

        this.rawEvents.push({
          id: `aim-${this.rawEvents.length + 1}`,
          timestamp: now,
          deltaMs: round1(this.currentDistance * 100),
          action: event.action,
          code: event.code,
          outcome: this.inOptimalSpacing ? 'perfect' : 'good',
          meta: {
            distanceBlocks: round2(this.currentDistance),
            inOptimalSpacing: this.inOptimalSpacing,
          },
        });
      }
      return;
    }

    // Clicked while crosshair was off-target or out of reach
    this.clickMisses += 1;
    soundEngine.play('miss', { volumeScale: 0.45 });
    this.rawEvents.push({
      id: `aim-${this.rawEvents.length + 1}`,
      timestamp: now,
      deltaMs: round1(this.currentDistance * 100),
      action: event.action,
      code: event.code,
      outcome: 'miss',
      meta: {
        distanceBlocks: round2(this.currentDistance),
        onTarget: this.onTarget,
      },
    });
  }

  private startLoop(): void {
    this.stopLoop();
    const step = (nowPerf: number) => {
      if (this.phase !== 'running') return;

      const rawDtMs = nowPerf - this.lastFramePerf;
      this.lastFramePerf = nowPerf;
      const dtMs = clamp(rawDtMs, 0, 50);
      const dtSec = dtMs / 1000;

      this.updateSimulation(dtSec, dtMs);
      this.renderCurrentFrame(nowPerf);

      const targetDurationMs = this.runConfig.durationSec * 1000;
      if (this.elapsedMs >= targetDurationMs) {
        this.finishRun();
        return;
      }

      if (nowPerf - this.lastHudNotifyPerf >= HUD_NOTIFY_INTERVAL_MS) {
        this.lastHudNotifyPerf = nowPerf;
        this.notify();
      }

      this.rafId = requestAnimationFrame(step);
    };

    this.rafId = requestAnimationFrame(step);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateSimulation(dtSec: number, dtMs: number): void {
    this.elapsedMs += dtMs;

    // 1. Player WASD movement relative to camera yaw
    const moveF = (inputManager.isActionPressed('moveForward') ? 1 : 0) -
      (inputManager.isActionPressed('moveBack') ? 1 : 0);
    const moveR = (inputManager.isActionPressed('moveRight') ? 1 : 0) -
      (inputManager.isActionPressed('moveLeft') ? 1 : 0);

    if (moveF !== 0 || moveR !== 0) {
      const fwdX = -Math.sin(this.yawRad);
      const fwdZ = -Math.cos(this.yawRad);
      const rightX = Math.cos(this.yawRad);
      const rightZ = -Math.sin(this.yawRad);

      let vx = fwdX * moveF + rightX * moveR;
      let vz = fwdZ * moveF + rightZ * moveR;
      const len = Math.hypot(vx, vz);
      if (len > 0) {
        vx /= len;
        vz /= len;
      }

      const isSprinting =
        moveF > 0 && (this.runConfig.autoSprint || inputManager.isActionPressed('sprint'));
      const speed = isSprinting ? SPRINT_SPEED : WALK_SPEED;

      this.playerPos.x = clamp(this.playerPos.x + vx * speed * dtSec, -ARENA_BOUND, ARENA_BOUND);
      this.playerPos.z = clamp(this.playerPos.z + vz * speed * dtSec, -ARENA_BOUND, ARENA_BOUND);
    }

    // 2. Dummy Strafe AI
    this.updateDummyMovement(dtSec);

    // 3. Enforce minimum horizontal separation (prevent walking inside the dummy)
    const sepX = this.playerPos.x - this.dummyPos.x;
    const sepZ = this.playerPos.z - this.dummyPos.z;
    const sepDist = Math.hypot(sepX, sepZ);
    if (sepDist > 0.0001 && sepDist < MIN_SEPARATION) {
      const push = MIN_SEPARATION - sepDist;
      this.playerPos.x = clamp(
        this.playerPos.x + (sepX / sepDist) * push,
        -ARENA_BOUND,
        ARENA_BOUND,
      );
      this.playerPos.z = clamp(
        this.playerPos.z + (sepZ / sepDist) * push,
        -ARENA_BOUND,
        ARENA_BOUND,
      );
    }

    // 4. Raycast & Spacing accumulation
    this.evaluateSpatialMetrics();

    if (dtMs > 0) {
      this.trackedTimeMs += dtMs;
      this.distanceWeightedSum += this.currentDistance * dtMs;
      if (this.onTarget) {
        this.timeOnTargetMs += dtMs;
      }
      if (this.inOptimalSpacing) {
        this.timeInSpacingMs += dtMs;
      }
      if (this.onTarget && this.inOptimalSpacing) {
        this.timeCombinedMs += dtMs;
      }
    }
  }

  private updateDummyMovement(dtSec: number): void {
    this.strafeTimerSec += dtSec;
    this.comboPhaseSec += dtSec;

    if (this.strafeTimerSec >= this.nextDirFlipSec) {
      this.strafeTimerSec = 0;
      this.strafeDir *= -1;
      this.nextDirFlipSec = this.rollFlipDuration();
    }

    // Vector from player to dummy on XZ plane
    let rx = this.dummyPos.x - this.playerPos.x;
    let rz = this.dummyPos.z - this.playerPos.z;
    let dist = Math.hypot(rx, rz);
    if (dist < 0.001) {
      rx = 0;
      rz = -1;
      dist = 1;
    }
    const radX = rx / dist;
    const radZ = rz / dist;
    // Perpendicular tangent (strafe) vector
    const tanX = -radZ;
    const tanZ = radX;

    // Desired center-to-center distance drifts slowly, so the player always has to
    // actively re-space with W/S (hitbox reach ≈ center distance − 0.3).
    let strafeSpeed = 4.2;
    let desiredDist = 3.35 + Math.sin(this.comboPhaseSec * 0.55) * 0.65;
    let radialGain = 1.1;

    if (this.runConfig.strafeProfile === 'fast-strafes') {
      strafeSpeed = 4.65;
      desiredDist = 3.25 + Math.sin(this.comboPhaseSec * 0.8) * 0.55;
      radialGain = 1.3;
    } else if (this.runConfig.strafeProfile === 'combo-circle') {
      strafeSpeed = 4.15;
      // Continuously varies target distance between ~2.0 and ~4.3 blocks so player must W/S space!
      desiredDist = 3.15 + Math.sin(this.comboPhaseSec * 1.45) * 1.15;
      radialGain = 2.7;
    }

    const radialSpeed = clamp((desiredDist - dist) * radialGain, -3.4, 3.4);

    let nextX =
      this.dummyPos.x + (tanX * strafeSpeed * this.strafeDir + radX * radialSpeed) * dtSec;
    let nextZ =
      this.dummyPos.z + (tanZ * strafeSpeed * this.strafeDir + radZ * radialSpeed) * dtSec;

    // Gentle pull back toward center if hitting arena wall
    if (Math.abs(nextX) > ARENA_BOUND - 0.5 || Math.abs(nextZ) > ARENA_BOUND - 0.5) {
      this.strafeDir *= -1;
      this.strafeTimerSec = 0;
      nextX = clamp(nextX, -ARENA_BOUND, ARENA_BOUND);
      nextZ = clamp(nextZ, -ARENA_BOUND, ARENA_BOUND);
    }

    this.dummyPos.x = nextX;
    this.dummyPos.z = nextZ;
  }

  private evaluateSpatialMetrics(): void {
    const eye: Vec3 = {
      x: this.playerPos.x,
      y: this.playerPos.y + PLAYER_EYE_HEIGHT,
      z: this.playerPos.z,
    };
    const dir = computeViewDirection(this.yawRad, this.pitchRad);

    this.onTarget = rayIntersectsHitbox(eye, dir, this.dummyPos) !== null;
    this.currentDistance = computeEyeToHitboxDistance(eye, this.dummyPos);
    this.inOptimalSpacing =
      this.currentDistance >= OPTIMAL_SPACING_MIN &&
      this.currentDistance <= OPTIMAL_SPACING_MAX;
  }

  private renderCurrentFrame(nowPerf = performance.now()): void {
    if (!this.scene) return;
    const fov = useAppStore.getState().settings.fov;
    this.scene.render({
      playerPos: this.playerPos,
      eyeHeight: PLAYER_EYE_HEIGHT,
      yawRad: this.yawRad,
      pitchRad: this.pitchRad,
      fov,
      dummyPos: this.dummyPos,
      onTarget: this.onTarget,
      inOptimalSpacing: this.inOptimalSpacing,
      hitFlashActive: nowPerf < this.hitFlashUntilPerf,
    });
  }

  private exitPointerLockIfOwned(): void {
    if (
      typeof document !== 'undefined' &&
      this.canvas !== null &&
      document.pointerLockElement === this.canvas
    ) {
      document.exitPointerLock();
    }
    this.pointerLocked = false;
  }

  private finishRun(): void {
    this.stopLoop();
    this.pendingStartOnLock = false;
    this.exitPointerLockIfOwned();
    inputManager.setTrainingActive(false);
    this.phase = 'finished';

    const durationMs = Math.max(1, Math.round(this.elapsedMs));
    const denom = Math.max(1, this.trackedTimeMs);

    const timeOnTargetPercent = round1((this.timeOnTargetMs / denom) * 100);
    const spacingPercent = round1((this.timeInSpacingMs / denom) * 100);
    const combinedPercent = round1((this.timeCombinedMs / denom) * 100);
    const avgDistanceBlocks =
      this.trackedTimeMs > 0 ? round2(this.distanceWeightedSum / denom) : 0;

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
    if (this.trackedTimeMs >= 1000) {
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
            timeOnTargetPercent,
            spacingPercent,
            combinedPercent,
            avgDistanceBlocks,
            ...(clickAccuracyPercent !== null ? { clickAccuracyPercent } : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes: `${this.runConfig.strafeProfile} · Aim ${timeOnTargetPercent.toFixed(1)}% · Spacing ${spacingPercent.toFixed(1)}% · Combined ${combinedPercent.toFixed(1)}%`,
      };
      useAppStore.getState().recordSession(session);
      savedSession = session;
    }

    this.summary = {
      score,
      durationMs,
      strafeProfile: this.runConfig.strafeProfile,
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
