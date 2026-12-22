import { held, projectileBar } from '../../core/ui/hotbar';
import { playlistConfig, currentStep, reachedGoal } from '../../core/playlists/runtime';
import { soundEngine } from '../../core/audio/soundEngine';
import { inputManager, isRestartInput } from '../../core/input/inputManager';
import {
  BOW,
  TickRecorder,
  bowCharge,
  clamp,
  createInputBridge,
  eyePosition,
  FIREBALL,
  getRotationVector,
  LivingEntityState,
  Mc189Simulation,
  TICK_MS,
  type FireballProfile,
  type MovementInput,
  type PhysicsEvent,
  type ProjectileState,
  type TickInput,
  type Vec3,
} from '../../core/physics/mc189';
import { Mc189Renderer, type RenderTargetBox } from '../../core/render/mc189Renderer';
import { useAppStore } from '../../core/storage/appStore';
import { record3dSession } from '../../core/storage/replayDraft';
import type {
  AudioCueType,
  ModuleId,
  NormalizedInputEvent,
  SessionResult,
  TimingEvent,
} from '../../core/types';
import {
  aimAngles,
  blockColorForProjectileArena,
  buildBridgeLayout,
  checkProjectileAgainstTargets,
  computeReturnAccuracyPercent,
  createBridgeRunnerWorld,
  createDeflectArena,
  createGridTargetsWorld,
  createRunnerState,
  hasRunnerReachedGoal,
  placeRunnerAtStart,
  restoreBridgeBlocks,
  spawnGridTarget,
  stepRunnerInput,
  type BridgeLayout,
  type DeflectArena,
  type GridTarget,
  type RunnerControllerState,
} from './arena';
import { useProjectileAimConfigStore } from './configStore';
import type {
  ActiveWeapon,
  BowDrawRule,
  HitSample,
  ProjectileAimConfig,
  ProjectileAimPhase,
  ProjectileAimSnapshot,
  ProjectileAimSummary,
} from './types';

export const PROJECTILE_AIM_MODULE_ID: ModuleId = 'projectile-aim';

const HUD_NOTIFY_INTERVAL_MS = 40;
const ESCAPE_DEBOUNCE_MS = 300;
const MAX_STORED_EVENTS = 300;
const WEAPON_CYCLE: readonly ActiveWeapon[] = ['bow', 'snowball', 'fireball'];

const round1 = (v: number) => Math.round(v * 10) / 10;

export function minBowChargeTicksForRule(rule: BowDrawRule): number {
  if (rule === 'full') return BOW.fullChargeTicks;
  if (rule === 'half') return 10;
  return 3;
}

interface PlayerShotMeta {
  readonly spawnedAtMs: number;
  readonly weapon: ActiveWeapon;
  hitCounted: boolean;
  splashPending: boolean;
}

interface RunnerImpactMeta {
  kind: 'direct' | 'splash';
  weapon: ActiveWeapon;
  impactTimeMs: number;
  hitCredited: boolean;
}

interface IncomingFireballMeta {
  readonly spawnedAtMs: number;
  firstReachableSimMs: number | null;
  firstReachablePerfMs: number | null;
  deflected: boolean;
}

interface DeflectedFireballMeta {
  readonly returnAccuracyPercent: number;
  returnHitCredited: boolean;
}

export interface ProjectileRunCallbacks {
  onCue?: (cue: AudioCueType, volumeScale?: number) => void;
  nowPerf?: () => number;
  random?: () => number;
  seed?: number;
}

/**
 * Pure TypeScript 1.8.9 simulation run for all three projectile-aim modes.
 * Zero DOM/WebGL dependencies so all modes and invariants can be unit-tested directly.
 */
export class ProjectileAimRun {
  readonly recorder = new TickRecorder({
    fullRun: true, rollingBuffer: false, targetBoxes: () => this.getRenderTargetBoxes(),
  });
  readonly config: ProjectileAimConfig;
  readonly sim: Mc189Simulation;
  readonly bridgeLayout: BridgeLayout | null = null;
  readonly deflectArena: DeflectArena | null = null;

  activeWeapon: ActiveWeapon;
  done = false;
  elapsedMs = 0;

  // Counters
  hits = 0;
  kills = 0;
  shotsFired = 0;
  streak = 0;
  bestStreak = 0;

  // Bridge-runner stats
  voidKills = 0;
  directKills = 0;
  splashKills = 0;
  runnersSpawned = 0;
  runnersEscaped = 0;

  // Fireball-deflect stats
  incomingFireballs = 0;
  deflectedCount = 0;
  deflectMissedCount = 0;
  returnHits = 0;
  private returnAccuracySum = 0;

  // Targets & tracking
  gridTargets: GridTarget[] = [];
  readonly hitSamples: HitSample[] = [];
  readonly rawEvents: TimingEvent[] = [];
  underchargeNotice: string | null = null;
  lastFeedback: string | null = null;

  private underchargeClearAtMs = 0;
  private nextTargetId = 1;
  private lastGridHitMs = 0;
  private runnerState: RunnerControllerState | null = null;
  private runnerSpawnedMs = 0;
  private runnerImpact: RunnerImpactMeta | null = null;
  private nextEnemyShotTick = 12;
  private enemyRespawnTick = Infinity;

  private readonly shotMeta = new Map<ProjectileState, PlayerShotMeta>();
  private readonly blockHitVecThisTick = new Map<ProjectileState, Vec3>();
  private readonly incomingMeta = new Map<ProjectileState, IncomingFireballMeta>();
  private readonly deflectedMeta = new Map<ProjectileState, DeflectedFireballMeta>();

  private readonly random: () => number;
  private readonly nowPerf: () => number;
  private readonly onCue?: (cue: AudioCueType, volumeScale?: number) => void;
  private readonly unsubscribeSim: () => void;
  private readonly effectiveCooldownTicks: number;

