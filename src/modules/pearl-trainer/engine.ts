import { RecentTimingEvents } from '../../core/analytics/recentTimingEvents';
import { held, pearlBar } from '../../core/ui/hotbar';
import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager, isRestartInput } from '../../core/input/inputManager';
import {
  clamp,
  createInputBridge,
  DEFAULT_ROLLING_TICKS,
  eyePosition,
  LivingEntityState,
  Mc189Simulation,
  predictEnderPearlTrajectory,
  replayShortcutCode,
  TickRecorder,
  type BlockFace,
  type PhysicsEvent,
  type ProjectileState,
  type ReplayClip,
  type TickInput,
  type Vec3,
} from '../../core/physics/mc189';
import { Mc189Renderer, type RenderTrajectory, type ReplayPlaybackState } from '../../core/render/mc189Renderer';
import { useAppStore } from '../../core/storage/appStore';
import { record3dSession } from '../../core/storage/replayDraft';
import type {
  AudioCueType,
  KeybindAction,
  KeybindConfig,
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
} from '../../core/types';
import {
  blockColorForPearlArena,
  BRIDGE_BLOCK,
  buildScenarioForConfig,
  CLUTCH_PLACED_BLOCK,
  diagnosePearlThrow,
  isPlayerOnTargetTop,
  OBSTACLE_BLOCK,
  targetAt,
  type PearlScenario,
  type PlatformBounds,
} from './arena';
import { usePearlTrainerConfigStore } from './configStore';
import type {
  HotbarRole,
  PearlThrowOutcome,
  PearlTrainerConfig,
  PearlTrainerPhase,
  PearlTrainerSnapshot,
  PearlTrainerSummary,
  PostThrowTrail,
  ThrowDiagnosis,
  ThrowRecord,
} from './types';

export const PEARL_TRAINER_MODULE_ID: ModuleId = 'pearl-trainer';

const HUD_NOTIFY_INTERVAL_MS = 40;
const POST_THROW_TRAIL_DURATION_MS = 3500;
const MAX_PEARL_FLIGHT_TICKS = 120;
const STABLE_TOP_TICKS = 4; // 200 ms onGround stability on target top
const STABLE_CLUTCH_TICKS = 5; // 250 ms onGround stability after block clutch
const MAX_STORED_EVENTS = 250;

const HOTBAR_ACTIONS: readonly KeybindAction[] = [
  'hotbar1',
  'hotbar2',
  'hotbar3',
  'hotbar4',
  'hotbar5',
  'hotbar6',
  'hotbar7',
  'hotbar8',
  'hotbar9',
];

const round1 = (v: number) => Math.round(v * 10) / 10;

export function pearlResetCode(keys: KeybindConfig): string {
  return keys.restartRun;
}

type AttemptState = 'aiming' | 'in-flight' | 'settling' | 'pending-reset';

interface ActiveThrowState {
  readonly pearl: ProjectileState;
  readonly origin: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly thrownAtMs: number;
  readonly reactionMs: number;
  readonly switchToThrowMs: number | null;
  flightTicks: number;
  readonly points: Vec3[];
  impact: {
    pos: Vec3;
    blockPos: Vec3;
    face: BlockFace;
    target: PlatformBounds | null;
    hitTopOfTarget: boolean;
    hitObstacle: boolean;
  } | null;
}

export interface PearlRunCallbacks {
  onCue?: (cue: AudioCueType, volumeScale?: number) => void;
  random?: () => number;
  seed?: number;
}

/**
 * Pure TypeScript 1.8.9 headless training run for [07] pearl-trainer.
 * Zero DOM/WebGL dependencies so every mode, clutch window and scoring rule can be unit-tested.
 */
export class PearlTrainerRun {
  readonly config: PearlTrainerConfig;
  sim!: Mc189Simulation;
  scenario!: PearlScenario;

  done = false;
  elapsedMs = 0;
  level: number;
  reachedLevel: number;
  roundIndex = 0;
  levelLivesRemaining: number | null;

  // Live toggles
  arcPreviewEnabled: boolean;
  arcPreviewUsedInRun: boolean;

  // Hotbar state
  activeSlot: number;
  private switchedToPearlAtMs: number | null = null;

  // Counters
  cleanLandings = 0;
  sideWallHits = 0;
  blockClutchSaves = 0;
  misses = 0;
  streak = 0;
  bestStreak = 0;

  readonly throws: ThrowRecord[] = [];
  private readonly eventHistory = new RecentTimingEvents(MAX_STORED_EVENTS);
  get rawEvents() { return this.eventHistory.snapshot(); }
  lastDiagnosis: ThrowDiagnosis | null = null;
  postThrowTrail: PostThrowTrail | null = null;
  statusBanner: string | null = null;
  lastFailClip: ReplayClip | null = null;
  lastFailReason: string | null = null;
  readonly recorder: TickRecorder;

  // Attempt internal state
  private attemptState: AttemptState = 'aiming';
  private attemptStartMs = 0;
  private reactionStartMs = 0;
  private knockbackApplied = false;
  private pearlThrownThisAttempt = false;
  private pearlThrowRequested = false;
  private activeThrow: ActiveThrowState | null = null;
  private stableGroundTicks = 0;
  private clutchWindowActiveFlag = false;
  private readonly placedBlocks: Vec3[] = [];
  private clutchStartIndex = 0;
  private groundOutcome: PearlThrowOutcome | null = null;
  private pendingResetAtMs: number | null = null;
  private pendingAdvanceScenario = false;
  private obstacleRoundSeed = 0;

  private unsubscribeSim?: () => void;
  private unsubscribePreview?: () => void;
  private preview?: {
    posX: number; posY: number; posZ: number; eyeHeight: number; yaw: number; pitch: number;
    trajectory: ReturnType<typeof predictEnderPearlTrajectory>;
  };
  private readonly readRawInput: () => TickInput;
  private readonly random: () => number;
  private readonly seed?: number;
  private readonly onCue?: (cue: AudioCueType, volumeScale?: number) => void;

