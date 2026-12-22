import type { KeybindConfig } from '../../types';
import type { Item } from '../../ui/hotbar';
import type { ArenaFixtures, Wallet } from './bedwars/bedwarsState';
import { AxisAlignedBB, type Vec3 } from './aabb';
import type { TntEvent, TntPose } from './tnt';
import type { BlockBroken, BreakProgress } from './breaking';
import { TICK_MS } from './constants';
import type { RenderTargetBox } from '../../render/targetBoxMeshes';
import type { LivingEntityState } from './entities';
import { clamp, wrapAngleTo180 } from './math';
import type { ProjectileState, ProjectileType } from './projectiles';
import type { BotPose, LandingEvent, Mc189Simulation, PhysicsEvent } from './simulation';
import { VoxelWorld, type BlockState } from './world';

export const DEFAULT_ROLLING_TICKS = 60; // 3 seconds at 20 TPS
export const MAX_FULL_TICKS = 6000;
export const MAX_GHOST_TICKS = 2400; // 120 seconds at 20 TPS
export const MAX_SINGLE_GHOST_BYTES = 32_768;
export const MAX_TOTAL_GHOST_STORAGE_BYTES = 120_000;

export type RecordedEventKind =
  | 'bedBreak'
  | 'kill'
  | 'finalKill'
  | 'death'
  | 'respawn'
  | 'trap'
  | 'matchEnd'
  | 'sneakEdgeClamp'
  | LandingEvent['type']
  | 'tntPrimed'
  | 'tntExploded'
  | 'blockBroken'
  | 'blockPlaced'
  | 'blockPlaceFailed'
  | 'attackHit'
  | 'attackMiss'
  | 'knockbackApplied'
  | 'jumpResetTriggered'
  | 'kbReduceSlowdownApplied'
  | 'criticalHit'
  | 'blockHitApplied'
  | 'hitSelectWindowHit'
  | 'sprintPacket'
  | 'sprintReset'
  | 'projectileSpawned'
  | 'projectileHitBlock'
  | 'projectileHitEntity'
  | 'enderPearlTeleport'
  | 'fireballDeflected'
  | 'fireballExploded'
  | 'playerFell'
  | 'sneakStart'
  | 'unSneak'
  | 'playerHurt';

export interface RecordedTickEvent {
  readonly landing?: LandingEvent;
  readonly tnt?: TntEvent;
  readonly broken?: BlockBroken;
  readonly reason?: string;
  readonly penaltyTicks?: number;
  readonly sprintBonus?: boolean;
  readonly own?: boolean;
  readonly tick: number;
  readonly kind: RecordedEventKind;
  readonly label: string;
}

export interface RecordedEntityPose {
  readonly alive?: boolean;
  readonly stride?: number;
  readonly prevStride?: number;
  readonly walkDistance?: number;
  readonly prevWalkDistance?: number;
  readonly inWater?: boolean;
  readonly isClimbing?: boolean;
  readonly fallDistance?: number;
  readonly onGround: boolean;
  readonly fovModifier: number;
  readonly prevFovModifier: number;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly prevX: number;
  readonly prevY: number;
  readonly prevZ: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly prevYaw: number;
  readonly prevPitch: number;
  readonly isSneaking: boolean;
  readonly isSprinting: boolean;
  readonly isBlocking: boolean;
  readonly animation?: BotPose;
  readonly hurtTime?: number;
  readonly isDrawingBow?: boolean;
  readonly hurtResistantTime: number;
  readonly maxHurtResistantTime: number;
}

export interface RecordedProjectilePose {
  readonly motionX?: number;
  readonly motionY?: number;
  readonly motionZ?: number;
  readonly id: number;
  readonly type: ProjectileType;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly prevX: number;
  readonly prevY: number;
  readonly prevZ: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly prevYaw: number;
  readonly prevPitch: number;
  readonly width: number;
  readonly inGround: boolean;
}

export interface RecordedBlockDelta {
  readonly placed?: boolean;
  readonly previousPlaced?: boolean;
  readonly pos: Vec3;
  readonly previous: BlockState | undefined;
  readonly current: BlockState | undefined;
}