  constructor(
    config: ProjectileAimConfig,
    readRawInput: () => TickInput,
    callbacks: ProjectileRunCallbacks = {},
  ) {
    this.config = {
      ...config,
      fireballProfile: { ...config.fireballProfile },
    };
    this.random = callbacks.random ?? Math.random;
    this.nowPerf = callbacks.nowPerf ?? (() => (typeof performance !== 'undefined' ? performance.now() : 0));
    this.onCue = callbacks.onCue;
    this.activeWeapon = config.weapon === 'mix' ? 'bow' : config.weapon;

    const player = new LivingEntityState(0.5, 1, 0.5, true);
    let world = createGridTargetsWorld();
    const entities: LivingEntityState[] = [];
    let entityInput: ((entity: LivingEntityState, tick: number) => MovementInput) | undefined;

    if (config.mode === 'bridge-runner') {
      const layout = buildBridgeLayout(config);
      this.bridgeLayout = layout;
      world = createBridgeRunnerWorld(layout);
      const dummy = new LivingEntityState(0.5, layout.minY + 1, 10.5, true);
      dummy.isPlayer = true;
      this.runnerState = createRunnerState(layout, undefined, this.random);
      placeRunnerAtStart(dummy, layout, this.runnerState);
      this.runnersSpawned = 1;
      this.runnerSpawnedMs = 0;
      entities.push(dummy);
      entityInput = (e, tick) =>
        this.runnerState && this.bridgeLayout
          ? stepRunnerInput(
              e,
              this.sim.world,
              this.bridgeLayout,
              this.runnerState,
              this.config.runnerPattern,
              this.config.runnerBaiting,
              tick,
              this.random,
            )
          : {};
      const midWp = layout.waypoints[Math.floor(layout.waypoints.length / 2)];
      const aim = aimAngles(eyePosition(player), { x: midWp.x, y: midWp.y + 1, z: midWp.z });
      player.yaw = player.prevYaw = aim.yaw;
      player.pitch = player.prevPitch = aim.pitch;
    } else if (config.mode === 'fireball-deflect') {
      const arena = createDeflectArena(config);
      this.deflectArena = arena;
      world = arena.world;
      const enemy = new LivingEntityState(arena.enemyPos.x, arena.enemyPos.y, arena.enemyPos.z, true);
      enemy.isPlayer = true;
      enemy.heldItem = 'fireball';
      const enemyAim = aimAngles(eyePosition(enemy), eyePosition(player));
      enemy.yaw = enemy.prevYaw = enemyAim.yaw;
      enemy.pitch = enemy.prevPitch = enemyAim.pitch;
      entities.push(enemy);
      const playerAim = aimAngles(eyePosition(player), {
        x: arena.enemyPos.x,
        y: arena.enemyPos.y + 1.2,
        z: arena.enemyPos.z,
      });
      player.yaw = player.prevYaw = playerAim.yaw;
      player.pitch = player.prevPitch = playerAim.pitch;
      entityInput = () => ({ moveForward: 0, moveStrafe: 0 });
    } else {
      const midZ = 0.5 + (config.minDistance + config.maxDistance) / 2;
      const aim = aimAngles(eyePosition(player), { x: 0.5, y: 2.62 + config.elevationOffset, z: midZ });
      player.yaw = player.prevYaw = aim.yaw;
      player.pitch = player.prevPitch = aim.pitch;
    }

    this.effectiveCooldownTicks =
      config.mode === 'fireball-deflect'
        ? 0
        : config.fireballCooldownEnabled
          ? config.fireballProfile.cooldownTicks
          : 0;

    const fireballProfile: FireballProfile = {
      ...config.fireballProfile,
      throwFromItem: true,
      cooldownTicks: this.effectiveCooldownTicks,
    };

    this.sim = new Mc189Simulation({
      world,
      player,
      entities,
      entityInput,
      fireballProfile,
      disableRandomSpread: config.disableRandomSpread,
      profile: {
        snowballPlayerKnockback: true,
        simulatedPingMs: useAppStore.getState().settings.simulatedPingMs,
      },
      seed: callbacks.seed,
      readInput: () => this.buildTickInput(readRawInput()),
    });

    this.unsubscribeSim = this.sim.subscribe(this.onPhysicsEvent);
    this.recorder.attach(this.sim);

    if (config.mode === 'grid-targets') {
      this.populateGridTargets(0, 0);
    }
  }

  get bowMinChargeTicks(): number {
    return minBowChargeTicksForRule(this.config.bowDrawRule);
  }

  get progressCount(): number {
    if (this.config.mode === 'grid-targets') return this.hits;
    if (this.config.mode === 'bridge-runner') return this.kills;
    return this.deflectedCount;
  }

  get progressGoal(): number | null {
    return this.config.goalType === 'targets' ? this.config.targetGoal : null;
  }

  get durationLimitMs(): number | null {
    return this.config.goalType === 'duration' ? this.config.durationSec * 1000 : null;
  }

  get accuracyPercent(): number {
    if (this.config.mode === 'fireball-deflect') {
      const resolved = this.deflectedCount + this.deflectMissedCount;
      return resolved > 0 ? round1((this.deflectedCount / resolved) * 100) : 0;
    }
    return this.shotsFired > 0 ? round1(clamp((this.hits / this.shotsFired) * 100, 0, 100)) : 0;
  }

  get avgTimeToHitMs(): number | null {
    if (this.hitSamples.length === 0) return null;
    const sum = this.hitSamples.reduce((acc, s) => acc + s.reactionMs, 0);
    return round1(sum / this.hitSamples.length);
  }

  get avgReturnAccuracyPercent(): number | null {
    if (this.deflectedCount === 0) return null;
    return round1(this.returnAccuracySum / this.deflectedCount);
  }

  get deflectRatePercent(): number | null {
    const resolved = this.deflectedCount + this.deflectMissedCount;
    if (resolved === 0) return null;
    return round1((this.deflectedCount / resolved) * 100);
  }

  get voidKnockoffRatePercent(): number | null {
    const resolved = this.voidKills + this.directKills - this.voidKills + this.runnersEscaped;
    // Wait: directKills can overlap with voidKills (a direct hit that knocks into void increments BOTH voidKills and directKills).
    // Completed runners = kills + runnersEscaped.
    const completed = this.kills + this.runnersEscaped;
    void resolved;
    if (completed === 0) return null;
    return round1((this.voidKills / completed) * 100);
  }

  selectWeapon(weapon: ActiveWeapon) {
    if (this.config.weapon !== 'mix' || this.config.mode === 'fireball-deflect') return;
    if (this.activeWeapon === weapon) return;
    if (this.sim.player.isDrawingBow) {
      this.sim.cancelBowDraw();
    }
    this.activeWeapon = weapon;
  }

  cycleWeapon(delta: 1 | -1) {
    if (this.config.weapon !== 'mix' || this.config.mode === 'fireball-deflect') return;
    const idx = WEAPON_CYCLE.indexOf(this.activeWeapon);
    const next = WEAPON_CYCLE[(idx + delta + WEAPON_CYCLE.length) % WEAPON_CYCLE.length];
    this.selectWeapon(next);
  }