  constructor(
    config: PearlTrainerConfig,
    readRawInput: () => TickInput,
    callbacks: PearlRunCallbacks = {},
  ) {
    this.config = {
      ...config,
      hotbar: { ...config.hotbar },
      progressive: { ...config.progressive },
      voidClutch: { ...config.voidClutch },
      obstacleArc: { ...config.obstacleArc },
    };
    this.readRawInput = readRawInput;
    this.random = callbacks.random ?? Math.random;
    this.seed = callbacks.seed;
    this.onCue = callbacks.onCue;

    this.level =
      config.mode === 'progressive-platforms'
        ? clamp(config.progressive.startLevel, 1, config.progressive.maxLevels)
        : 1;
    this.reachedLevel = this.level;
    this.levelLivesRemaining =
      config.mode === 'progressive-platforms' &&
      !config.progressive.endless &&
      config.progressive.livesPerLevel > 0
        ? config.progressive.livesPerLevel
        : null;

    this.arcPreviewEnabled = config.runMode === 'practice' && config.showArcPreview;
    this.arcPreviewUsedInRun = this.arcPreviewEnabled;
    this.activeSlot = this.initialSlotForMode();
    this.recorder = new TickRecorder({ fullRun: true, rollingBuffer: true, maxRollingTicks: DEFAULT_ROLLING_TICKS });

    this.loadScenario();
  }

  get isEndless(): boolean {
    return this.config.mode === 'progressive-platforms'
      ? !!this.config.progressive.endless
      : this.totalRounds === null;
  }

  get maxLevels(): number {
    return this.config.mode === 'progressive-platforms' ? this.config.progressive.maxLevels : 1;
  }

  get totalRounds(): number | null {
    if (this.config.mode === 'void-clutch') {
      return this.config.voidClutch.rounds > 0 ? this.config.voidClutch.rounds : null;
    }
    if (this.config.mode === 'obstacle-arc') {
      return this.config.obstacleArc.rounds > 0 ? this.config.obstacleArc.rounds : null;
    }
    return null;
  }

  get activeRole(): HotbarRole {
    if (this.activeSlot === this.config.hotbar.pearlSlot) return 'pearl';
    if (this.activeSlot === this.config.hotbar.blocksSlot) return 'blocks';
    return 'sword';
  }

  get switchRequiredPending(): boolean {
    return (
      this.config.mode === 'obstacle-arc' &&
      this.config.obstacleArc.requireHotbarSwitch &&
      this.attemptState === 'aiming' &&
      this.activeRole !== 'pearl'
    );
  }

  get clutchWindowActive(): boolean {
    return this.clutchWindowActiveFlag;
  }

  get blocksPlacedInAttempt(): number {
    return this.placedBlocks.length;
  }

  get pearlInFlight(): boolean {
    return this.attemptState === 'in-flight';
  }

  get totalAttempts(): number {
    return this.cleanLandings + this.sideWallHits + this.blockClutchSaves + this.misses;
  }

  get successes(): number {
    return this.cleanLandings + this.blockClutchSaves;
  }

  get successRatePercent(): number {
    const total = this.totalAttempts;
    return total > 0 ? round1((this.successes / total) * 100) : 0;
  }

  get flickTimerTotalMs(): number | null {
    if (this.config.mode !== 'obstacle-arc' || this.config.obstacleArc.flickTimerSec <= 0) {
      return null;
    }
    return Math.round(this.config.obstacleArc.flickTimerSec * 1000);
  }

  get flickTimerRemainingMs(): number | null {
    const total = this.flickTimerTotalMs;
    if (total === null) return null;
    if (this.attemptState !== 'aiming') return 0;
    return Math.max(0, Math.round(total - (this.elapsedMs - this.attemptStartMs)));
  }

  toggleArcPreview(): boolean {
    if (this.config.runMode !== 'practice') return false;
    this.arcPreviewEnabled = !this.arcPreviewEnabled;
    if (this.arcPreviewEnabled) this.arcPreviewUsedInRun = true;
    return this.arcPreviewEnabled;
  }

  selectSlot(slot: number) {
    const clamped = clamp(Math.round(slot), 1, 9);
    if (this.activeSlot === clamped) return;
    this.activeSlot = clamped;
    if (
      clamped === this.config.hotbar.pearlSlot &&
      this.attemptState === 'aiming' &&
      this.switchedToPearlAtMs === null
    ) {
      this.switchedToPearlAtMs = this.elapsedMs;
    }
  }

  cycleRoleSlot(delta: 1 | -1) {
    const slots = [
      this.config.hotbar.swordSlot,
      this.config.hotbar.pearlSlot,
      this.config.hotbar.blocksSlot,
    ];
    const idx = slots.indexOf(this.activeSlot);
    const nextIdx = idx < 0 ? 1 : (idx + delta + slots.length) % slots.length;
    this.selectSlot(slots[nextIdx]);
  }

  manualReset() {
    if (this.done) return;
    this.readRawInput(); // Flush queued clicks from previous attempt
    if (this.pendingAdvanceScenario) this.loadScenario();
    else this.resetSameScenario();
  }

  advance(deltaMs: number) {
    if (this.done) return;
    const dt = Math.max(0, deltaMs);
    this.sim.advance(dt);
    this.elapsedMs += dt;

    // Check obstacle-arc flick timer expiration
    if (
      this.attemptState === 'aiming' &&
      this.flickTimerTotalMs !== null &&
      this.elapsedMs - this.attemptStartMs >= this.flickTimerTotalMs
    ) {
      this.resolveTimeout();
    }

    // Handle scheduled auto-reset without dropping Pointer Lock
    if (
      this.attemptState === 'pending-reset' &&
      this.pendingResetAtMs !== null &&
      this.elapsedMs >= this.pendingResetAtMs
    ) {
      this.pendingResetAtMs = null;
      if (this.done) return;
      if (this.pendingAdvanceScenario) {
        this.loadScenario();
      } else {
        this.resetSameScenario();
      }
    }
  }

  private predictArc() {
    // Smooth rendering often samples the same launch pose many times. A mouse
    // turn can change it even before the next tick, so tick count is no cache key.
    const { posX, posY, posZ, eyeHeight, yaw, pitch } = this.sim.player;
    const prev = this.preview;
    if (prev && prev.posX === posX && prev.posY === posY && prev.posZ === posZ &&
      prev.eyeHeight === eyeHeight && prev.yaw === yaw && prev.pitch === pitch) return prev.trajectory;
    this.unsubscribePreview ??= this.sim.world.subscribe(() => { this.preview = undefined; });
    const trajectory = predictEnderPearlTrajectory(this.sim, MAX_PEARL_FLIGHT_TICKS);
    this.preview = { posX, posY, posZ, eyeHeight, yaw, pitch, trajectory };
    return trajectory;
  }