export interface RecordedTickFrame {
  readonly isOnTarget?: boolean;
  readonly targetBoxes?: readonly RenderTargetBox[];
  readonly arenaReset?: boolean;
  readonly metrics?: ReplayMetrics;
  readonly tick: number;
  readonly timeMs: number;
  readonly player: RecordedEntityPose;
  readonly entities: readonly RecordedEntityPose[];
  readonly projectiles: readonly RecordedProjectilePose[];
  readonly primedTnt?: readonly TntPose[];
  readonly breaking?: BreakProgress;
  readonly blockDeltas: readonly RecordedBlockDelta[];
  readonly events: readonly RecordedTickEvent[];
}

export interface ReplayClip {
  readonly fixtures?: ArenaFixtures;
  readonly startTick: number;
  readonly endTick: number;
  readonly baseBlocks: readonly Cell[];
  readonly frames: readonly RecordedTickFrame[];
}

export interface ReplayMetrics {
  bedwars?: {
    generatorCounts: number[];
    resources: Wallet;
    hp: number;
    absorption: number;
    blueBed: boolean;
    redBed: boolean;
    held: Item;
    swingTick: number;
    bowChargeTicks: number;
    breaking?: BreakProgress;
  };
  extension?: { saved: boolean; gap: number; blocks: number; peakCps: number; reason: string };
  blockIn?: boolean;
  bedBreakTicks?: number;
  rushHit?: boolean;
  lostMiningTicks?: number;
  miningAirborne?: boolean;
  plannedDrop?: boolean;
  checkpointBest?: number;
  wallSplitTicks?: number;
  parkourFall?: string;
  jumpResetDelta?: number;
  reductionPercent?: number;
  hitselect?: boolean;
  impactClicks?: number;
  fallCause?: string;
  placeToUnsneakMs?: number;
  clutchBlocks?: number;
  spacingHit?: boolean;
  jumpToImpactMs?: number;
  pearlOutcome?: string;
  deviation?: number;
  splashKill?: boolean;
  gridHit?: boolean;
}

export interface FullRun {
  fixtures?: ArenaFixtures;
  initialBlocks: ReplayClip['baseBlocks'];
  frames: readonly RecordedTickFrame[];
  durationTicks: number;
  truncated: boolean;
}

// IndexedDB structured clones lose class prototypes. Restore physical bounds when rebuilding a world.
export function restoreBlock(block: BlockState): BlockState {
  const b = block.bounds;
  return b instanceof AxisAlignedBB ? block : { ...block, bounds: restoreBounds(b) };
}