  getRenderTargetBoxes(): RenderTargetBox[] {
    if (this.config.mode === 'grid-targets') {
      return this.gridTargets.map((target) => ({
        id: target.id,
        box: target.box,
        color: 0xe85d24,
        opacity: 0.95,
      }));
    }
    if (this.config.mode === 'fireball-deflect' && this.deflectArena) {
      return [
        {
          id: 'deflect-return-zone',
          box: this.deflectArena.returnZone,
          color: 0x16a34a,
          edgeColor: 0x15803d,
          wireframeOnly: true,
        },
      ];
    }
    return [];
  }

  getTargetTelemetry(): { distanceBlocks: number; elevationDelta: number } {
    const eye = eyePosition(this.sim.player);
    let ref: Vec3 | null = null;

    if (this.config.mode === 'grid-targets' && this.gridTargets.length > 0) {
      let bestDist = Infinity;
      for (const t of this.gridTargets) {
        const d = Math.hypot(t.center.x - eye.x, t.center.y - eye.y, t.center.z - eye.z);
        if (d < bestDist) {
          bestDist = d;
          ref = t.center;
        }
      }
    } else if (this.sim.entities.length > 0) {
      const e = this.sim.entities[0];
      ref = { x: e.posX, y: e.posY + 1.0, z: e.posZ };
    }

    if (!ref) {
      return {
        distanceBlocks: round1((this.config.minDistance + this.config.maxDistance) / 2),
        elevationDelta: round1(this.config.elevationOffset),
      };
    }

    return {
      distanceBlocks: round1(Math.hypot(ref.x - eye.x, ref.y - eye.y, ref.z - eye.z)),
      elevationDelta: round1(ref.y - eye.y),
    };
  }

  advance(deltaMs: number) {
    if (this.done) return;
    const limit = this.durationLimitMs;
    const dt = limit !== null ? clamp(deltaMs, 0, Math.max(0, limit - this.elapsedMs)) : Math.max(0, deltaMs);
    this.sim.advance(dt);
    this.elapsedMs += dt;
    if (this.underchargeNotice && this.elapsedMs >= this.underchargeClearAtMs) {
      this.underchargeNotice = null;
    }
    if (limit !== null && this.elapsedMs >= limit) {
      this.done = true;
    }
  }

  private buildTickInput(raw: TickInput): TickInput {
    const movement: TickInput = this.config.allowMovement
      ? {
          forwardHeld: raw.forwardHeld,
          backHeld: raw.backHeld,
          moveForward: raw.moveForward,
          moveStrafe: raw.moveStrafe,
          jump: raw.jump,
          sneak: raw.sneak,
          sprint: raw.sprint,
        }
      : {
          forwardHeld: false,
          backHeld: false,
          moveForward: 0,
          moveStrafe: 0,
          jump: false,
          sneak: false,
          sprint: false,
        };

    if (this.config.mode === 'fireball-deflect') {
      return {
        ...movement,
        attackClicks: raw.attackClicks,
        attackHeld: raw.attackHeld,
        useClicks: 0,
        useHeld: false,
        heldItem: 'sword',
      };
    }

    // Enforce bow draw rule before Mc189Simulation.handleClicks can release an undercharged shot.
    if (this.activeWeapon === 'bow' && this.sim.player.isDrawingBow && !raw.useHeld && !raw.useItem) {
      const chargeTicks = this.sim.player.bowChargeTicks;
      const minTicks = this.bowMinChargeTicks;
      if (chargeTicks < minTicks) {
        this.sim.cancelBowDraw();
        this.underchargeNotice = `Mindestladung: ${chargeTicks}/${minTicks} Ticks`;
        this.underchargeClearAtMs = this.elapsedMs + 1200;
        this.onCue?.('miss', 0.3);
        return {
          ...movement,
          attackClicks: raw.attackClicks,
          attackHeld: raw.attackHeld,
          useClicks: 0,
          useHeld: false,
          heldItem: 'bow',
        };
      }
    }

    return {
      ...movement,
      attackClicks: raw.attackClicks,
      attackHeld: raw.attackHeld,
      useClicks: raw.useClicks,
      useHeld: raw.useHeld,
      heldItem: this.activeWeapon,
    };
  }

  private populateGridTargets(tick: number, timeMs: number) {
    const desired = this.config.gridVariant === 'gridshot' ? this.config.gridTargetCount : 1;
    while (this.gridTargets.length < desired) {
      const target = spawnGridTarget(
        `target-${this.nextTargetId++}`,
        this.config,
        this.gridTargets,
        tick,
        timeMs,
        this.random,
      );
      this.gridTargets.push(target);
    }
  }

  private onPhysicsEvent = (event: PhysicsEvent) => {
    switch (event.type) {
      case 'projectileSpawned':
        this.handleProjectileSpawned(event.projectile, event.timeMs);
        break;
      case 'projectileHitBlock':
        this.blockHitVecThisTick.set(event.projectile, event.hitVec);
        if (this.config.mode === 'grid-targets') {
          this.checkGridTargetHit(event.projectile, event.hitVec, event.tick, event.timeMs);
        }
        break;
      case 'projectileHitEntity':
        this.handleProjectileHitEntity(event);
        break;
      case 'fireballDeflected':
        this.handleFireballDeflected(event);
        break;
      case 'fireballExploded':
        this.handleFireballExploded(event);
        break;
      case 'tick':
        this.handleTick(event.tick, event.timeMs);
        break;
    }
  };

  private handleProjectileSpawned(p: ProjectileState, timeMs: number) {
    if (p.owner === this.sim.player && this.config.mode !== 'fireball-deflect') {
      const weapon: ActiveWeapon =
        p.type === 'arrow' ? 'bow' : p.type === 'fireball' ? 'fireball' : 'snowball';
      this.shotsFired++;
      this.shotMeta.set(p, {
        spawnedAtMs: timeMs,
        weapon,
        hitCounted: false,
        splashPending: false,
      });
    }
  }