  /**
   * Produces 3D trajectories for Mc189Renderer:
   * - Live 1.8.9 Arc-Preview (strictly via predictEnderPearlTrajectory) when Practice + enabled
   * - Post-Throw actual 1.8.9 flight trail + impact marker
   */
  getRenderTrajectories(): RenderTrajectory[] {
    const list: RenderTrajectory[] = [];

    if (
      this.config.showPostThrowTrail &&
      this.postThrowTrail &&
      this.elapsedMs < this.postThrowTrail.expiresAtMs &&
      this.postThrowTrail.points.length >= 2
    ) {
      const color =
        this.postThrowTrail.outcome === 'CLEAN_LANDING' ||
        this.postThrowTrail.outcome === 'CLUTCH_SUCCESS'
          ? 0x16a34a
          : this.postThrowTrail.outcome === 'SIDE_WALL_HIT'
            ? 0xd97706
            : 0xdc2626;
      list.push({
        id: 'post-throw-trail',
        points: this.postThrowTrail.points,
        color,
        opacity: 0.92,
        impactPos: this.postThrowTrail.impactPos,
        impactColor: color,
        impactRadius: 0.22,
      });
    }

    // The projectile mesh retires on the impact tick. Show the final swept
    // segment up to the actual contact while the player is still falling.
    const impact = this.activeThrow?.impact;
    if (this.config.showPostThrowTrail && this.activeThrow && impact) {
      list.push({
        id: 'post-throw-trail',
        points: this.activeThrow.points,
        color: 0x295469,
        impactPos: impact.pos,
      });
    }

    if (
      this.arcPreviewEnabled && this.activeRole === 'pearl' &&
      this.attemptState === 'aiming' &&
      !this.done
    ) {
      const predicted = this.predictArc();
      let impactColor = 0xef4444; // miss / void
      if (predicted.impact) {
        const hitTarget = targetAt(this.scenario, predicted.impact.blockPos);
        if (
          hitTarget && predicted.impact.teleportPos &&
          predicted.impact.face === 'UP' &&
          predicted.impact.blockPos.y === hitTarget.topY
        ) {
          impactColor = 0x10b981; // clean top landing
        } else if (hitTarget) {
          impactColor = 0xf59e0b; // side-wall hit
        }
      }
      list.push({
        id: 'live-arc-preview',
        points: predicted.points,
        color: 0x0284c7,
        opacity: 0.85,
        impactPos: predicted.impact?.pos ?? null,
        impactColor,
        impactRadius: 0.18,
      });
    }

    return list;
  }

  private initialSlotForMode(): number {
    if (this.config.mode === 'obstacle-arc' && this.config.obstacleArc.requireHotbarSwitch) {
      return this.config.hotbar.swordSlot;
    }
    return this.config.hotbar.pearlSlot;
  }

  private loadScenario() {
    this.scenario = buildScenarioForConfig(
      this.config,
      this.level,
      this.obstacleRoundSeed,
      this.random,
    );
    this.rebuildSimulationFromScenario();
  }

  private resetSameScenario() {
    if (this.config.mode === 'void-clutch') {
      this.loadScenario();
      return;
    }
    this.rebuildSimulationFromScenario();
  }

  private clearAttempt() {
    this.unsubscribePreview?.();
    this.unsubscribePreview = this.preview = undefined;
    this.unsubscribeSim?.();
    this.unsubscribeSim = undefined;
    this.recorder.dispose();
    if (this.sim) {
      for (const shot of [...this.sim.projectiles]) this.sim.removeProjectile(shot);
      for (const { x, y, z } of this.placedBlocks) this.sim.world.removeBlock(x, y, z);
    }
    this.placedBlocks.length = 0;
    this.activeThrow = null;
    this.postThrowTrail = null;
    this.statusBanner = null;
  }

  private rebuildSimulationFromScenario() {
    this.clearAttempt();

    const s = this.scenario;
    const player = new LivingEntityState(s.spawnPos.x, s.spawnPos.y, s.spawnPos.z, s.spawnOnGround);
    player.yaw = player.prevYaw = s.spawnYaw;
    player.pitch = player.prevPitch = s.spawnPitch;
    player.motionX = s.spawnMotion.x;
    player.motionY = s.spawnMotion.y;
    player.motionZ = s.spawnMotion.z;

    this.sim = new Mc189Simulation({
      world: s.world,
      player,
      disableRandomSpread: this.config.disableRandomSpread,
      block: CLUTCH_PLACED_BLOCK,
      profile: { simulatedPingMs: useAppStore.getState().settings.simulatedPingMs },
      seed: this.seed,
      readInput: () => this.buildTickInput(this.readRawInput()),
    });
    this.unsubscribeSim = this.sim.subscribe(this.onPhysicsEvent);
    this.recorder.attach(this.sim);

    this.attemptState = 'aiming';
    this.attemptStartMs = this.elapsedMs;
    this.reactionStartMs = this.elapsedMs;
    this.knockbackApplied = s.knockbackImpulse === null;
    this.pearlThrownThisAttempt = false;
    this.pearlThrowRequested = false;
    this.stableGroundTicks = 0;
    this.groundOutcome = null;
    this.clutchWindowActiveFlag = false;
    this.clutchStartIndex = 0;
    this.pendingResetAtMs = null;
    this.pendingAdvanceScenario = false;
    this.activeSlot = this.initialSlotForMode();
    this.switchedToPearlAtMs =
      this.activeSlot === this.config.hotbar.pearlSlot ? this.elapsedMs : null;
  }