function restoreBounds(b: AxisAlignedBB) {
  return new AxisAlignedBB(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
}

export function applyDeltas(world: VoxelWorld, deltas: readonly RecordedBlockDelta[]) {
  for (const { pos: { x, y, z }, current, placed } of deltas) {
    if (current) world.setBlock(x, y, z, restoreBlock(current), placed);
    else world.removeBlock(x, y, z);
  }
}

export function reconstructWorldAtTick(run: Pick<FullRun, 'initialBlocks' | 'frames'>, tick: number) {
  const world = new VoxelWorld();
  for (const { pos, block, placed } of run.initialBlocks) world.setBlock(pos.x, pos.y, pos.z, restoreBlock(block), placed);
  for (const frame of run.frames) {
    if (frame.tick > tick) break;
    applyDeltas(world, frame.blockDeltas);
  }
  return world;
}

type Cell = { pos: Vec3; block: BlockState; placed?: boolean };

// The base map always represents the instant immediately before the oldest retained tick.
class RunBuffer {
  constructor(private readonly capacity: number, private readonly fixtures?: ArenaFixtures) {}
  private base = new Map<string, Cell>();
  private frames: RecordedTickFrame[] = [];
  private head = 0;
  private wrapped = false;
  get truncated() { return this.wrapped; }
  get hasFrames() { return this.frames.length > 0; }
  private resetDeltas: RecordedBlockDelta[] = [];
  private reset = false;

  attach(previous: Map<string, Cell>, next: Map<string, Cell>, pending: RecordedBlockDelta[]) {
    if (!this.frames.length) {
      this.base = new Map(next);
      return;
    }
    this.reset = true;
    this.resetDeltas.push(...pending);
    for (const [key, { pos, block }] of previous) {
      if (!next.has(key)) this.resetDeltas.push({ pos, previous: block, current: undefined });
    }
    for (const [key, { pos, block, placed }] of next) {
      const old = previous.get(key)?.block;
      if (old !== block || previous.get(key)?.placed !== placed) this.resetDeltas.push({ pos, previous: old, current: block, placed });
    }
  }

  push(frame: RecordedTickFrame) {
    if (this.frames.length === this.capacity) {
      for (const { pos, current, placed } of this.frames[this.head].blockDeltas) {
        if (current) this.base.set(posKey(pos), { pos, block: current, placed });
        else this.base.delete(posKey(pos));
      }
      this.wrapped = true;
    }
    this.frames[this.head] = this.reset ? {
      ...frame, arenaReset: true, blockDeltas: [...this.resetDeltas, ...frame.blockDeltas],
    } : frame;
    this.resetDeltas = [];
    this.reset = false;
    this.head = (this.head + 1) % this.capacity;
  }

  annotate(metrics: ReplayMetrics, boxes?: readonly RenderTargetBox[]) {
    const index = this.head === 0 ? this.frames.length - 1 : this.head - 1;
    const last = this.frames[index];
    if (last) this.frames[index] = { ...last, targetBoxes: boxes ?? last.targetBoxes, metrics: { ...last.metrics, ...metrics } };
  }

  capture(): FullRun {
    const frames = this.frames.slice(this.head).concat(this.frames.slice(0, this.head)).map((frame, i) => ({
      ...frame, tick: i + 1, timeMs: (i + 1) * TICK_MS,
      events: frame.events.map(e => ({ ...e, tick: i + 1 })),
    }));
    return { frames, initialBlocks: [...this.base.values()], durationTicks: frames.length, truncated: this.wrapped,
      ...(this.fixtures && { fixtures: this.fixtures }) };
  }
}

export interface GhostFrame {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly isSneaking: boolean;
}

export interface GhostTrack {
  readonly version: 1;
  readonly key: string;
  readonly durationMs: number;
  readonly frames: readonly GhostFrame[];
}

export interface TickRecorderOptions {
  /** Ordinary drills keep their last five minutes. A finite match retains every tick until its result. */
  fullRun?: boolean | 'match';
  fixtures?: ArenaFixtures;
  targetBoxes?: () => readonly RenderTargetBox[];
  rollingBuffer?: boolean;
  maxRollingTicks?: number;
  recordGhost?: boolean;
  maxGhostTicks?: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type SerializedGhostTuple = [number, number, number, number, number, 0 | 1];
interface SerializedGhostEntry {
  v: 1;
  d: number;
  t: number;
  f: SerializedGhostTuple[];
}
type SerializedGhostStore = Record<string, SerializedGhostEntry>;

function posKey(pos: Vec3): string {
  return pos.x + ',' + pos.y + ',' + pos.z;
}

function snapshotEntity(e: LivingEntityState, bot = false): RecordedEntityPose {
  return {
    ...(!e.alive && { alive: false }),
    ...(!bot && { stride: e.stride, prevStride: e.prevStride,
      walkDistance: e.walkDistance, prevWalkDistance: e.prevWalkDistance }),
    inWater: e.inWater, isClimbing: e.isClimbing, fallDistance: e.fallDistance,
    onGround: e.onGround, fovModifier: e.fovModifier, prevFovModifier: e.prevFovModifier,
    id: e.id,
    x: e.posX,
    y: e.posY,
    z: e.posZ,
    prevX: e.prevPosX,
    prevY: e.prevPosY,
    prevZ: e.prevPosZ,
    yaw: e.headYaw ?? e.yaw,
    pitch: e.headPitch ?? e.pitch,
    prevYaw: e.prevHeadYaw ?? e.prevYaw,
    prevPitch: e.prevHeadPitch ?? e.prevPitch,
    isSneaking: e.isSneaking,
    hurtTime: e.hurtTime,
    isDrawingBow: e.isDrawingBow,
    animation: bot ? {
      ageTicks: e.ageTicks,
      bodyYaw: e.bodyYaw, prevBodyYaw: e.prevBodyYaw,
      limbSwing: e.limbSwing, limbSwingAmount: e.limbSwingAmount, prevLimbSwingAmount: e.prevLimbSwingAmount,
      swingProgress: e.swingProgress, prevSwingProgress: e.prevSwingProgress,
      sneakAmount: e.sneakAmount, prevSneakAmount: e.prevSneakAmount,
      heldItem: e.heldItem ?? (e.knockbackLevel ? 'kb_stick' : e.attackDamage > 1 || e.isBlocking ? 'sword' : 'hand'),
    } : undefined,
    isSprinting: e.isSprinting,
    isBlocking: e.isBlocking,
    hurtResistantTime: e.hurtResistantTime,
    maxHurtResistantTime: e.maxHurtResistantTime,
  };
}

function snapshotProjectile(p: ProjectileState): RecordedProjectilePose {
  return {
    motionX: p.motionX,
    motionY: p.motionY,
    motionZ: p.motionZ,
    id: p.id,
    type: p.type,
    x: p.posX,
    y: p.posY,
    z: p.posZ,
    prevX: p.prevPosX,
    prevY: p.prevPosY,
    prevZ: p.prevPosZ,
    yaw: p.yaw,
    pitch: p.pitch,
    prevYaw: p.prevYaw,
    prevPitch: p.prevPitch,
    width: p.width,
    inGround: p.inGround,
  };
}

export function snapshotGhost(e: LivingEntityState): GhostFrame {
  return {
    x: e.posX,
    y: e.posY,
    z: e.posZ,
    yaw: e.yaw,
    pitch: e.pitch,
    isSneaking: e.isSneaking,
  };
}

function describePhysicsEvent(e: PhysicsEvent): RecordedTickEvent | null {
  switch (e.type) {
    case 'tick':
    case 'botSwing':
    case 'botHit':
      return null;
    case 'sneakEdgeClamp':
      return { tick: e.tick, kind: 'sneakEdgeClamp', label: 'Kante (Sneak-Clamp)' };
    case 'waterPlaced':
      return { tick: e.tick, kind: e.type, landing: e, label: 'Wasser gesetzt' };
    case 'ladderGrabbed':
      return { tick: e.tick, kind: e.type, landing: e, label: 'Leiter erreicht' };
    case 'mlgLanding':
      return { tick: e.tick, kind: e.type, landing: e, label: `Landung (${e.fallDamage} Fallschaden)` };
    case 'tntPrimed':
      return { tick: e.tick, kind: e.type, tnt: e, label: 'TNT aktiv' };
    case 'tntExploded':
      return { tick: e.tick, kind: e.type, tnt: e, label: `TNT-Explosion (${e.distance.toFixed(2)} m)` };
    case 'blockBroken':
      return { tick: e.tick, kind: e.type, broken: e,
        label: `${e.isBed ? 'Bett' : e.block.kind} abgebaut (${e.toolType}, ${e.breakDurationTicks} Ticks)` };
    case 'blockPlaced':
      return { tick: e.tick, kind: 'blockPlaced', label: `Block gesetzt (${e.blockPos.x},${e.blockPos.y},${e.blockPos.z})` };
    case 'blockPlaceFailed':
      return { tick: e.tick, kind: 'blockPlaceFailed', label: `Klick -> ${e.reason}` };
    case 'attackHit':
      return { tick: e.tick, kind: 'attackHit', label: e.critical ? 'Crit-Treffer' : e.sprintBonus ? 'Treffer (Sprint-KB)' : 'Treffer' };
    case 'attackMiss':
      return { tick: e.tick, kind: 'attackMiss', label: `Fehlschlag -> ${e.reason}` };
    case 'knockbackApplied':
      return { tick: e.tick, kind: 'knockbackApplied', label: e.sprintBonus ? 'Sprint-KB' : 'Base-KB' };
    case 'jumpResetTriggered':
      return { tick: e.tick, kind: 'jumpResetTriggered', label: 'Jump-Reset' };
    case 'kbReduceSlowdownApplied':
      return { tick: e.tick, kind: 'kbReduceSlowdownApplied', label: 'KB-Reduce (0.6×)' };
    case 'criticalHit':
      return { tick: e.tick, kind: 'criticalHit', label: 'Critical-Hit' };
    case 'blockHitApplied':
      return { tick: e.tick, kind: 'blockHitApplied', label: 'Block-Hit' };
    case 'hitSelectWindowHit':
      return { tick: e.tick, kind: 'hitSelectWindowHit', label: 'Hitselect-Konter' };
    case 'sprintPacket':
      return { tick: e.tick, kind: 'sprintPacket', label: e.packet === 'STOP_SPRINTING' ? 'Stop-Sprint' : 'Start-Sprint' };
    case 'sprintReset':
      return { tick: e.tick, kind: 'sprintReset', label: 'Sprint-Reset' };
    case 'projectileSpawned':
      return { tick: e.tick, kind: 'projectileSpawned', label: `Wurf (${e.projectile.type})` };
    case 'projectileHitBlock':
      return { tick: e.tick, kind: 'projectileHitBlock', label: `Block-Hit (${e.face})` };
    case 'projectileHitEntity':
      return { tick: e.tick, kind: 'projectileHitEntity', label: 'Entity-Hit' };
    case 'enderPearlTeleport':
      return { tick: e.tick, kind: 'enderPearlTeleport', label: 'Pearl-Teleport' };
    case 'fireballDeflected':
      return { tick: e.tick, kind: 'fireballDeflected', label: 'Fireball-Deflect' };
    case 'fireballExploded':
      return { tick: e.tick, kind: 'fireballExploded', label: 'Explosion' };
    case 'playerFell':
      return { tick: e.tick, kind: 'playerFell', label: 'Absturz (Fall)' };
  }
}

export class TickRecorder {
  private readonly full?: RunBuffer;
  private readonly boxes?: TickRecorderOptions['targetBoxes'];
  private lastTick = -1;
  private lastEntities?: readonly RecordedEntityPose[];
  private lastPlayer?: { pose: RecordedEntityPose; events: RecordedTickEvent[] };
  private metrics: ReplayMetrics = {};
  private readonly rollingEnabled: boolean;
  private readonly maxRollingTicks: number;
  private readonly ghostEnabled: boolean;
  private readonly maxGhostTicks: number;

  private sim?: Mc189Simulation;
  private unsubSim?: () => void;
  private unsubWorld?: () => void;

  private knownBlocks = new Map<string, Cell>();
  private pendingDeltas: RecordedBlockDelta[] = [];
  private pendingEvents: RecordedTickEvent[] = [];
  private rollingFrames: RecordedTickFrame[] = [];
  private ghostSamples: { tick: number; pose: GhostFrame }[] = [];

  private wasSneaking = false;
  private prevHurtTime = 0;

  constructor(options: TickRecorderOptions = {}) {
    if (options.fullRun) this.full = new RunBuffer(options.fullRun === 'match' ? Infinity : MAX_FULL_TICKS, options.fixtures);
    this.boxes = options.targetBoxes;
    this.rollingEnabled = options.rollingBuffer ?? true;
    this.maxRollingTicks = Math.max(1, Math.floor(options.maxRollingTicks ?? DEFAULT_ROLLING_TICKS));
    this.ghostEnabled = options.recordGhost ?? false;
    this.maxGhostTicks = Math.max(1, Math.floor(options.maxGhostTicks ?? MAX_GHOST_TICKS));
  }

  attach(sim: Mc189Simulation) {
    this.dispose();
    this.sim = sim;
    const previous = this.knownBlocks;
    const pending = this.pendingDeltas;
    this.knownBlocks = new Map();
    this.lastTick = -1;
    this.lastEntities = undefined;
    this.lastPlayer = undefined;
    this.metrics = {};
    this.pendingDeltas = [];
    this.pendingEvents = [];
    this.rollingFrames = [];
    this.ghostSamples = [];

    sim.world.forEachBlock((pos, block) => {
      this.knownBlocks.set(posKey(pos), { pos: { ...pos }, block, placed: sim.world.isPlaced(pos.x, pos.y, pos.z) });
    });
    this.full?.attach(previous, this.knownBlocks, pending);
    this.wasSneaking = sim.player.isSneaking;
    this.prevHurtTime = sim.player.hurtTime;

    if (this.ghostEnabled) {
      this.ghostSamples.push({ tick: sim.tickCount, pose: snapshotGhost(sim.player) });
    }

    this.unsubWorld = sim.world.subscribe((pos, block) => {
      const key = posKey(pos);
      const previous = this.knownBlocks.get(key)?.block;
      if (this.rollingEnabled || this.full) {
        this.pendingDeltas.push({ pos: { ...pos }, previous, current: block,
          previousPlaced: this.knownBlocks.get(key)?.placed, placed: sim.world.isPlaced(pos.x, pos.y, pos.z) });
      }
      if (block) {
        this.knownBlocks.set(key, { pos: { ...pos }, block, placed: sim.world.isPlaced(pos.x, pos.y, pos.z) });
      } else {
        this.knownBlocks.delete(key);
      }
    });

    this.unsubSim = sim.subscribe(this.onEvent);
  }

  /** Called by match rules before the simulation publishes its completed tick. */
  recordEvent(event: RecordedTickEvent) {
    if (this.rollingEnabled || this.full) this.pendingEvents.push(event);
  }

  annotate(metrics: ReplayMetrics) {
    if (this.lastTick === this.sim?.tickCount) this.full?.annotate(metrics, this.boxes?.());
    else Object.assign(this.metrics, metrics);
  }

  captureFullRun() { return this.full?.capture(); }
  get truncated() { return this.full?.truncated ?? false; }
  get hasFullRun() { return this.full?.hasFrames ?? false; }

  private onEvent = (event: PhysicsEvent) => {
    const sim = this.sim;
    if (!sim) return;

    // Counterattacks can run after the recorder's tick listener. Both buffers
    // share this tick's pose, so retain the first arm frame even on a final hit.
    if (event.type === 'botHit') {
      if (event.tick === this.lastTick && this.lastPlayer && event.target === sim.player) {
        const { pose, events } = this.lastPlayer;
        const { hurtTime, hurtResistantTime } = sim.player;
        Object.assign(pose, { hurtTime, hurtResistantTime });
        if (hurtTime > this.prevHurtTime)
          events.push({ tick: event.tick, kind: 'playerHurt', label: 'Gegentreffer' });
        this.prevHurtTime = hurtTime;
      }
      return;
    }
    if (event.type === 'botSwing') {
      if (event.tick === this.lastTick) {
        const bot = event.entity;
        const pose = this.lastEntities?.find(e => e.id === bot.id)?.animation;
        if (pose) {
          pose.prevSwingProgress = bot.prevSwingProgress;
          pose.swingProgress = bot.swingProgress;
          if (bot.heldItem) pose.heldItem = bot.heldItem;
        }
      }
      return;
    }
    if (event.type !== 'tick') {
      if (this.rollingEnabled || this.full) {
        const described = describePhysicsEvent(event);
        if (described) this.pendingEvents.push({
          ...described,
          ...('reason' in event && { reason: event.reason }),
          ...(event.type === 'attackMiss' && event.reason === 'MISS' && { penaltyTicks: sim.leftClickCounter }),
          ...('sprintBonus' in event && { sprintBonus: event.sprintBonus }),
          ...('projectile' in event && { own: event.projectile.owner === sim.player }),
        });
      }
      return;
    }

    const player = sim.player;
    if (this.rollingEnabled || this.full) {
      if (this.wasSneaking && !player.isSneaking) {
        this.pendingEvents.push({ tick: event.tick, kind: 'unSneak', label: 'Un-Sneak' });
      } else if (!this.wasSneaking && player.isSneaking) {
        this.pendingEvents.push({ tick: event.tick, kind: 'sneakStart', label: 'Sneak' });
      }
      if (player.hurtTime > this.prevHurtTime) {
        this.pendingEvents.push({ tick: event.tick, kind: 'playerHurt', label: 'Gegentreffer' });
      }
    }
    this.wasSneaking = player.isSneaking;
    this.prevHurtTime = player.hurtTime;

    if (this.rollingEnabled || this.full) {
      const frame: RecordedTickFrame = {
        isOnTarget: event.target.type === 'ENTITY',
        targetBoxes: this.boxes?.(),
        metrics: this.metrics,
        tick: event.tick,
        timeMs: event.timeMs,
        player: snapshotEntity(player),
        entities: sim.entities.map(e => snapshotEntity(e, true)),
        projectiles: sim.projectiles.map(snapshotProjectile),
        primedTnt: sim.primedTnt.length ? sim.primedTnt.map(t => ({ ...t })) : undefined,
        breaking: sim.breaking.progress ?? this.metrics.bedwars?.breaking,
        blockDeltas: this.pendingDeltas,
        events: this.pendingEvents,
      };
      this.lastPlayer = { pose: frame.player, events: this.pendingEvents };
      this.pendingDeltas = [];
      this.pendingEvents = [];
      this.metrics = {};
      this.lastTick = event.tick;
      this.lastEntities = frame.entities;
      this.full?.push(frame);
      if (this.rollingEnabled) this.rollingFrames.push(frame);
      if (this.rollingFrames.length > this.maxRollingTicks) {
        this.rollingFrames.shift();
      }
    }

    if (this.ghostEnabled) {
      this.ghostSamples.push({ tick: event.tick, pose: snapshotGhost(player) });
      if (this.ghostSamples.length > this.maxGhostTicks) {
        this.ghostSamples.shift();
      }
    }
  };

  get frameCount(): number {
    return this.rollingFrames.length;
  }

  captureClip(): ReplayClip | null {
    if (this.rollingFrames.length === 0) return null;
    const frames = this.rollingFrames.slice();
    const baseMap = new Map<string, Cell>(this.knownBlocks);

    // Rewind pending deltas that happened after the last completed tick
    for (let i = this.pendingDeltas.length - 1; i >= 0; i--) {
      const delta = this.pendingDeltas[i];
      const key = posKey(delta.pos);
      if (delta.previous) baseMap.set(key, { pos: { ...delta.pos }, block: delta.previous, placed: delta.previousPlaced });
      else baseMap.delete(key);
    }

    // Rewind every recorded frame's block deltas in reverse to reconstruct exact start world
    for (let f = frames.length - 1; f >= 0; f--) {
      const deltas = frames[f].blockDeltas;
      for (let i = deltas.length - 1; i >= 0; i--) {
        const delta = deltas[i];
        const key = posKey(delta.pos);
        if (delta.previous) baseMap.set(key, { pos: { ...delta.pos }, block: delta.previous, placed: delta.previousPlaced });
        else baseMap.delete(key);
      }
    }

    return {
      startTick: frames[0].tick,
      endTick: frames[frames.length - 1].tick,
      baseBlocks: Array.from(baseMap.values()),
      frames,
    };
  }

  extractGhostTrack(key: string, durationMs: number, fromSimTick?: number): GhostTrack | null {
    if (this.ghostSamples.length === 0) return null;
    const startIdx =
      fromSimTick === undefined
        ? 0
        : this.ghostSamples.findIndex((s) => s.tick >= fromSimTick);
    const slice = startIdx < 0 ? [] : this.ghostSamples.slice(startIdx);
    if (slice.length === 0) return null;
    const capped = slice.length > this.maxGhostTicks ? slice.slice(-this.maxGhostTicks) : slice;
    return {
      version: 1,
      key,
      durationMs: Math.max(0, Math.round(durationMs)),
      frames: capped.map((s) => ({ ...s.pose })),
    };
  }

  dispose() {
    this.unsubSim?.();
    this.unsubWorld?.();
    this.unsubSim = undefined;
    this.unsubWorld = undefined;
    this.sim = undefined;
  }
}

export interface ReplayTickerItem {
  readonly tick: number;
  readonly text: string;
  readonly current: boolean;
}

/**
 * Formats a compact list of simulation events up to `upToTick`, deduplicating
 * back-to-back repeated sneakEdgeClamp ticks so meaningful events stay legible.
 */
export function formatReplayTickerEvents(
  frames: readonly RecordedTickFrame[],
  upToTick: number,
  maxItems = 6,
): ReplayTickerItem[] {
  const items: ReplayTickerItem[] = [];
  let prevWasEdgeClamp = false;

  for (const frame of frames) {
    if (frame.tick > upToTick) break;
    let sawEdgeClamp = false;
    for (const evt of frame.events) {
      if (evt.kind === 'sneakEdgeClamp') {
        sawEdgeClamp = true;
        if (prevWasEdgeClamp) continue;
      }
      items.push({
        tick: evt.tick,
        text: `T${evt.tick}: ${evt.label}`,
        current: evt.tick === upToTick,
      });
    }
    prevWasEdgeClamp = sawEdgeClamp;
  }

  return items.length > maxItems ? items.slice(-maxItems) : items;
}

export function interpolateGhostPose(track: GhostTrack, tickFloat: number): GhostFrame | null {
  const frames = track.frames;
  if (frames.length === 0) return null;
  if (frames.length === 1 || tickFloat <= 0) return { ...frames[0] };
  const last = frames.length - 1;
  if (tickFloat >= last) return { ...frames[last] };

  const i = Math.floor(tickFloat);
  const t = clamp(tickFloat - i, 0, 1);
  const a = frames[i];
  const b = frames[i + 1];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: a.yaw + wrapAngleTo180(b.yaw - a.yaw) * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
    isSneaking: t < 0.5 ? a.isSneaking : b.isSneaking,
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;

function encodeEntry(track: GhostTrack, updatedAt: number): SerializedGhostEntry {
  return {
    v: 1,
    d: Math.max(0, Math.round(track.durationMs)),
    t: updatedAt,
    f: track.frames.map((fr) => [r3(fr.x), r3(fr.y), r3(fr.z), r2(fr.yaw), r2(fr.pitch), fr.isSneaking ? 1 : 0]),
  };
}

function decodeEntry(key: string, raw: unknown): GhostTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<SerializedGhostEntry>;
  if (entry.v !== 1 || typeof entry.d !== 'number' || !Number.isFinite(entry.d) || !Array.isArray(entry.f)) {
    return null;
  }
  const frames: GhostFrame[] = [];
  for (const tuple of entry.f) {
    if (!Array.isArray(tuple) || tuple.length < 6) return null;
    const [x, y, z, yaw, pitch, sneak] = tuple;
    if (![x, y, z, yaw, pitch].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
    frames.push({ x, y, z, yaw, pitch, isSneaking: sneak === 1 });
  }
  if (frames.length === 0) return null;
  return { version: 1, key, durationMs: entry.d, frames };
}

function byteLength(text: string): number {
  return text.length * 2;
}

export function serializeGhostStore(store: SerializedGhostStore): string {
  return JSON.stringify(store);
}

export function deserializeGhostStore(raw: string | null): SerializedGhostStore {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as SerializedGhostStore;
  } catch {
    return {};
  }
}

export function saveGhostTrackToStorage(
  storage: StorageLike | null | undefined,
  storageKey: string,
  track: GhostTrack,
  nowMs = Date.now(),
): boolean {
  if (!storage || track.frames.length === 0) return false;
  const entry = encodeEntry(track, nowMs);
  if (byteLength(JSON.stringify(entry)) > MAX_SINGLE_GHOST_BYTES) {
    return false;
  }
  try {
    const store = deserializeGhostStore(storage.getItem(storageKey));
    store[track.key] = entry;
    let json = serializeGhostStore(store);

    // Evict oldest tracks (other than the new one) until within total budget
    while (byteLength(json) > MAX_TOTAL_GHOST_STORAGE_BYTES) {
      const oldestKey = Object.keys(store)
        .filter((k) => k !== track.key)
        .sort((a, b) => (store[a]?.t ?? 0) - (store[b]?.t ?? 0))[0];
      if (!oldestKey) return false;
      delete store[oldestKey];
      json = serializeGhostStore(store);
    }

    storage.setItem(storageKey, json);
    return true;
  } catch {
    return false;
  }
}

export function loadGhostTrackFromStorage(
  storage: StorageLike | null | undefined,
  storageKey: string,
  trackKey: string,
): GhostTrack | null {
  if (!storage) return null;
  try {
    const store = deserializeGhostStore(storage.getItem(storageKey));
    return decodeEntry(trackKey, store[trackKey]);
  } catch {
    return null;
  }
}

export function replayShortcutCode(keys: KeybindConfig, extraUsed: readonly string[] = []): string {
  const used = new Set<string>([...Object.values(keys), ...extraUsed]);
  return ['KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyB', 'F6'].find((code) => !used.has(code)) ?? 'F6';
}