  private handleProjectileHitEntity(
    event: Extract<PhysicsEvent, { type: 'projectileHitEntity' }>,
  ) {
    const { projectile: p, target, timeMs } = event;
    if (this.config.mode === 'bridge-runner') {
      const dummy = this.sim.entities[0];
      if (target === dummy && p.owner === this.sim.player) {
        const meta = this.shotMeta.get(p);
        const weapon = meta?.weapon ?? this.activeWeapon;
        if (meta && !meta.hitCounted) {
          meta.hitCounted = true;
          this.hits++;
          this.streak++;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          const { distanceBlocks, elevationDelta } = this.getTargetTelemetry();
          const reactionMs = Math.max(0, timeMs - this.runnerSpawnedMs);
          this.recordHitSample({
            timeMs,
            reactionMs,
            distanceBlocks,
            elevationDelta,
            kind: 'direct-hit',
            weapon,
          });
        }
        if (!this.runnerImpact) {
          this.runnerImpact = {
            kind: 'direct',
            weapon,
            impactTimeMs: timeMs,
            hitCredited: true,
          };
        } else {
          this.runnerImpact.kind = 'direct';
          this.runnerImpact.hitCredited = true;
        }
        this.lastFeedback = 'Direkttreffer!';
        this.onCue?.('hit');
      }
      return;
    }

    if (this.config.mode === 'fireball-deflect') {
      const enemy = this.sim.entities[0];
      if (target === enemy && p.owner === this.sim.player) {
        const deflected = this.deflectedMeta.get(p);
        if (deflected && !deflected.returnHitCredited) {
          deflected.returnHitCredited = true;
          this.returnHits++;
          this.lastFeedback = 'RETURN-TREFFER (Direkt)!';
          this.enemyRespawnTick = event.tick + 20;
          this.onCue?.('accent');
        }
      }
    }
  }

  private handleFireballDeflected(
    event: Extract<PhysicsEvent, { type: 'fireballDeflected' }>,
  ) {
    if (this.config.mode !== 'fireball-deflect') return;
    if (event.ownerId !== this.sim.player.id) return;
    const p = event.projectile;
    const meta = this.incomingMeta.get(p);
    if (meta && meta.deflected) return;
    if (meta) meta.deflected = true;

    let reactionMs: number;
    if (meta && meta.firstReachablePerfMs !== null && event.inputTimeMs !== undefined) {
      reactionMs = clamp(event.inputTimeMs - meta.firstReachablePerfMs, 0, 5000);
    } else if (meta && meta.firstReachableSimMs !== null) {
      reactionMs = Math.max(0, event.timeMs - meta.firstReachableSimMs);
    } else if (meta) {
      reactionMs = Math.max(0, event.timeMs - meta.spawnedAtMs);
    } else {
      reactionMs = 0;
    }

    const enemy = this.sim.entities[0];
    const enemyCenter: Vec3 = enemy
      ? { x: enemy.posX, y: enemy.posY + 1.0, z: enemy.posZ }
      : { x: 0.5, y: 2.0, z: 20.5 };
    const look = getRotationVector(this.sim.player.yaw, this.sim.player.pitch);
    const { accuracyPercent: returnAccuracyPercent } = computeReturnAccuracyPercent(
      { x: p.posX, y: p.posY, z: p.posZ },
      look,
      enemyCenter,
    );

    this.deflectedCount++;
    this.hits++;
    this.kills++;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.returnAccuracySum += returnAccuracyPercent;

    this.deflectedMeta.set(p, {
      returnAccuracyPercent,
      returnHitCredited: false,
    });

    const { distanceBlocks, elevationDelta } = this.getTargetTelemetry();
    this.recordHitSample({
      timeMs: event.timeMs,
      reactionMs: round1(reactionMs),
      distanceBlocks,
      elevationDelta,
      kind: 'deflect',
      weapon: 'deflect',
      returnAccuracyPercent,
    });
    this.lastFeedback = `DEFLECT · ${Math.round(reactionMs)} ms · Return ${returnAccuracyPercent.toFixed(0)} %`;
    this.onCue?.('hit');
    this.checkGoalReached();
  }

  private handleFireballExploded(
    event: Extract<PhysicsEvent, { type: 'fireballExploded' }>,
  ) {
    const p = event.projectile;
    if (this.config.mode === 'bridge-runner') {
      const dummy = this.sim.entities[0];
      const meta = this.shotMeta.get(p);
      if (dummy && p.owner === this.sim.player) {
        const dist = Math.hypot(
          dummy.posX - event.position.x,
          dummy.posY + 0.9 - event.position.y,
          dummy.posZ - event.position.z,
        );
        if (dist <= event.radius + 2.5) {
          if (meta) meta.splashPending = true;
          if (!this.runnerImpact) {
            this.runnerImpact = {
              kind: 'splash',
              weapon: 'fireball',
              impactTimeMs: event.timeMs,
              hitCredited: false,
            };
            this.lastFeedback = 'Explosion-Knockback!';
          }
        }
      }
      return;
    }

    if (this.config.mode === 'fireball-deflect') {
      const incoming = this.incomingMeta.get(p);
      if (incoming && !incoming.deflected && p.owner !== this.sim.player) {
        this.deflectMissedCount++;
        this.streak = 0;
        this.lastFeedback = 'Deflect verpasst';
        this.onCue?.('miss', 0.45);
        this.incomingMeta.delete(p);
        return;
      }
      const deflected = this.deflectedMeta.get(p);
      if (deflected && !deflected.returnHitCredited && this.deflectArena) {
        const enemy = this.sim.entities[0];
        const enemyCenter: Vec3 = enemy
          ? { x: enemy.posX, y: enemy.posY + 1.0, z: enemy.posZ }
          : this.deflectArena.enemyPos;
        const dist = Math.hypot(
          event.position.x - enemyCenter.x,
          event.position.y - enemyCenter.y,
          event.position.z - enemyCenter.z,
        );
        if (this.deflectArena.returnZone.contains(event.position) || dist <= 2.6) {
          deflected.returnHitCredited = true;
          this.returnHits++;
          this.lastFeedback = 'RETURN-TREFFER (Zone)!';
          this.onCue?.('accent');
        }
      }
    }
  }

  private checkGridTargetHit(p: ProjectileState, endOverride: Vec3 | undefined, tick: number, timeMs: number) {
    if (p.owner !== this.sim.player || p.inGround) return;
    const hit = checkProjectileAgainstTargets(p, this.gridTargets, endOverride);
    if (!hit) return;

    const meta = this.shotMeta.get(p);
    const weapon = meta?.weapon ?? this.activeWeapon;
    if (meta) meta.hitCounted = true;
    this.sim.removeProjectile(p);
    this.shotMeta.delete(p);

    const eye = eyePosition(this.sim.player);
    const distanceBlocks = round1(
      Math.hypot(hit.target.center.x - eye.x, hit.target.center.y - eye.y, hit.target.center.z - eye.z),
    );
    const elevationDelta = round1(hit.target.center.y - eye.y);
    const reactionMs =
      this.config.gridVariant === 'gridshot'
        ? Math.max(0, timeMs - Math.max(this.lastGridHitMs, hit.target.spawnedAtMs))
        : Math.max(0, timeMs - hit.target.spawnedAtMs);
    this.lastGridHitMs = timeMs;
    this.recorder.annotate({ gridHit: true });

    this.hits++;
    this.kills++;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.recordHitSample({
      timeMs,
      reactionMs: round1(reactionMs),
      distanceBlocks,
      elevationDelta,
      kind: 'grid-hit',
      weapon,
    });

    this.gridTargets = this.gridTargets.filter((t) => t.id !== hit.target.id);
    this.populateGridTargets(tick, timeMs);
    this.lastFeedback = `Treffer · ${distanceBlocks.toFixed(1)} B · ${Math.round(reactionMs)} ms`;
    this.onCue?.('hit');
    this.checkGoalReached();
  }