  private buildTickInput(raw: TickInput): TickInput {
    const role = this.activeRole;

    // Movement always allowed in MC 1.8.9 (needed for strafing, adjusting on platform & block clutch)
    const base: TickInput = {
      forwardHeld: raw.forwardHeld,
      backHeld: raw.backHeld,
      moveForward: raw.moveForward,
      moveStrafe: raw.moveStrafe,
      jump: raw.jump,
      sneak: raw.sneak,
      sprint: raw.sprint,
      attackClicks: 0,
      attackHeld: false,
    };

    if (role === 'blocks') {
      return { ...base, useClicks: raw.useClicks, useHeld: raw.useHeld, heldItem: 'block' };
    }

    if (this.attemptState === 'pending-reset') {
      return { ...base, useClicks: 0, useHeld: false, heldItem: 'sword' };
    }

    if (role === 'pearl') {
      const canThrow =
        this.attemptState === 'aiming' && !this.pearlThrownThisAttempt && !this.pearlThrowRequested;
      // Only allow discrete click to fire exactly one pearl per attempt
      const clicks = canThrow ? this.limitToOneClick(raw.useClicks) : 0;
      if (canThrow && this.hasClicks(clicks)) {
        this.pearlThrowRequested = true;
      }
      return {
        ...base,
        useClicks: clicks,
        useHeld: false,
        heldItem: 'ender_pearl',
      };
    }

    // Sword slot: if player tries to throw while switch is required, remind them via HUD banner
    if (
      this.switchRequiredPending &&
      this.hasClicks(raw.useClicks)
    ) {
      this.statusBanner = `Erst auf Pearl-Slot [${this.config.hotbar.pearlSlot}] wechseln!`;
      this.onCue?.('miss', 0.25);
    }

    return {
      ...base,
      useClicks: 0,
      useHeld: false,
      heldItem: 'sword',
    };
  }

  private hasClicks(clicks: TickInput['useClicks']): boolean {
    if (typeof clicks === 'number') return clicks > 0;
    return (clicks?.length ?? 0) > 0;
  }

  private limitToOneClick(clicks: TickInput['useClicks']): TickInput['useClicks'] {
    if (typeof clicks === 'number') return clicks > 0 ? 1 : 0;
    if (clicks && clicks.length > 0) return [clicks[0]];
    return 0;
  }

  private onPhysicsEvent = (event: PhysicsEvent) => {
    switch (event.type) {
      case 'projectileSpawned':
        if (event.projectile.type === 'ender_pearl' && event.projectile.owner === this.sim.player) {
          this.handlePearlSpawned(event.projectile, event.position);
        }
        break;
      case 'projectileHitBlock':
        if (this.activeThrow && event.projectile === this.activeThrow.pearl) {
          this.handlePearlHitBlock(event.blockPos, event.hitVec, event.face);
        }
        break;
      case 'enderPearlTeleport':
        if (this.activeThrow && event.projectile === this.activeThrow.pearl) {
          this.handlePearlTeleport();
        }
        break;
      case 'blockPlaced':
        this.placedBlocks.push(event.blockPos);
        this.onCue?.('tick', 0.45);
        break;
      case 'tick':
        this.handleTick(event.tick);
        break;
    }
  };

  private handlePearlSpawned(pearl: ProjectileState, spawnPos: Vec3) {
    this.pearlThrownThisAttempt = true;
    this.attemptState = 'in-flight';
    this.lastDiagnosis = null;
    this.statusBanner = null;

    const p = this.sim.player;
    const requireSwitch =
      this.config.mode === 'obstacle-arc' && this.config.obstacleArc.requireHotbarSwitch;
    const switchToThrowMs =
      requireSwitch && this.switchedToPearlAtMs !== null
        ? Math.max(0, this.elapsedMs - this.switchedToPearlAtMs)
        : null;

    this.activeThrow = {
      pearl,
      origin: eyePosition(p),
      yaw: p.yaw,
      pitch: p.pitch,
      thrownAtMs: this.elapsedMs,
      reactionMs: Math.max(0, this.elapsedMs - this.reactionStartMs),
      switchToThrowMs,
      flightTicks: 0,
      points: [{ ...spawnPos }],
      impact: null,
    };
  }

  private handlePearlHitBlock(blockPos: Vec3, hitVec: Vec3, face: BlockFace) {
    const t = this.activeThrow;
    if (!t) return;
    t.points.push({ ...hitVec });
    t.flightTicks = t.pearl.ticksInAir;

    const block = this.sim.world.getBlock(blockPos.x, blockPos.y, blockPos.z);
    const target = targetAt(this.scenario, blockPos);
    const hitTopOfTarget = !!target && face === 'UP' && blockPos.y === target.topY;
    const hitObstacle =
      this.scenario.obstacle !== null &&
      (block === OBSTACLE_BLOCK ||
        (this.config.mode === 'obstacle-arc' && block === BRIDGE_BLOCK));

    t.impact = {
      pos: { ...hitVec },
      blockPos: { ...blockPos },
      face,
      target,
      hitTopOfTarget,
      hitObstacle,
    };
  }

  private handlePearlTeleport() {
    const t = this.activeThrow;
    if (!t || !t.impact) return;

    // If pearl hit obstacle or missed target platform completely (e.g. hit start platform)
    if (t.impact.hitObstacle || !t.impact.target) {
      this.resolveAttempt('MISS', t);
      return;
    }

    // Hit target platform (either top or side wall) -> verify real 1.8.9 player settlement
    this.attemptState = 'settling';
    this.stableGroundTicks = 0;

    if (!t.impact.hitTopOfTarget) {
      if (this.config.mode === 'void-clutch' && this.config.voidClutch.blockClutchEnabled) {
        this.clutchWindowActiveFlag = true;
        this.clutchStartIndex = this.placedBlocks.length;
        this.statusBanner = `SEITENWAND! Slot [${this.config.hotbar.blocksSlot}] → Blöcke platzieren!`;
        this.onCue?.('countdown', 0.6);
      } else {
        this.statusBanner = 'Side-Wall-Hit – Spieler rutscht ab…';
      }
    }
  }