  private handleTick(tick: number, timeMs: number) {
    // Keep player safely on platform if knocked off or walked off during strafe shooting
    if (this.sim.player.posY < -2) {
      const p = this.sim.player;
      p.posX = p.prevPosX = 0.5;
      p.posY = p.prevPosY = 1;
      p.posZ = p.prevPosZ = 0.5;
      p.motionX = p.motionZ = 0;
      p.motionY = -0.08 * Math.fround(0.98);
      p.onGround = true;
      p.fallDistance = 0;
    }

    if (this.config.mode === 'grid-targets') {
      for (const p of [...this.sim.projectiles]) {
        const blockEnd = this.blockHitVecThisTick.get(p);
        this.checkGridTargetHit(p, blockEnd, tick, timeMs);
      }
    } else if (this.config.mode === 'bridge-runner') {
      this.stepBridgeRunnerTick(timeMs);
    } else if (this.config.mode === 'fireball-deflect') {
      this.stepDeflectTick(tick, timeMs);
    }

    this.blockHitVecThisTick.clear();
    this.cleanupProjectiles();
  }

  private stepBridgeRunnerTick(timeMs: number) {
    const dummy = this.sim.entities[0];
    const layout = this.bridgeLayout;
    const state = this.runnerState;
    if (!dummy || !layout || !state) return;

    // 1. Void Knock-off detection
    if (dummy.posY < layout.voidY) {
      if (this.runnerImpact) {
        this.kills++;
        this.voidKills++;
        if (this.runnerImpact.kind === 'direct') {
          this.directKills++;
          this.lastFeedback = 'VOID KILL (Direkt)!';
        } else {
          this.splashKills++;
          this.recorder.annotate({ splashKill: true });
          if (!this.runnerImpact.hitCredited) {
            this.hits++;
            this.streak++;
            this.bestStreak = Math.max(this.bestStreak, this.streak);
            const { distanceBlocks, elevationDelta } = this.getTargetTelemetry();
            this.recordHitSample({
              timeMs,
              reactionMs: Math.max(0, timeMs - this.runnerSpawnedMs),
              distanceBlocks,
              elevationDelta,
              kind: 'splash-kill',
              weapon: 'fireball',
            });
          }
          this.lastFeedback = 'VOID KILL (Fireball-Splash)!';
        }
        this.onCue?.('accent');
        this.respawnRunner(timeMs);
        this.checkGoalReached();
      } else {
        this.respawnRunner(timeMs);
      }
      return;
    }

    // 2. Lethal direct damage kill (e.g. multiple full-charge arrows on a straight bridge)
    if (dummy.damageTaken >= 20 && this.runnerImpact) {
      this.kills++;
      this.directKills++;
      this.lastFeedback = 'ELIMINIERT (Direkttreffer)!';
      this.onCue?.('accent');
      this.respawnRunner(timeMs);
      this.checkGoalReached();
      return;
    }

    // 3. Runner reached opposite end safely
    if (hasRunnerReachedGoal(dummy, layout, state)) {
      this.runnersEscaped++;
      if (!this.runnerImpact) {
        this.streak = 0;
      }
      this.lastFeedback = 'Runner entkommen';
      this.respawnRunner(timeMs);
    }
  }

  private respawnRunner(timeMs: number) {
    const dummy = this.sim.entities[0];
    const layout = this.bridgeLayout;
    if (!dummy || !layout) return;
    restoreBridgeBlocks(this.sim.world, layout);
    const nextDir: 1 | -1 | undefined =
      layout.orientation === 'sloped'
        ? 1
        : this.runnerState
          ? (this.runnerState.direction === 1 ? -1 : 1)
          : undefined;
    this.runnerState = createRunnerState(layout, nextDir, this.random);
    placeRunnerAtStart(dummy, layout, this.runnerState);
    this.runnersSpawned++;
    this.runnerSpawnedMs = timeMs;
    this.runnerImpact = null;
  }

  private stepDeflectTick(tick: number, timeMs: number) {
    const enemy = this.sim.entities[0];
    const arena = this.deflectArena;
    if (!enemy || !arena) return;

    // Keep references held by projectiles. Only the original impact scores a return.
    if (enemy.posY < arena.voidY || tick >= this.enemyRespawnTick) {
      const { x, y, z } = arena.enemyPos;
      enemy.posX = enemy.prevPosX = x;
      enemy.posY = enemy.prevPosY = y;
      enemy.posZ = enemy.prevPosZ = z;
      enemy.motionX = enemy.motionY = enemy.motionZ = enemy.fallDistance = 0;
      enemy.hurtResistantTime = enemy.hurtTime = enemy.lastDamage = enemy.damageTaken = 0;
      enemy.onGround = true;
      this.enemyRespawnTick = Infinity;
      this.nextEnemyShotTick = tick + 12;
    }

    // Keep enemy facing player
    const launchOrigin: Vec3 = {
      x: enemy.posX,
      y: enemy.posY + (this.sim.fireballProfile.throwFromItem ? enemy.eyeHeight : 0),
      z: enemy.posZ,
    };
    const playerEye = eyePosition(this.sim.player);
    const enemyAim = aimAngles(launchOrigin, playerEye);
    enemy.yaw = enemyAim.yaw;
    enemy.pitch = enemyAim.pitch;

    // Track when incoming fireballs enter deflectable reach
    const reach = this.sim.profile.entityReachSurvival;
    for (const p of this.sim.projectiles) {
      if (p.type !== 'fireball' || p.owner === this.sim.player) continue;
      const meta = this.incomingMeta.get(p);
      if (!meta || meta.deflected) continue;
      const box = p.boundingBox.expand(FIREBALL.targetingMargin);
      const dist = Math.hypot(
        playerEye.x - clamp(playerEye.x, box.minX, box.maxX),
        playerEye.y - clamp(playerEye.y, box.minY, box.maxY),
        playerEye.z - clamp(playerEye.z, box.minZ, box.maxZ),
      );
      if (dist <= reach && meta.firstReachableSimMs === null) {
        meta.firstReachableSimMs = timeMs;
        meta.firstReachablePerfMs = this.nowPerf();
      }
      // If fireball flew well past player without exploding, count as missed deflect
      if (p.posZ < this.sim.player.posZ - 10) {
        this.sim.removeProjectile(p);
        this.incomingMeta.delete(p);
        this.deflectMissedCount++;
        this.streak = 0;
        this.lastFeedback = 'Deflect verpasst';
        this.onCue?.('miss', 0.45);
      }
    }

    // Fire next incoming fireball on schedule
    const activeIncoming = this.sim.projectiles.filter(
      (p) => p.type === 'fireball' && p.owner === enemy,
    ).length;

    if (enemy.onGround && this.enemyRespawnTick === Infinity && tick >= this.nextEnemyShotTick && activeIncoming < 2) {
      const fb = this.sim.launchFireball(enemy);
      if (fb) {
        this.incomingFireballs++;
        this.incomingMeta.set(fb, {
          spawnedAtMs: timeMs,
          firstReachableSimMs: null,
          firstReachablePerfMs: null,
          deflected: false,
        });
        this.onCue?.('tick', 0.35);
      }
      const baseTicks = Math.max(12, Math.round(this.config.deflectIntervalMs / TICK_MS));
      const jitter = this.config.deflectVariableInterval
        ? Math.round((this.random() * 2 - 1) * baseTicks * 0.25)
        : 0;
      this.nextEnemyShotTick = tick + Math.max(12, baseTicks + jitter);
    }
  }

  private cleanupProjectiles() {
    const activeSet = new Set(this.sim.projectiles);

    // Remove stray projectiles far out of bounds or stuck arrows after brief stay
    for (const p of [...this.sim.projectiles]) {
      const distSq =
        (p.posX - this.sim.player.posX) ** 2 +
        (p.posY - this.sim.player.posY) ** 2 +
        (p.posZ - this.sim.player.posZ) ** 2;
      if (p.posY < -45 || distSq > 95 * 95 || (p.inGround && p.groundTicks > 80)) {
        this.sim.removeProjectile(p);
        activeSet.delete(p);
      }
    }

    for (const p of this.incomingMeta.keys()) if (!activeSet.has(p)) this.incomingMeta.delete(p);
    for (const p of this.deflectedMeta.keys()) if (!activeSet.has(p)) this.deflectedMeta.delete(p);

    // Detect missed player shots once projectile leaves simulation
    for (const [p, meta] of [...this.shotMeta]) {
      if (activeSet.has(p) && !p.inGround) continue;
      this.shotMeta.delete(p);
      if (!meta.hitCounted && !meta.splashPending) {
        this.streak = 0;
        if (this.config.mode === 'grid-targets') {
          this.onCue?.('miss', 0.35);
        }
      }
    }
  }

  private recordHitSample(sample: HitSample) {
    this.hitSamples.push(sample);
    this.rawEvents.push({
      id: `proj-${this.rawEvents.length + 1}`,
      timestamp: sample.timeMs,
      action: sample.kind === 'deflect' ? 'attack' : 'useItem',
      code: sample.kind === 'deflect' ? 'Mouse0' : 'Mouse2',
      deltaMs: sample.reactionMs,
      outcome: sample.kind === 'deflect' && (sample.returnAccuracyPercent ?? 0) < 60 ? 'good' : 'perfect',
      meta: {
        kind: sample.kind,
        weapon: sample.weapon,
        distanceBlocks: sample.distanceBlocks,
        elevationDelta: sample.elevationDelta,
        ...(sample.returnAccuracyPercent !== undefined
          ? { returnAccuracyPercent: sample.returnAccuracyPercent }
          : {}),
      },
    });
  }

  private checkGoalReached() {
    const goal = this.progressGoal;
    if (goal !== null && this.progressCount >= goal) {
      this.done = true;
    }
  }

  computeScore(): number {
    if (this.config.mode === 'fireball-deflect') {
      const rate = this.deflectRatePercent ?? 0;
      const ret = this.avgReturnAccuracyPercent ?? 0;
      return Math.max(
        0,
        Math.round(
          this.deflectedCount * 100 +
            this.returnHits * 80 +
            rate * 5 +
            ret * 4 +
            this.bestStreak * 20 -
            this.deflectMissedCount * 35,
        ),
      );
    }
    if (this.config.mode === 'bridge-runner') {
      return Math.max(
        0,
        Math.round(
          this.voidKills * 120 +
            this.directKills * 40 +
            this.hits * 30 +
            this.accuracyPercent * 5 +
            this.bestStreak * 20 -
            this.runnersEscaped * 15,
        ),
      );
    }
    return Math.max(
      0,
      Math.round(
        this.hits * 90 +
          this.accuracyPercent * 6 +
          this.bestStreak * 25 -
          Math.max(0, this.shotsFired - this.hits) * 15,
      ),
    );
  }