  private handleTick(simTick: number) {
    if (this.done) return;
    const p = this.sim.player;

    // 1. Trigger delayed knockback in void-clutch knockback-bridge mode
    if (
      this.attemptState === 'aiming' &&
      !this.knockbackApplied &&
      this.scenario.knockbackImpulse &&
      simTick >= this.scenario.knockbackDelayTicks
    ) {
      this.knockbackApplied = true;
      const impulse = this.scenario.knockbackImpulse;
      this.sim.delay(this.sim.oneWayTicks, 'post', () => {
        p.motionX = impulse.x;
        p.motionY = impulse.y;
        p.motionZ = impulse.z;
        p.onGround = false;
      });
      this.reactionStartMs = this.elapsedMs;
      this.statusBanner = 'KNOCKBACK! Umdrehen & Pearlen!';
      this.onCue?.('tick', 0.65);
    }

    // 2. Track active pearl flight points & timeout / void miss
    if (this.attemptState === 'in-flight' && this.activeThrow) {
      const t = this.activeThrow;
      t.flightTicks = t.pearl.ticksInAir;
      if (!this.sim.projectiles.includes(t.pearl)) {
        // Removed without a target teleport (e.g. no space for the player).
        this.resolveAttempt('MISS', t);
        return;
      }
      t.points.push({ x: t.pearl.posX, y: t.pearl.posY, z: t.pearl.posZ });
      if (t.flightTicks >= MAX_PEARL_FLIGHT_TICKS || t.pearl.posY < this.scenario.voidResetY - 12 ||
        p.posY < this.scenario.voidResetY) {
        this.sim.removeProjectile(t.pearl);
        this.resolveAttempt('MISS', t);
        return;
      }
      return;
    }

    // 3. Player fell into void before throwing at all
    if (this.attemptState === 'aiming' && p.posY < this.scenario.voidResetY) {
      const emptyThrow: ActiveThrowState = {
        pearl: null as unknown as ProjectileState,
        origin: eyePosition(p),
        yaw: p.yaw,
        pitch: p.pitch,
        thrownAtMs: this.elapsedMs,
        reactionMs: Math.max(0, this.elapsedMs - this.reactionStartMs),
        switchToThrowMs: null,
        flightTicks: 0,
        points: [eyePosition(p)],
        impact: null,
      };
      this.resolveAttempt('MISS', emptyThrow, 'Ins Void gefallen (kein Pearl-Wurf)');
      return;
    }

    // 4. Settling after teleport onto target top or wall-clutch
    if (this.attemptState === 'settling' && this.activeThrow) {
      const t = this.activeThrow;
      const impact = t.impact;
      if (!impact?.target) return;
      const failure = impact.hitTopOfTarget ? 'MISS' : 'SIDE_WALL_HIT';
      if (p.posY < this.scenario.voidResetY) {
        this.resolveAttempt(failure, t);
        return;
      }
      if (!p.onGround) {
        this.stableGroundTicks = 0;
        return;
      }
      const feet = p.boundingBox.stretch(0, -0.001, 0);
      const saved = this.clutchWindowActiveFlag && this.placedBlocks.some(({ x, y, z }, i) =>
        i >= this.clutchStartIndex && y + 1 === p.posY &&
        this.sim.world.getBlock(x, y, z) === CLUTCH_PLACED_BLOCK &&
        feet.intersectsWith(CLUTCH_PLACED_BLOCK.bounds.offset(x, y, z)));
      const outcome = saved ? 'CLUTCH_SUCCESS'
        : impact.hitTopOfTarget && isPlayerOnTargetTop(p, impact.target) ? 'CLEAN_LANDING' : failure;
      this.stableGroundTicks = outcome === this.groundOutcome ? this.stableGroundTicks + 1 : 1;
      this.groundOutcome = outcome;
      const requiredTicks = saved ? STABLE_CLUTCH_TICKS : STABLE_TOP_TICKS;
      if (this.stableGroundTicks >= requiredTicks) this.resolveAttempt(outcome, t);
    }
  }

  private resolveTimeout() {
    const p = this.sim.player;
    const diagnosis = diagnosePearlThrow({
      outcome: 'MISS',
      throwOrigin: eyePosition(p),
      throwYawDeg: p.yaw,
      throwPitchDeg: p.pitch,
      flightTicks: 0,
      reactionMs: this.flickTimerTotalMs ?? 0,
      switchToThrowMs: null,
      blocksPlaced: 0,
      target: this.scenario.target,
      obstacle: this.scenario.obstacle,
      impact: null,
      trajectoryPoints: [eyePosition(p)],
      timeoutSec: this.config.obstacleArc.flickTimerSec,
    });
    this.commitOutcome(diagnosis, null);
  }

  private resolveAttempt(
    outcome: PearlThrowOutcome,
    t: ActiveThrowState,
    headlineOverride?: string,
  ) {
    const diagnosis = diagnosePearlThrow({
      outcome,
      throwOrigin: t.origin,
      throwYawDeg: t.yaw,
      throwPitchDeg: t.pitch,
      flightTicks: t.flightTicks,
      reactionMs: t.reactionMs,
      switchToThrowMs: t.switchToThrowMs,
      blocksPlaced: this.blocksPlacedInAttempt,
      target: t.impact?.target ?? this.scenario.target,
      obstacle: this.scenario.obstacle,
      impact: t.impact
        ? {
            pos: t.impact.pos,
            blockPos: t.impact.blockPos,
            face: t.impact.face,
            hitObstacle: t.impact.hitObstacle,
          }
        : null,
      trajectoryPoints: t.points,
    });

    const finalDiagnosis: ThrowDiagnosis = headlineOverride
      ? { ...diagnosis, headline: headlineOverride }
      : diagnosis;

    const trail: PostThrowTrail | null =
      t.points.length >= 2
        ? {
            points: [...t.points],
            impactPos: t.impact?.pos ?? null,
            outcome,
            expiresAtMs: this.elapsedMs + POST_THROW_TRAIL_DURATION_MS,
          }
        : null;

    this.commitOutcome(finalDiagnosis, trail);
  }

  private commitOutcome(diagnosis: ThrowDiagnosis, trail: PostThrowTrail | null) {
    this.clutchWindowActiveFlag = false;
    this.lastDiagnosis = diagnosis;
    this.recorder.annotate({ pearlOutcome: diagnosis.outcome, deviation: diagnosis.missDistanceBlocks });
    this.postThrowTrail = trail;

    if (diagnosis.outcome === 'MISS' || diagnosis.outcome === 'SIDE_WALL_HIT') {
      this.lastFailReason = diagnosis.headline;
      this.lastFailClip = this.recorder.captureClip();
    }

    const isSuccess =
      diagnosis.outcome === 'CLEAN_LANDING' || diagnosis.outcome === 'CLUTCH_SUCCESS';

    if (diagnosis.outcome === 'CLEAN_LANDING') this.cleanLandings++;
    else if (diagnosis.outcome === 'CLUTCH_SUCCESS') this.blockClutchSaves++;
    else if (diagnosis.outcome === 'SIDE_WALL_HIT') this.sideWallHits++;
    else this.misses++;

    if (isSuccess) {
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      this.onCue?.(diagnosis.outcome === 'CLUTCH_SUCCESS' ? 'accent' : 'hit');
    } else {
      this.streak = 0;
      this.onCue?.('miss', 0.45);
    }

    const record: ThrowRecord = {
      attemptIndex: this.throws.length + 1,
      level: this.level,
      outcome: diagnosis.outcome,
      headline: diagnosis.headline,
      telemetryLine: diagnosis.telemetryLine,
      missDistanceBlocks: diagnosis.missDistanceBlocks,
      reactionMs: diagnosis.reactionMs,
      switchToThrowMs: diagnosis.switchToThrowMs,
      flightTimeSec: diagnosis.flightTimeSec,
      throwPitchDeg: diagnosis.throwPitchDeg,
      blocksPlaced: diagnosis.blocksPlaced,
      timestampMs: Math.round(this.elapsedMs),
    };
    this.throws.push(record);

    this.eventHistory.push({
      id: `pearl-${record.attemptIndex}`,
      timestamp: record.timestampMs,
      action: 'useItem',
      code: 'Mouse2',
      deltaMs: record.switchToThrowMs ?? record.reactionMs,
      outcome:
        diagnosis.outcome === 'CLEAN_LANDING'
          ? 'perfect'
          : diagnosis.outcome === 'CLUTCH_SUCCESS'
            ? 'good'
            : 'miss',
      meta: {
        level: record.level,
        result: record.outcome,
        missDistanceBlocks: record.missDistanceBlocks,
        flightTimeSec: record.flightTimeSec,
        throwPitchDeg: record.throwPitchDeg,
        blocksPlaced: record.blocksPlaced,
      },
    });

    this.statusBanner = diagnosis.headline;
    this.attemptState = 'pending-reset';
    this.activeThrow = null;

    // Mode progression & completion checks
    if (this.config.mode === 'progressive-platforms') {
      if (isSuccess) {
        if (this.level >= this.config.progressive.maxLevels) {
          this.reachedLevel = this.config.progressive.maxLevels;
          if (this.config.progressive.endless) {
            this.level = clamp(this.config.progressive.startLevel, 1, this.config.progressive.maxLevels);
            this.roundIndex++;
            this.pendingAdvanceScenario = true;
            this.pendingResetAtMs = this.elapsedMs + 550;
            return;
          }
          this.done = true;
          return;
        }
        this.level++;
        this.reachedLevel = Math.max(this.reachedLevel, this.level);
        if (!this.config.progressive.endless && this.config.progressive.livesPerLevel > 0) {
          this.levelLivesRemaining = this.config.progressive.livesPerLevel;
        }
        this.pendingAdvanceScenario = true;
        this.pendingResetAtMs = this.elapsedMs + 550;
      } else {
        if (!this.config.progressive.endless && this.levelLivesRemaining !== null) {
          this.levelLivesRemaining--;
          if (this.levelLivesRemaining <= 0) {
            this.done = true;
            return;
          }
        }
        // Retry the same level geometry.
        this.pendingAdvanceScenario = false;
        this.pendingResetAtMs = this.elapsedMs + 280;
      }
      return;
    }

    // void-clutch and obstacle-arc round tracking
    this.roundIndex++;
    const limit = this.totalRounds;
    if (limit !== null && this.roundIndex >= limit) {
      this.done = true;
      return;
    }

    if (this.config.mode === 'obstacle-arc') {
      if (isSuccess) {
        this.obstacleRoundSeed++;
        this.pendingAdvanceScenario = true;
        this.pendingResetAtMs = this.elapsedMs + 550;
      } else {
        // Keep the same wall and target geometry.
        this.pendingAdvanceScenario = false;
        this.pendingResetAtMs = this.elapsedMs + 300;
      }
      return;
    }

    // void-clutch: fresh knockback / freefall scenario each round
    this.pendingAdvanceScenario = true;
    this.pendingResetAtMs = this.elapsedMs + (isSuccess ? 550 : 250);
  }

  computeRawScore(): number {
    const levelBonus =
      this.config.mode === 'progressive-platforms' ? this.reachedLevel * 120 : 0;
    const raw =
      this.cleanLandings * 110 +
      this.blockClutchSaves * 150 +
      levelBonus +
      this.bestStreak * 30 +
      this.successRatePercent * 4 -
      this.sideWallHits * 15 -
      this.misses * 25;
    return Math.max(0, Math.round(raw));
  }

  buildSummary(startedAtIso: string, saveToStore: boolean): PearlTrainerSummary {
    const durationMs = Math.max(1, Math.round(this.elapsedMs));
    const practiceScore = this.computeRawScore();
    // Keep competitive highscores clean when Practice / Arc-Preview was used
    const isPracticeRun = this.config.runMode === 'practice' || this.arcPreviewUsedInRun;
    const score = isPracticeRun ? 0 : practiceScore;

    const reactionSamples = this.throws.map((t) => t.reactionMs).filter((v) => v > 0);
    const avgReactionMs =
      reactionSamples.length > 0
        ? round1(reactionSamples.reduce((a, b) => a + b, 0) / reactionSamples.length)
        : null;

    const switchSamples = this.throws
      .map((t) => t.switchToThrowMs)
      .filter((v): v is number => v !== null);
    const avgSwitchToThrowMs =
      switchSamples.length > 0
        ? round1(switchSamples.reduce((a, b) => a + b, 0) / switchSamples.length)
        : null;

    const missDeviations = this.throws
      .filter((t) => t.outcome === 'MISS' || t.outcome === 'SIDE_WALL_HIT')
      .map((t) => t.missDistanceBlocks);
    const avgMissDeviationBlocks =
      missDeviations.length > 0
        ? round1(missDeviations.reduce((a, b) => a + b, 0) / missDeviations.length)
        : null;

    let savedSession: SessionResult | null = null;
    if (saveToStore && (this.totalAttempts > 0 || currentStep('pearl-trainer'))) {
      const modeTag =
        this.config.mode === 'progressive-platforms'
          ? `Progressive Lvl ${this.reachedLevel}/${this.maxLevels}`
          : this.config.mode === 'void-clutch'
            ? `Void-Clutch (${this.blockClutchSaves} Block-Saves)`
            : `Obstacle-Arc`;
      const practiceTag = isPracticeRun ? ' [Practice]' : '';
      const notes = `${modeTag}${practiceTag} · ${this.successRatePercent.toFixed(1)}% · Clean ${this.cleanLandings} / Wall ${this.sideWallHits} / Clutch ${this.blockClutchSaves} / Miss ${this.misses}`;

      const session: SessionResult = {
        id: `${PEARL_TRAINER_MODULE_ID}-${Date.now()}`,
        moduleId: PEARL_TRAINER_MODULE_ID,
        startedAt: startedAtIso || new Date(Date.now() - durationMs).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent: this.successRatePercent,
          avgDeltaMs: avgSwitchToThrowMs ?? avgReactionMs,
          bestStreak: this.bestStreak,
          totalAttempts: this.totalAttempts,
          hits: this.successes,
          misses: this.sideWallHits + this.misses,
          custom: {
            mode: this.config.mode,
            runMode: this.config.runMode,
            ...(this.config.mode !== 'progressive-platforms' && {
              rounds: this.config.mode === 'void-clutch' ? this.config.voidClutch.rounds : this.config.obstacleArc.rounds,
            }),
            practiceRun: isPracticeRun ? 'yes' : 'no',
            practiceScore,
            reachedLevel: this.reachedLevel,
            maxLevels: this.maxLevels,
            cleanLandings: this.cleanLandings,
            sideWallHits: this.sideWallHits,
            blockClutchSaves: this.blockClutchSaves,
            misses: this.misses,
            ...(this.isEndless ? { endless: true } : {}),
            ...(avgReactionMs !== null ? { avgReactionMs } : {}),
            ...(avgSwitchToThrowMs !== null ? { avgSwitchToThrowMs } : {}),
            ...(avgMissDeviationBlocks !== null ? { avgMissDeviationBlocks } : {}),
          },
        },
        events: this.eventHistory.snapshot(),
        notes,
      };
      record3dSession(session, this.recorder);
      savedSession = session;
    }