  buildSummary(startedAtIso: string, saveToStore: boolean): ProjectileAimSummary {
    const durationMs = Math.max(1, Math.round(this.elapsedMs));
    const score = this.computeScore();
    const accuracyPercent = this.accuracyPercent;
    const avgTimeToHitMs = this.avgTimeToHitMs;
    const voidKnockoffRatePercent =
      this.config.mode === 'bridge-runner' ? this.voidKnockoffRatePercent : null;
    const deflectRatePercent =
      this.config.mode === 'fireball-deflect' ? this.deflectRatePercent : null;
    const avgReturnAccuracyPercent =
      this.config.mode === 'fireball-deflect' ? this.avgReturnAccuracyPercent : null;

    const effectiveWeapon = this.config.mode === 'fireball-deflect' ? 'deflect' : this.config.weapon;
    const totalAttempts =
      this.config.mode === 'fireball-deflect'
        ? this.deflectedCount + this.deflectMissedCount
        : Math.max(this.shotsFired, this.hits);
    const misses = Math.max(0, totalAttempts - this.hits);

    let savedSession: SessionResult | null = null;
    const isEndless = this.config.goalType === 'endless';
    const hasValidAction = totalAttempts > 0 || this.shotsFired > 0 || this.hits > 0;
    if (saveToStore && this.elapsedMs > 0 && (hasValidAction || currentStep('projectile-aim'))) {
      const notes =
        this.config.mode === 'bridge-runner'
          ? `${this.config.mode} · ${effectiveWeapon} · ${accuracyPercent.toFixed(1)}% · Void ${voidKnockoffRatePercent?.toFixed(1) ?? '0.0'}% (${this.directKills}D/${this.splashKills}S)`
          : this.config.mode === 'fireball-deflect'
            ? `${this.config.mode} · Deflect ${deflectRatePercent?.toFixed(1) ?? '0.0'}% · Return ${avgReturnAccuracyPercent?.toFixed(1) ?? '0.0'}% (${this.returnHits} Hits)`
            : `${this.config.mode} (${this.config.gridVariant}) · ${effectiveWeapon} · ${this.hits} Hits · ${accuracyPercent.toFixed(1)}%`;

      const session: SessionResult = {
        id: `${PROJECTILE_AIM_MODULE_ID}-${Date.now()}`,
        moduleId: PROJECTILE_AIM_MODULE_ID,
        startedAt: startedAtIso || new Date(Date.now() - durationMs).toISOString(),
        endedAt: new Date().toISOString(),
        durationMs,
        score,
        metrics: {
          accuracyPercent,
          avgDeltaMs: avgTimeToHitMs,
          bestStreak: this.bestStreak,
          totalAttempts,
          hits: this.hits,
          misses,
          custom: {
            mode: this.config.mode,
            weapon: effectiveWeapon,
            modeWeapon: `${this.config.mode}:${effectiveWeapon}`,
            kills: this.kills,
            shotsFired: this.shotsFired,
            minDistance: this.config.minDistance,
            maxDistance: this.config.maxDistance,
            elevationOffset: this.config.elevationOffset,
            bowDrawRule: this.config.bowDrawRule,
            ...(isEndless ? { endless: true } : {}),
            ...(this.config.mode === 'grid-targets'
              ? {
                  gridVariant: this.config.gridVariant,
                  targetSize: this.config.targetSize,
                }
              : {}),
            ...(this.config.mode === 'bridge-runner'
              ? {
                  bridgeOrientation: this.config.bridgeOrientation,
                  runnerPattern: this.config.runnerPattern,
                  voidKills: this.voidKills,
                  directKills: this.directKills,
                  splashKills: this.splashKills,
                  runnersEscaped: this.runnersEscaped,
                  ...(voidKnockoffRatePercent !== null ? { voidKnockoffRatePercent } : {}),
                }
              : {}),
            ...(this.config.mode === 'fireball-deflect'
              ? {
                  deflectedCount: this.deflectedCount,
                  deflectMissedCount: this.deflectMissedCount,
                  returnHits: this.returnHits,
                  ...(deflectRatePercent !== null ? { deflectRatePercent } : {}),
                  ...(avgReturnAccuracyPercent !== null ? { avgReturnAccuracyPercent } : {}),
                }
              : {}),
          },
        },
        events: this.rawEvents.slice(-MAX_STORED_EVENTS),
        notes,
      };
      record3dSession(session, this.recorder);
      savedSession = session;
    }

    return {
      mode: this.config.mode,
      weapon: this.config.weapon,
      score,
      durationMs,
      hits: this.hits,
      kills: this.kills,
      shotsFired: this.shotsFired,
      accuracyPercent,
      avgTimeToHitMs,
      bestStreak: this.bestStreak,

      voidKills: this.voidKills,
      directKills: this.directKills,
      splashKills: this.splashKills,
      runnersSpawned: this.runnersSpawned,
      runnersEscaped: this.runnersEscaped,
      voidKnockoffRatePercent,

      incomingFireballs: this.incomingFireballs,
      deflectedCount: this.deflectedCount,
      deflectMissedCount: this.deflectMissedCount,
      deflectRatePercent,
      avgReturnAccuracyPercent,
      returnHits: this.returnHits,

      hitSamples: [...this.hitSamples],
      savedSession,
    };
  }

  dispose() {
    this.recorder.dispose();
    this.unsubscribeSim();
    this.shotMeta.clear();
    this.incomingMeta.clear();
    this.deflectedMeta.clear();
    this.blockHitVecThisTick.clear();
  }
}

export type ProjectileAimListener = (snapshot: ProjectileAimSnapshot) => void;

export class ProjectileAimEngine {
  private readonly listeners = new Set<ProjectileAimListener>();
  private readonly cleanups: (() => void)[] = [];
  private bridge?: ReturnType<typeof createInputBridge>;
  private renderer?: Mc189Renderer;
  private rafId?: number;
  private phase: ProjectileAimPhase = 'idle';
  private pointerLockError: string | null = null;
  private runConfig = playlistConfig('projectile-aim', useProjectileAimConfigStore.getState().config);
  private run: ProjectileAimRun;
  get recorder() { return this.run.recorder; }
  private startedAtIso = '';
  private lastFramePerf = 0;
  private lastHudNotifyPerf = 0;
  private pausedAtPerf = 0;
  private summary: ProjectileAimSummary | null = null;

  constructor() {
    this.run = this.createRun(this.runConfig);
  }

  private createRun(config: ProjectileAimConfig) {
    return new ProjectileAimRun(config, () => this.bridge?.readInput() ?? {}, {
      onCue: (cue, volumeScale) => {
        soundEngine.play(cue, volumeScale !== undefined ? { volumeScale } : undefined);
      },
    });
  }