    return {
      mode: this.config.mode,
      runMode: this.config.runMode,
      arcPreviewUsed: this.arcPreviewUsedInRun,
      score,
      practiceScore,
      durationMs,
      reachedLevel: this.reachedLevel,
      maxLevels: this.maxLevels,
      totalAttempts: this.totalAttempts,
      successes: this.successes,
      successRatePercent: this.successRatePercent,
      cleanLandings: this.cleanLandings,
      sideWallHits: this.sideWallHits,
      blockClutchSaves: this.blockClutchSaves,
      misses: this.misses,
      bestStreak: this.bestStreak,
      avgReactionMs,
      avgSwitchToThrowMs,
      avgMissDeviationBlocks,
      throws: [...this.throws],
      savedSession,
    };
  }

  dispose() {
    this.clearAttempt();
  }
}

export type PearlTrainerListener = (snapshot: PearlTrainerSnapshot) => void;

export class PearlTrainerEngine {
  private readonly listeners = new Set<PearlTrainerListener>();
  private readonly cleanups: (() => void)[] = [];
  private bridge?: ReturnType<typeof createInputBridge>;
  private renderer?: Mc189Renderer;
  private rafId?: number;
  private phase: PearlTrainerPhase = 'idle';
  private pointerLockError: string | null = null;
  private readonly runConfig: PearlTrainerConfig;
  private run: PearlTrainerRun;
  get recorder() { return this.run.recorder; }
  private startedAtIso = '';
  private lastFramePerf = 0;
  private lastHudNotifyPerf = 0;
  private replay: ReplayPlaybackState | null = null;
  private summary: PearlTrainerSummary | null = null;

  constructor(config: PearlTrainerConfig = playlistConfig('pearl-trainer', usePearlTrainerConfigStore.getState().config)) {
    this.runConfig = config;
    this.run = this.createRun(config);
  }

  private createRun(config: PearlTrainerConfig) {
    return new PearlTrainerRun(config, () => this.bridge?.readInput() ?? {}, {
      onCue: (cue, volumeScale) => {
        soundEngine.play(cue, volumeScale !== undefined ? { volumeScale } : undefined);
      },
    });
  }

  public subscribe(listener: PearlTrainerListener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public bindCanvas(canvas: HTMLCanvasElement | null) {
    this.unbind();
    if (!canvas) return;
    inputManager.start();
    this.bridge = createInputBridge(inputManager, useAppStore.getState, canvas);
    this.renderer = new Mc189Renderer(canvas, {
      blockColor: blockColorForPearlArena,
      showHitboxes: false,
      showProjectileTrails: true,
      onLockChange: this.lockChanged,
      onLockError: (message) => {
        this.pointerLockError = message;
        this.notify();
      },
    });

    this.cleanups.push(
      inputManager.subscribe(this.handleGlobalInput),
      useAppStore.subscribe((state, previous) => {
        if (state.settings.fov !== previous.settings.fov) this.renderCurrentFrame();
        if (
          state.settings.simulatedPingMs !== previous.settings.simulatedPingMs &&
          (this.phase === 'idle' || this.phase === 'finished')
        ) {
          this.rebuildPreviewRun();
          this.notify();
        }
      }),
    );
    this.renderCurrentFrame();
  }

  private handleGlobalInput = (event: NormalizedInputEvent) => {
    if (event.repeat) return;


    const { keybinds } = useAppStore.getState();

    if (isRestartInput(event) && !this.replay?.active && this.phase !== 'idle') {
      if (this.phase === 'finished') return this.start();
      this.bridge?.restart();
      this.run.dispose();
      this.run = this.createRun(this.runConfig);
      this.startedAtIso = new Date().toISOString();
      this.summary = null;
      this.lastHudNotifyPerf = this.lastFramePerf = performance.now();
      if (this.phase === 'paused') this.start();
      else queueMicrotask(() => { if (this.phase === 'running') this.renderCurrentFrame(); });
      this.notify();
      return;
    }

    // Fail-Replay shortcut (works while running, paused, or finished)
    if (
      event.kind === 'down' &&
      event.code === replayShortcutCode(keybinds, [pearlResetCode(keybinds), 'KeyV']) &&
      this.run.lastFailClip &&
      !this.replay?.active
    ) {
      this.startFailReplay();
      return;
    }

    if (this.phase !== 'running' || this.replay?.active) return;

    // Explicit bindings take priority over the preview shortcut and wheel cycling.
    if (event.kind === 'down' || event.kind === 'wheel') {
      for (let i = 0; i < HOTBAR_ACTIONS.length; i++) {
        if (event.code === keybinds[HOTBAR_ACTIONS[i]]) {
          this.run.selectSlot(i + 1);
          this.notify();
          return;
        }
      }
    }
    if (event.kind === 'wheel' && !Object.values(keybinds).includes(event.code)) {
      this.run.cycleRoleSlot(event.code === 'WheelUp' ? -1 : 1);
      this.notify();
    } else if (event.kind === 'down' && event.code === 'KeyV' && this.run.config.runMode === 'practice') {
      this.run.toggleArcPreview();
      this.renderCurrentFrame();
      this.notify();
    }
  };

  private rebuildPreviewRun() {
    this.run.dispose();
    this.run = this.createRun(this.runConfig);
    this.renderCurrentFrame();
  }

  private unbind() {
    this.replay = null;
    if (this.phase === 'running' || this.phase === 'paused') this.stop('idle');
    for (const unsubscribe of this.cleanups.splice(0)) unsubscribe();
    this.bridge?.dispose();
    this.bridge = undefined;
    this.renderer?.dispose();
    this.renderer = undefined;
  }

  public dispose() {
    this.unbind();
    this.run.dispose();
    this.listeners.clear();
  }

  public start() {
    if (this.phase === 'running') return;
    if (this.replay?.active) this.stopFailReplay();
    this.pointerLockError = null;
    void soundEngine.unlock();
    void this.renderer?.pointerLock.request();
  }

  public startFailReplay() {
    const clip = this.run.lastFailClip;
    if (!clip || !this.renderer) return;
    if (this.phase === 'running') {
      this.stop('paused');
    }
    this.renderer.startReplay(clip, {
      fov: useAppStore.getState().settings.fov,
      onState: (state) => {
        this.replay = state;
        this.notify();
      },
      onExit: () => {
        this.replay = null;
        this.notify();
      },
    });
  }

  public restartFailReplay() {
    this.renderer?.restartReplay();
  }

  public stopFailReplay() {
    this.renderer?.stopReplay();
    this.replay = null;
    this.notify();
  }

  public pause() {
    this.renderer?.pointerLock.release();
  }

  public resume() {
    if (this.phase === 'paused') this.start();
  }

  public manualReset() {
    if (this.phase === 'running' || this.phase === 'paused') {
      this.run.manualReset();
      if (this.phase === 'paused') this.renderCurrentFrame();
      else queueMicrotask(() => { if (this.phase === 'running') this.renderCurrentFrame(); });
      this.notify();
    }
  }

  public finishEarly() {
    if (this.phase === 'running' || this.phase === 'paused') this.finishRun();
  }

  public cancel() {
    this.stop('idle');
    this.pointerLockError = null;
    this.summary = null;
    this.rebuildPreviewRun();
    this.notify();
  }

  private lockChanged = (locked: boolean) => {
    if (!locked) {
      if (this.phase === 'running') {
        this.stop('paused');
        this.notify();
      }
      return;
    }
    this.pointerLockError = null;
    if (this.replay?.active) {
      this.renderer?.stopReplay();
      this.replay = null;
    }
    if (this.phase !== 'paused') {
      this.run.dispose();
      this.run = this.createRun(this.runConfig);
      this.summary = null;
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

  private stop(phase: PearlTrainerPhase) {
    this.phase = phase;
    if (this.rafId !== undefined) cancelAnimationFrame(this.rafId);
    this.rafId = undefined;
    inputManager.setTrainingActive(false);
    if (phase !== 'paused') this.renderer?.pointerLock.release();
  }

  private frame = (now: number) => {
    if (this.phase !== 'running') return;
    const dt = Math.max(0, now - this.lastFramePerf);
    this.lastFramePerf = Math.max(now, this.lastFramePerf);
    this.bridge?.applyLook(this.run.sim);
    this.run.advance(dt);
    this.renderCurrentFrame();

    if (this.run.done || reachedGoal(this.run.elapsedMs, this.run.successes)) {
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
    if (!this.renderer || this.replay?.active) return;
    this.renderer.setTrajectories(this.run.getRenderTrajectories());
    this.renderer.render(this.run.sim, useAppStore.getState().settings.fov,
      held(pearlBar(this.run.config.hotbar, this.run.activeSlot)));
  }

  private finishRun() {
    if (this.replay?.active) {
      this.renderer?.stopReplay();
      this.replay = null;
    }
    this.stop('finished');
    this.summary = this.run.buildSummary(this.startedAtIso, true);
    soundEngine.play('end');
    this.notify();
  }

  public getSnapshot(): PearlTrainerSnapshot {
    const cfg =
      this.phase === 'idle' ? this.runConfig : this.run.config;

    return {
      phase: this.phase,
      pointerLocked: this.phase === 'running',
      pointerLockError: this.pointerLockError,
      config: cfg,
      effectiveArcPreview: this.run.arcPreviewEnabled,
      arcPreviewUsedInRun: this.run.arcPreviewUsedInRun,

      level: this.run.level,
      maxLevels: this.run.maxLevels,
      roundIndex: this.run.roundIndex,
      totalRounds: this.run.totalRounds,
      levelLivesRemaining: this.run.levelLivesRemaining,

      platformSizeLabel: this.run.scenario.target.sizeLabel,
      targetDistanceBlocks: this.run.scenario.horizontalDistance,
      targetElevationDelta: this.run.scenario.elevationDelta,

      activeSlot: this.run.activeSlot,
      activeRole: this.run.activeRole,
      switchRequiredPending: this.run.switchRequiredPending,
      clutchWindowActive: this.run.clutchWindowActive,
      blocksPlacedInAttempt: this.run.blocksPlacedInAttempt,
      pearlInFlight: this.run.pearlInFlight,

      flickTimerRemainingMs: this.run.flickTimerRemainingMs,
      flickTimerTotalMs: this.run.flickTimerTotalMs,

      elapsedMs: Math.round(this.run.elapsedMs),
      streak: this.run.streak,
      bestStreak: this.run.bestStreak,
      cleanLandings: this.run.cleanLandings,
      sideWallHits: this.run.sideWallHits,
      blockClutchSaves: this.run.blockClutchSaves,
      misses: this.run.misses,
      totalAttempts: this.run.totalAttempts,
      successRatePercent: this.run.successRatePercent,

      lastDiagnosis: this.run.lastDiagnosis,
      statusBanner: this.run.statusBanner,
      canReplayLastFail: !!this.run.lastFailClip,
      lastFailReason: this.run.lastFailReason,
      replay: this.replay,
      summary: this.summary,
    };
  }

  private notify() {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