  public subscribe(listener: ProjectileAimListener) {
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
      blockColor: blockColorForProjectileArena,
      rangeGuides: true,
      showHitboxes: this.runConfig.showHitboxes,
      showProjectileTrails: this.runConfig.showProjectileTrails,
      onLockChange: this.lockChanged,
      onLockError: (message) => {
        this.pointerLockError = message;
        this.notify();
      },
    });
    this.cleanups.push(
      inputManager.subscribe(this.handleGlobalInput),
      useProjectileAimConfigStore.subscribe(({ config }) => {
        if (this.renderer) {
          this.renderer.showProjectileTrails = config.showProjectileTrails;
          this.renderer.showHitboxes = config.showHitboxes;
        }
        if (this.phase === 'idle' || this.phase === 'finished') {
          this.runConfig = playlistConfig('projectile-aim', config);
          this.rebuildPreviewRun();
          this.notify();
        }
      }),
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

    // Escape during pause finishes and scores
    if (
      event.code === 'Escape' &&
      event.kind === 'down' &&
      this.phase === 'paused' &&
      performance.now() - this.pausedAtPerf > ESCAPE_DEBOUNCE_MS
    ) {
      this.finishRun();
      return;
    }

    if (isRestartInput(event) && this.phase !== 'idle') {
      this.quickReset();
      return;
    }
    if (this.phase !== 'running') return;

    // Mix-mode weapon hotbar switch using configured keybinds from appStore
    if (this.runConfig.weapon === 'mix' && this.runConfig.mode !== 'fireball-deflect') {
      if (event.kind === 'down') {
        const { keybinds } = useAppStore.getState();
        if (event.code === keybinds.hotbar1) {
          this.run.selectWeapon('bow');
          this.notify();
        } else if (event.code === keybinds.hotbar2) {
          this.run.selectWeapon('snowball');
          this.notify();
        } else if (event.code === keybinds.hotbar3) {
          this.run.selectWeapon('fireball');
          this.notify();
        }
      } else if (event.kind === 'wheel') {
        this.run.cycleWeapon(event.code === 'WheelUp' ? -1 : 1);
        this.notify();
      }
    }
  };

  public quickReset() {
    if (this.phase === 'finished') return this.start();
    if (this.phase !== 'running' && this.phase !== 'paused') return;
    this.bridge?.restart();
    this.runConfig = playlistConfig('projectile-aim', useProjectileAimConfigStore.getState().config);
    this.run.dispose();
    this.run = this.createRun(this.runConfig);
    this.startedAtIso = new Date().toISOString();
    this.summary = null;
    if (this.renderer) {
      this.renderer.showProjectileTrails = this.runConfig.showProjectileTrails;
      this.renderer.showHitboxes = this.runConfig.showHitboxes;
    }
    this.lastFramePerf = this.lastHudNotifyPerf = performance.now();
    if (this.phase === 'paused') this.start();
    else queueMicrotask(() => { if (this.phase === 'running') this.renderCurrentFrame(); });
    soundEngine.play('start');
    this.notify();
  }

  private rebuildPreviewRun() {
    this.run.dispose();
    this.run = this.createRun(this.runConfig);
    this.renderCurrentFrame();
  }

  private unbind() {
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
    this.pointerLockError = null;
    void soundEngine.unlock();
    void this.renderer?.pointerLock.request();
  }

  public resume() {
    if (this.phase === 'paused') this.start();
  }

  public finishEarly() {
    if (this.phase === 'running' || this.phase === 'paused') this.finishRun();
  }

  public cancel() {
    this.stop('idle');
    this.pointerLockError = null;
    this.runConfig = playlistConfig('projectile-aim', useProjectileAimConfigStore.getState().config);
    this.summary = null;
    this.rebuildPreviewRun();
    this.notify();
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
      this.runConfig = playlistConfig('projectile-aim', useProjectileAimConfigStore.getState().config);
      this.run.dispose();
      this.run = this.createRun(this.runConfig);
      this.summary = null;
      this.startedAtIso = new Date().toISOString();
      if (this.renderer) {
        this.renderer.showProjectileTrails = this.runConfig.showProjectileTrails;
        this.renderer.showHitboxes = this.runConfig.showHitboxes;
      }
      soundEngine.play('start');
    }
    this.phase = 'running';
    inputManager.setTrainingActive(true);
    this.renderCurrentFrame();
    this.lastHudNotifyPerf = this.lastFramePerf = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
    this.notify();
  };

  private stop(phase: ProjectileAimPhase) {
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

    if (this.run.done || reachedGoal(this.run.elapsedMs, this.run.progressCount)) {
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
    this.renderer.showProjectileTrails = this.run.config.showProjectileTrails;
    this.renderer.showHitboxes = this.run.config.showHitboxes;
    this.renderer.setTargetBoxes(this.run.getRenderTargetBoxes());
    this.renderer.render(this.run.sim, useAppStore.getState().settings.fov,
      held(projectileBar(this.run.config.mode, this.run.config.weapon, this.run.activeWeapon)));
  }

  private finishRun() {
    this.stop('finished');
    this.summary = this.run.buildSummary(this.startedAtIso, true);
    soundEngine.play('end');
    this.notify();
  }

  public getSnapshot(): ProjectileAimSnapshot {
    const cfg =
      this.phase === 'idle' ? playlistConfig('projectile-aim', useProjectileAimConfigStore.getState().config) : this.run.config;
    const sim = this.run.sim;
    const p = sim.player;
    const limit = this.run.durationLimitMs;
    const remainingMs = limit !== null ? Math.max(0, Math.round(limit - this.run.elapsedMs)) : null;
    const telemetry = this.run.getTargetTelemetry();
    const chargeTicks = p.isDrawingBow ? p.bowChargeTicks : 0;
    const chargeNorm = p.isDrawingBow ? bowCharge(chargeTicks) : 0;
    const cooldownTicks = sim.getFireballCooldownTicks(p);
    const cooldownMax = sim.fireballProfile.cooldownTicks;

    return {
      phase: this.phase,
      pointerLocked: this.phase === 'running',
      pointerLockError: this.pointerLockError,
      config: cfg,

      activeWeapon: this.run.activeWeapon,
      bowDrawing: p.isDrawingBow,
      bowChargeTicks: chargeTicks,
      bowChargeNormalized: chargeNorm,
      bowMinChargeTicks: this.run.bowMinChargeTicks,
      bowCriticalReady: p.isDrawingBow && chargeTicks >= BOW.fullChargeTicks,
      fireballCooldownTicks: cooldownTicks,
      fireballCooldownMaxTicks: cooldownMax,
      underchargeNotice: this.run.underchargeNotice,
      lastFeedback: this.run.lastFeedback,

      elapsedMs: Math.round(this.run.elapsedMs),
      remainingMs,
      progressCount: this.run.progressCount,
      progressGoal: this.run.progressGoal,

      hits: this.run.hits,
      kills: this.run.kills,
      shotsFired: this.run.shotsFired,
      accuracyPercent: this.run.accuracyPercent,
      avgTimeToHitMs: this.run.avgTimeToHitMs,
      streak: this.run.streak,
      bestStreak: this.run.bestStreak,

      targetDistanceBlocks: telemetry.distanceBlocks,
      targetElevationDelta: telemetry.elevationDelta,

      voidKills: this.run.voidKills,
      directKills: this.run.directKills,
      splashKills: this.run.splashKills,

      incomingActive:
        cfg.mode === 'fireball-deflect' &&
        sim.projectiles.some((pr) => pr.type === 'fireball' && pr.owner !== p),
      deflectedCount: this.run.deflectedCount,
      deflectMissedCount: this.run.deflectMissedCount,
      deflectRatePercent: this.run.deflectRatePercent,
      avgReturnAccuracyPercent: this.run.avgReturnAccuracyPercent,
      returnHits: this.run.returnHits,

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
