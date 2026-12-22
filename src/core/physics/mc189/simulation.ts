import { BotInputSource, frameKeys, movementKeys, steeringFrame } from '../../multiplayer/inputSources';
import type { PlayerInputFrame, PlayerInputSource } from '../../multiplayer/types';
import { BotAi, type BotAiProfile, type BotSkillInput } from './botAi';
import type { Vec3 } from './aabb';
import { BlockBreaking, type BlockBroken, type ToolLoadout, type ToolType } from './breaking';
import {
  applyDamage, applyAttackerHitSlowdown, onUpdateWalkingPlayer, registerCombatArena, replayRandom, resolveAttack, snapshotAttack,
  type AttackResult, type AttackSnapshot, type SprintPacket,
} from './combat';
import {
  TNT, MOVEMENT, BOW, COMBAT, MAX_SIMULATED_PING_MS, pingDelayTicks, PLACEMENT, TICK, TICK_MS, VANILLA_189_PROFILE,
  VANILLA_FIREBALL_PROFILE, type FireballProfile, type ServerPhysicsProfile,
} from './constants';
import { LivingEntityState, stepLivingMovement, type MovementInput } from './entities';
import { updateFov, updateStride } from './interpolation';
import { applyMouseDelta, clamp, wrapAngleTo180 } from './math';
import { applyExplosion } from './explosion';
import { BEDWARS_TNT_FUSE_TICKS, PrimedTnt, destroyPlacedBlocks, type TntEvent, type TntProfile } from './tnt';
import { checkPlacement, pickupWaterBucket, useWaterBucket, placeBlock, type PlacementResult } from './placement';
import { bowCharge, ProjectileSystem, type ProjectileEvent, type ProjectileState } from './projectiles';
import { getMouseOver, type EntityHit, type MouseOver } from './raycast';
import { SOLID_BLOCK, ladderBlock, VoxelWorld, type BlockState } from './world';

export interface TickInput extends MovementInput, ToolLoadout {
  /** Preserve W + S for telemetry even when the movement axis cancels. */
  forwardHeld?: boolean;
  backHeld?: boolean;
  /** Press counts for replays or original monotonic timestamps from InputManager. */
  attackClicks?: number | readonly number[];
  /** Explicit click count within this 50 ms tick (used when attackClicks is omitted). */
  attackClicksThisTick?: number;
  /** Optional knockback enchantment level override applied to the player for this tick. */
  knockbackEnchantLevel?: number;
  useClicks?: number | readonly number[];
  attackHeld?: boolean;
  useHeld?: boolean;
  breakingBlock?: boolean;
  heldItem?: 'ladder' | 'water_bucket' | 'tnt' | ToolType | 'block' | 'sword' | 'kb_stick' | 'bow' | 'snowball' | 'ender_pearl' | 'fireball';
}

type EdgeClamp = NonNullable<ReturnType<typeof stepLivingMovement>>;
type AttackEvent =
  | Extract<AttackResult, { type: 'attackMiss' }>
  | (Extract<AttackResult, { type: 'attackHit' }> & { hitDistance: number; hitVec: Vec3 });
export type LandingEvent =
  | { type: 'waterPlaced'; blockPos: Vec3; fallHeight: number }
  | { type: 'ladderGrabbed'; blockPos: Vec3; fallHeight: number }
  | { type: 'mlgLanding'; fallHeight: number; timingDeltaTicks: number | null; fallDamage: number; inWater: boolean };

type Action =
  | { type: 'tick'; target: MouseOver }
  | { type: 'botSwing'; entity: LivingEntityState }
  | { type: 'botHit'; target: LivingEntityState }
  | ({ type: 'sneakEdgeClamp'; entity: LivingEntityState } & EdgeClamp)
  | LandingEvent | TntEvent | BlockBroken | PlacementResult | AttackEvent | ProjectileEvent
  | { type: 'sprintPacket'; packet: SprintPacket }
  | { type: 'sprintReset' }
  | { type: 'knockbackApplied'; target: LivingEntityState; motionX: number; motionY: number; motionZ: number;
      sprintBonus: boolean; knockbackLevel: number }
  | { type: 'jumpResetTriggered'; entity: LivingEntityState; prevMotionY: number;
      motionX: number; motionY: number; motionZ: number; sprintBonus: boolean }
  | { type: 'kbReduceSlowdownApplied'; attacker: LivingEntityState; target: LivingEntityState;
      knockbackLevel: number; factor: number; clickIndexInTick: number; duringTargetHurtTime: boolean;
      motionX: number; motionZ: number }
  | { type: 'criticalHit'; attacker: LivingEntityState; target: LivingEntityState;
      damage: number; fallDistance: number; sprinting: boolean }
  | { type: 'blockHitApplied'; entity: LivingEntityState; role: 'mitigation' | 'blockhit';
      rawDamage: number; damage: number }
  | { type: 'hitSelectWindowHit'; attacker: LivingEntityState; target: LivingEntityState;
      ticksSinceHurt: number; attackerHurtResistantTime: number }
  | { type: 'playerFell'; fromY: number };

export type PhysicsEvent = Action & { tick: number; timeMs: number; inputTimeMs?: number; actorId?: number };
export interface SimulationOptions extends ToolLoadout {
  world?: VoxelWorld;
  player?: LivingEntityState;
  entities?: LivingEntityState[];
  profile?: Partial<ServerPhysicsProfile>;
  tntProfile?: Partial<TntProfile>;
  fireballProfile?: Partial<FireballProfile>;
  disableRandomSpread?: boolean;
  creative?: boolean;
  block?: BlockState;
  readInput?: () => TickInput;
  /** A controller for the second actor, using the same click and movement phases as player one. */
  secondInput?: PlayerInputSource;
  botFrame?: (frame: PlayerInputFrame) => PlayerInputFrame;
  smartBotAi?: boolean | BotAiProfile;
  smartBotSkill?: BotSkillInput | ((entity: LivingEntityState) => BotSkillInput);
  botActive?: (entity: LivingEntityState, tick: number) => boolean;
  botSpeed?: (entity: LivingEntityState) => number;
  /** A mode may redirect legal inputs (e.g. to flank a bed) without moving an actor. */
  botSteering?: (entity: LivingEntityState, input: MovementInput, tick: number) => MovementInput;
  followInputLook?: boolean;
  entityInput?: (entity: LivingEntityState, tick: number) => MovementInput;
  seed?: number;
}

const BOT_SWING_TICKS = 6;

export interface BotPose {
  ageTicks?: number;
  bodyYaw?: number;
  prevBodyYaw?: number;
  limbSwing?: number;
  limbSwingAmount?: number;
  prevLimbSwingAmount?: number;
  swingProgress?: number;
  prevSwingProgress?: number;
  sneakAmount?: number;
  prevSneakAmount?: number;
  heldItem?: 'hand' | 'sword' | 'kb_stick' | 'bow' | 'fireball' | 'gapple' | 'ender_pearl'
    | 'wool' | 'blocks' | 'endstone' | 'pickaxe' | 'axe' | 'shears' | 'tnt';
}

declare module './entities' {
  interface LivingEntityState extends BotPose {
    // Scripted movement and ray casts can require an exact angle between frames.
    headYaw?: number;
    headPitch?: number;
    prevHeadYaw?: number;
    prevHeadPitch?: number;
    leftClickCounter?: number;
    hurtTimeAtTickStart?: number;
  }
}

function updateBotPose(e: LivingEntityState, player: LivingEntityState, look: 'smart' | 'scripted' | 'free') {
  e.ageTicks = (e.ageTicks ?? 0) + 1;
  const dx = e.posX - e.prevPosX, dz = e.posZ - e.prevPosZ;
  const speed = Math.hypot(dx, dz);
  const heading = Math.atan2(-dx, dz) * 180 / Math.PI;
  const prevYaw = e.prevHeadYaw ?? e.prevYaw, prevPitch = e.prevHeadPitch ?? e.prevPitch;
  if (look === 'smart') {
    // Smart steering already limits angular speed and accounts for skill.
    e.headYaw = e.yaw;
    e.headPitch = e.pitch;
  } else {
    const x = player.posX - e.posX, z = player.posZ - e.posZ;
    const distance = Math.hypot(x, z);
    const fleeing = speed > .05 && distance > 3 && dx * x + dz * z < -.9 * speed * distance;
    const yaw = fleeing ? heading : distance < .001 ? prevYaw : Math.atan2(-x, z) * 180 / Math.PI;
    const height = e.posY + e.eyeHeight - (player.posY + player.eyeHeight * .8);
    const pitch = fleeing ? 0 : Math.atan2(height, distance) * 180 / Math.PI;
    e.headYaw = prevYaw + clamp(wrapAngleTo180(yaw - prevYaw) * .45, -30, 30);
    e.headPitch = prevPitch + clamp((pitch - prevPitch) * .45, -20, 20);
    if (look === 'free') {
      e.yaw = e.headYaw;
      e.pitch = e.headPitch;
    }
  }
  e.prevLimbSwingAmount = e.limbSwingAmount ?? 0;
  e.limbSwingAmount = e.prevLimbSwingAmount + (Math.min(1, speed * 4) - e.prevLimbSwingAmount) * .4;
  if (e.limbSwingAmount < .001) e.limbSwingAmount = 0;
  e.limbSwing = (e.limbSwing ?? 0) + e.limbSwingAmount;
  e.prevSneakAmount = e.sneakAmount ?? 0;
  e.sneakAmount = Number(e.isSneaking);

  e.prevBodyYaw = e.bodyYaw ?? prevYaw;
  const direction = speed > .05 ? heading : e.headYaw;
  const body = e.prevBodyYaw + wrapAngleTo180(direction - e.prevBodyYaw) * .3;
  e.bodyYaw = e.headYaw - clamp(wrapAngleTo180(e.headYaw - body), -75, 75);
}

function consume(clicks: TickInput['attackClicks'], run: (time?: number, index?: number) => void, max = 0) {
  if (typeof clicks === 'number') {
    if (!Number.isSafeInteger(clicks) || clicks < 0) throw new RangeError('Expected nonnegative click count');
    const limit = max > 0 ? Math.min(clicks, max) : clicks;
    for (let i = 0; i < limit; i++) run(undefined, i);
    return limit;
  } else if (clicks) {
    const limit = max > 0 ? Math.min(clicks.length, max) : clicks.length;
    for (let i = 0; i < limit; i++) run(clicks[i], i);
    return limit;
  }
  return 0;
}

/**
 * 'pre' runs at the start of the click phase, before player movement (own attacks, own projectile spawns).
 * 'post' runs after all entities and projectiles moved (velocity packets of received knockback).
 */
export type DelayPhase = 'pre' | 'post';
interface DelayedEffect { tick: number; phase: DelayPhase; run: () => void }
export type ServerVelocityMode = 'set' | 'add';

/** Mutable client-side interaction state. The world, projectiles, rules and clock remain shared. */
class PlayerActions {
  swingTick = -Infinity;
  leftClickCounter = 0;
  rightClickDelayTimer = 0;
  attackClicksThisTick = 0;
  readonly breaking = new BlockBreaking();
  breakingBlock = false;
  lastHitTarget: LivingEntityState | null = null;
  lastHitRawDamage = 0;
  lastHitDamage = 0;
  blockHitPendingForLastHit = false;
  bowFromInput = false;
  target: MouseOver = { type: 'MISS' };
  frame?: PlayerInputFrame;

  constructor(readonly actor: LivingEntityState, public block: BlockState,
    readonly emit: (action: Action, time?: number) => void) {}

  reset(world: VoxelWorld) {
    this.leftClickCounter = this.rightClickDelayTimer = this.attackClicksThisTick = 0;
    this.breaking.blockHitDelay = 0;
    this.breaking.tick(world, this.actor, undefined, {}, false, false);
    this.blockHitPendingForLastHit = this.breakingBlock = this.bowFromInput = false;
    this.lastHitTarget = null;
    this.swingTick = -Infinity;
    this.frame = undefined;
    this.target = { type: 'MISS' };
  }
}

export class Mc189Simulation {
  readonly world: VoxelWorld;
  readonly player: LivingEntityState;
  readonly entities: LivingEntityState[];
  readonly profile: Readonly<ServerPhysicsProfile>;
  readonly fireballProfile: Readonly<FireballProfile>;
  readonly disableRandomSpread: boolean;
  private readonly shots: ProjectileSystem;
  readonly primedTnt: PrimedTnt[] = [];
  private readonly tntOwners = new WeakMap<PrimedTnt, LivingEntityState>();
  readonly tntProfile: Readonly<TntProfile>;
  bucketFull = true;
  private waterPlacement?: { pos: Vec3; tick: number };
  private fallStartY?: number;
  private lastJumpTick?: number;
  private nextEntityId = 1;
  readonly creative: boolean;
  tickCount = 0;
  renderPartialTicks = 0;
  readonly loadout: ToolLoadout;
  private readonly primary: PlayerActions;
  private readonly secondary?: PlayerActions;
  private readonly externalInput?: PlayerInputSource;
  private readonly botFrame?: SimulationOptions['botFrame'];
  private readonly botSources = new WeakMap<LivingEntityState, BotInputSource>();
  private readonly planned = new WeakMap<LivingEntityState, PlayerInputFrame>();
  get block() { return this.primary.block; }
  set block(value) { this.primary.block = value; }
  get swingTick() { return this.primary.swingTick; }
  set swingTick(value) { this.primary.swingTick = value; }
  get leftClickCounter() { return this.primary.leftClickCounter; }
  set leftClickCounter(value) { this.primary.leftClickCounter = value; }
  get rightClickDelayTimer() { return this.primary.rightClickDelayTimer; }
  set rightClickDelayTimer(value) { this.primary.rightClickDelayTimer = value; }
  get attackClicksThisTick() { return this.primary.attackClicksThisTick; }
  get breaking() { return this.primary.breaking; }
  get target() { return this.primary.target; }
  private readonly random: () => number;
  private readonly listeners = new Set<(event: PhysicsEvent) => void>();
  private readonly readInput?: SimulationOptions['readInput'];
  readonly botAi?: BotAi;
  private readonly botActive?: SimulationOptions['botActive'];
  private readonly botSteering?: SimulationOptions['botSteering'];
  private readonly followInputLook: boolean;
  private readonly botGuards = new WeakSet<LivingEntityState>();
  private readonly botSpeed?: SimulationOptions['botSpeed'];
  private readonly entityInput?: SimulationOptions['entityInput'];
  /** Server -> client delay in ticks, see pingDelayTicks. 0 without simulated ping. */
  readonly oneWayTicks: number;
  /** Client -> server -> client delay in ticks, see pingDelayTicks. 0 without simulated ping. */
  readonly rttTicks: number;
  private delayed: DelayedEffect[] = [];
  /** True whenever the next projectile step belongs to the next tick. */
  private shotsDone = true;

  constructor(options: SimulationOptions = {}) {
    const { toolType, efficiencyLevel, hasteLevel, aquaAffinity } = options;
    this.loadout = { toolType, efficiencyLevel, hasteLevel, aquaAffinity };
    this.world = options.world ?? new VoxelWorld();
    this.player = options.player ?? new LivingEntityState(0, 0, 0);
    this.entities = options.entities ?? [];
    this.profile = Object.freeze({ ...VANILLA_189_PROFILE, ...options.profile });
    for (const [key, value] of Object.entries(this.profile)) {
      if (key === 'wTapRequiresServerSprintReset' || key === 'snowballPlayerKnockback'
        || key === 'clientSideAttackSlowdownDuringHurtTime') {
        if (typeof value !== 'boolean') throw new RangeError('Invalid combat profile setting: ' + key);
        continue;
      }
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (key === 'knockbackFriction' && value === 0)
        || (key === 'simulatedPingMs' && value > MAX_SIMULATED_PING_MS)
        || (['missPenaltyTicks', 'maxHurtResistantTime', 'powerLevel', 'punchLevel', 'maxAttackClicksPerTick'].includes(key) && !Number.isSafeInteger(value))) {
        throw new RangeError('Invalid combat profile setting: ' + key);
      }
    }
    const ping = pingDelayTicks(this.profile.simulatedPingMs);
    this.oneWayTicks = ping.oneWayTicks;
    this.rttTicks = ping.rttTicks;
    this.tntProfile = Object.freeze({ selfDamage: null, breakPlacedBlocks: false, ...options.tntProfile,
      fuseTicks: options.tntProfile?.fuseTicks ?? BEDWARS_TNT_FUSE_TICKS });
    const { selfDamage, breakPlacedBlocks, fuseTicks } = this.tntProfile;
    if (!Number.isSafeInteger(fuseTicks) || fuseTicks < 1 ||
        (selfDamage !== null && (!Number.isFinite(selfDamage) || selfDamage < 0)) || typeof breakPlacedBlocks !== 'boolean') {
      throw new RangeError('Invalid TNT profile');
    }
    this.fireballProfile = Object.freeze({ ...VANILLA_FIREBALL_PROFILE, ...options.fireballProfile });
    for (const [key, value] of Object.entries(this.fireballProfile)) {
      if (key === 'selfDamage' && value === null) continue;
      if (key === 'throwFromItem' || key === 'breakPlacedBlocks') {
        if (typeof value === 'boolean') continue;
      } else if (typeof value === 'number' && Number.isFinite(value) && value >= 0
        && (key !== 'cooldownTicks' || Number.isSafeInteger(value))) continue;
      throw new RangeError('Invalid fireball profile setting: ' + key);
    }
    this.disableRandomSpread = options.disableRandomSpread ?? false;
    this.creative = options.creative ?? false;
    const block = options.block ?? SOLID_BLOCK;
    this.primary = new PlayerActions(this.player, block, (event, time) => this.emit(event, time));
    this.externalInput = options.secondInput;
    this.botFrame = options.botFrame;
    if (this.externalInput) {
      if (this.entities.length !== 1) throw new RangeError('A second controller requires exactly two players');
      const actor = this.entities[0];
      actor.isPlayer = true;
      this.secondary = new PlayerActions(actor, block, (event, time) => this.emit(event, time, actor));
    }
    this.readInput = options.readInput;
    this.entityInput = options.entityInput;
    this.botSteering = options.botSteering;
    this.followInputLook = !!options.followInputLook;
    // Bare physics actors and scripted targets have no melee role. Explicit
    // profiles can opt any entity in, including an unarmed opponent.
    const automatic = options.smartBotAi === undefined && options.smartBotSkill === undefined;
    this.botActive = options.botActive ?? (automatic ? e => e.heldItem === 'sword' || e.heldItem === 'kb_stick' : undefined);
    this.botSpeed = options.botSpeed;
    const ai = options.smartBotAi ?? true;
    if (ai && !this.externalInput) this.botAi = new BotAi(ai === true ? undefined : ai,
      options.seed, options.smartBotSkill);
    this.random = replayRandom(options.seed);
    this.shots = new ProjectileSystem(this, this.random, (event, time) => this.emit(event, time));
    this.player.isPlayer = true;
    registerCombatArena(this);
    for (const e of [this.player, ...this.entities]) {
      e.id = this.nextEntityId++;
      e.maxHurtResistantTime = this.profile.maxHurtResistantTime;
    }
  }

  get projectiles() { return this.shots.active; }
  tntOwner(tnt: PrimedTnt) { return this.tntOwners.get(tnt); }

  /** Number of queued server effects that have not been applied yet. */
  get pendingServerEffects() { return this.delayed.length; }

  /**
   * Queue an effect `delayTicks` ticks later than it would act without ping. A delay of 0 runs
   * it immediately. The queue is deterministic: effects of the same tick and phase keep their order.
   */
  delay(delayTicks: number, phase: DelayPhase, run: () => void) {
    if (!Number.isSafeInteger(delayTicks) || delayTicks < 0) throw new RangeError('Expected nonnegative tick delay');
    if (delayTicks === 0) {
      run();
      return;
    }
    // Without ping a 'pre' effect requested after this tick's projectile step acts in the next tick.
    const tick = this.tickCount + delayTicks + (phase === 'pre' && this.shotsDone ? 1 : 0);
    this.delayed.push({ tick, phase, run });
  }

  private runDelayed(phase: DelayPhase) {
    if (!this.delayed.length) return;
    const due = this.delayed.filter(d => d.phase === phase && d.tick <= this.tickCount);
    if (!due.length) return;
    this.delayed = this.delayed.filter(d => !due.includes(d));
    for (const effect of due) effect.run();
  }

  /**
   * Run a server-side effect that changes a velocity. For the local player the result reaches the
   * client only after `oneWayTicks`: 'set' like a velocity packet (knockback), 'add' like an explosion
   * packet. Other entities and 0 ms ping apply the effect immediately and unchanged.
   */
  applyServerVelocity<T>(target: LivingEntityState, mode: ServerVelocityMode, effect: () => T): T {
    if (!this.oneWayTicks || target !== this.player) return effect();
    const { motionX, motionY, motionZ, pendingKnockback: prevPendingKb } = target;
    const result = effect();
    const x = target.motionX, y = target.motionY, z = target.motionZ;
    const nextPendingKb = target.pendingKnockback;
    target.motionX = motionX;
    target.motionY = motionY;
    target.motionZ = motionZ;
    target.pendingKnockback = prevPendingKb;
    if (x === motionX && y === motionY && z === motionZ) return result;
    this.delay(this.oneWayTicks, 'post', () => {
      if (mode === 'set') {
        target.motionX = x;
        target.motionY = y;
        target.motionZ = z;
        if (nextPendingKb) target.pendingKnockback = true;
      } else {
        target.motionX += x - motionX;
        target.motionY += y - motionY;
        target.motionZ += z - motionZ;
      }
    });
    return result;
  }

  /** Own projectiles are spawned by the server: with ping they appear one full RTT later. */
  private spawnDelay(owner: LivingEntityState) {
    if (!this.rttTicks || owner !== this.player) return undefined;
    return (spawn: () => void) => this.delay(this.rttTicks, 'pre', spawn);
  }

  throwSnowball(owner = this.player, time?: number) {
    return this.shots.shoot('snowball', owner, 0, time, this.spawnDelay(owner));
  }

  throwEnderPearl(owner = this.player, time?: number) {
    if (owner === this.player && this.creative) return null;
    return this.shots.shoot('ender_pearl', owner, 0, time, this.spawnDelay(owner));
  }

  recordBotHit(target: LivingEntityState) {
    this.emit({ type: 'botHit', target });
  }

  swingBotArm(bot: LivingEntityState) {
    // LivingEntity.swingHand accepts a restart after half of the previous swing.
    if (bot.swingProgress && bot.swingProgress < .5) return;
    bot.prevSwingProgress = 0;
    bot.swingProgress = 1 / BOT_SWING_TICKS;
    this.emit({ type: 'botSwing', entity: bot });
  }

  launchFireball(owner = this.player, time?: number) {
    const shot = this.shots.launch(owner, time, this.spawnDelay(owner));
    if (shot && owner !== this.player) {
      owner.heldItem = 'fireball';
      this.swingBotArm(owner);
    }
    return shot;
  }

  useWaterBucket(time?: number) {
    if (!this.bucketFull) return this.pickupWaterBucket();
    const pos = useWaterBucket(this.world, this.player, reason => this.emit({ type: 'blockPlaceFailed', reason }, time));
    if (!pos) return null;
    this.bucketFull = this.creative;
    this.waterPlacement = { pos, tick: this.tickCount };
    this.emit({ type: 'waterPlaced', blockPos: pos, fallHeight: this.player.fallDistance }, time);
    return pos;
  }

  pickupWaterBucket() {
    if (this.bucketFull) return null;
    const pos = pickupWaterBucket(this.world, this.player);
    if (pos) {
      this.bucketFull = true;
      this.waterPlacement = undefined;
    }
    return pos;
  }

  placeAndPrimeTnt(time?: number, owner = this.player) {
    const hit = getMouseOver(this.world, owner, [this.player, ...this.entities], this.creative, this.profile, 1, this.projectiles);
    const result = checkPlacement(this.world, hit, [this.player, ...this.entities, ...this.primedTnt], SOLID_BLOCK, this.creative);
    if (result.type === 'blockPlaceFailed') {
      this.emit(result, time);
      return null;
    }
    const tnt = new PrimedTnt(this.nextEntityId++, result.blockPos, this.random, this.tntProfile.fuseTicks);
    this.primedTnt.push(tnt);
    this.tntOwners.set(tnt, owner);
    if (owner === this.secondary?.actor) this.swingBotArm(owner);
    const position = { x: tnt.posX, y: tnt.posY, z: tnt.posZ };
    this.emit({ type: 'tntPrimed', id: tnt.id, position, fuse: tnt.fuse, ownerId: owner.id }, time);
    return tnt;
  }

  private tickTnt() {
    if (!this.primedTnt.length) return;
    for (const tnt of [...this.primedTnt]) {
      const position = tnt.tick(this.world);
      if (!position) continue;
      this.primedTnt.splice(this.primedTnt.indexOf(tnt), 1);
      const blast = applyExplosion(this, position, this.tntOwners.get(tnt) ?? this.player,
        Math.fround(TNT.explosionPower * TNT.explosionEntityRadiusMultiplier), this.tntProfile);
      if (this.tntProfile.breakPlacedBlocks) destroyPlacedBlocks(this.world, position, this.random);
      const jumpDeltaTicks = this.lastJumpTick === undefined ? null : this.tickCount - this.lastJumpTick;
      this.emit({ type: 'tntExploded', id: tnt.id, position, jumpDeltaTicks, ...blast });
    }
  }

  private actions(actor: LivingEntityState) {
    if (actor === this.player) return this.primary;
    if (actor === this.secondary?.actor) return this.secondary;
    throw new RangeError('Actor has no input controller');
  }

  protected resetActions(actor: LivingEntityState) {
    if (actor === this.player || actor === this.secondary?.actor) {
      this.cancelBowDraw(actor);
      this.actions(actor).reset(this.world);
    }
    this.planned.delete(actor);
  }

  startBowDraw(p = this.player) {
    if (p.isUsingItem) return;
    this.actions(p).bowFromInput = false;
    p.isDrawingBow = p.isUsingItem = true;
    p.bowChargeTicks = 0;
  }

  releaseBow(p = this.player) {
    if (!p.isDrawingBow) return null;
    const charge = bowCharge(p.bowChargeTicks);
    this.actions(p).bowFromInput = p.isDrawingBow = p.isUsingItem = false;
    p.bowChargeTicks = 0;
    return charge < BOW.minChargeThreshold ? null : this.shots.shoot('arrow', p, charge, undefined, this.spawnDelay(p));
  }

  cancelBowDraw(p = this.player) {
    if (!p.isDrawingBow) return false;
    this.actions(p).bowFromInput = p.isDrawingBow = p.isUsingItem = false;
    p.bowChargeTicks = 0;
    return true;
  }

  getFireballCooldownTicks(owner = this.player) {
    return this.shots.cooldownRemaining(owner);
  }

  removeProjectile(projectile: ProjectileState) {
    return this.shots.remove(projectile);
  }

  subscribe(listener: (event: PhysicsEvent) => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(action: Action, inputTimeMs?: number, actor = this.player) {
    if (action.type === 'blockPlaced' || action.type === 'waterPlaced'
      || (action.type === 'tntPrimed' && action.ownerId === this.player.id))
      this.actions(actor).swingTick = this.tickCount;
    const event: PhysicsEvent = { ...action, tick: this.tickCount, timeMs: this.tickCount * TICK_MS, inputTimeMs };
    if (actor !== this.player) event.actorId = actor.id;
    for (const listener of this.listeners) listener(event);
  }

  /** Render-frame mouse update. Both angles shift together so interpolation adds no lag. */
  look(dx: number, dy: number, sensitivity?: number) {
    const p = this.player, f = Math.fround;
    const { yaw, pitch } = applyMouseDelta(p.yaw, p.pitch, dx, dy, sensitivity);
    p.prevYaw = f(p.prevYaw + f(yaw - p.yaw));
    p.prevPitch = f(p.prevPitch + f(pitch - p.pitch));
    p.yaw = yaw;
    p.pitch = pitch;
  }

  advance(deltaMs: number) {
    if (!Number.isFinite(deltaMs)) throw new RangeError('Expected finite frame duration');
    const seconds = clamp(deltaMs / 1000, TICK.frameDeltaClampMin, TICK.frameDeltaClampMax);
    const total = Math.fround(this.renderPartialTicks + seconds * TICK.tickSpeedDefault * TICK.ticksPerSecond);
    const whole = Math.trunc(total);
    this.renderPartialTicks = Math.fround(total - whole);
    const ticks = Math.min(whole, TICK.maxTicksPerFrame);
    for (let i = 0; i < ticks; i++) this.stepTick();
    return ticks;
  }

  private attack(state: PlayerActions, time?: number, clickIndexInTick = 0) {
    if (state.leftClickCounter > 0) {
      state.emit({ type: 'attackMiss', reason: 'COOLDOWN' }, time);
      return;
    }
    if (this.tickCount - state.swingTick >= 3) state.swingTick = this.tickCount;
    const hit = state.target;
    if (hit.type === 'FIREBALL') {
      this.shots.deflect(hit.projectile, state.actor, true, time);
      return;
    }
    if (hit.type !== 'ENTITY') {
      if (hit.type === 'BLOCK' && !this.creative) state.breakingBlock = true;
      if (hit.type === 'MISS' && !this.creative) state.leftClickCounter = this.profile.missPenaltyTicks;
      state.emit({ type: 'attackMiss', reason: hit.type }, time);
      return;
    }
    const target = hit.entity;
    const duringTargetHurtTime = target.hurtResistantTime > target.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor;
    const snapshot = snapshotAttack(state.actor, this.profile, this.world);
    if (!snapshot.hasDamage) {
      state.emit({ type: 'attackMiss', reason: 'INVULNERABLE' }, time);
      return;
    }
    if (this.profile.clientSideAttackSlowdownDuringHurtTime) {
      const slow = applyAttackerHitSlowdown(state.actor, this.profile);
      if (slow) {
        state.emit({
          type: 'kbReduceSlowdownApplied', attacker: state.actor, target,
          ...slow, clickIndexInTick, duringTargetHurtTime,
        }, time);
      }
    }
    if (this.rttTicks) {
      // Client: swing and hit slowdown now. Server: reach, damage and knockback after one RTT.
      this.delay(this.rttTicks, 'pre', () =>
        this.resolveHit(state, hit, snapshot, clickIndexInTick, duringTargetHurtTime, time));
      return;
    }
    this.resolveHit(state, hit, snapshot, clickIndexInTick, duringTargetHurtTime, time);
  }

  private resolveHit(
    state: PlayerActions, hit: EntityHit, snapshot: AttackSnapshot,
    clickIndexInTick: number, duringTargetHurtTime: boolean, time?: number,
  ) {
    const target = hit.entity;
    const result = resolveAttack(state.actor, snapshot, target, this.world, this.profile, this.random);
    if (!this.profile.clientSideAttackSlowdownDuringHurtTime && result.type === 'attackHit') {
      const slow = applyAttackerHitSlowdown(state.actor, this.profile);
      if (slow) {
        state.emit({
          type: 'kbReduceSlowdownApplied', attacker: state.actor, target,
          ...slow, clickIndexInTick, duringTargetHurtTime,
        }, time);
      }
    }
    this.emitHit(state, result, hit, snapshot.fallDistance, time);
  }

  private emitHit(state: PlayerActions, result: AttackResult, hit: EntityHit, fallDistance = state.actor.fallDistance, time?: number) {
    // Keep the original targeting ray even if the player turned during the RTT.
    state.emit(result.type === 'attackHit' ? { ...result, hitDistance: hit.distance, hitVec: hit.hitVec } : result, time);
    if (result.type === 'attackHit') {
      if (this.botAi && this.entities.includes(result.target) && (this.botActive?.(result.target, this.tickCount) ?? true))
        this.botAi.tookHit(result.target, this.tickCount);
      if (result.critical) {
        state.emit({
          type: 'criticalHit', attacker: state.actor, target: result.target,
          damage: result.damage, fallDistance, sprinting: result.sprintBonus,
        }, time);
      }
      if (result.swordBlocked) {
        state.emit({
          type: 'blockHitApplied', entity: result.target, role: 'mitigation',
          rawDamage: result.rawDamage ?? result.damage, damage: result.damage,
        }, time);
      }
      if (result.fullHit || result.knockbackLevel > 0) {
        const { target, sprintBonus, knockbackLevel } = result;
        const { motionX, motionY, motionZ } = target;
        state.emit({ type: 'knockbackApplied', target, motionX, motionY, motionZ, sprintBonus, knockbackLevel }, time);
        if (result.fullHit && state.actor.hurtResistantTime > state.actor.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor) {
          state.emit({
            type: 'hitSelectWindowHit', attacker: state.actor, target,
            ticksSinceHurt: Math.max(0, state.actor.maxHurtResistantTime - state.actor.hurtResistantTime),
            attackerHurtResistantTime: state.actor.hurtResistantTime,
          }, time);
        }
      }
      state.lastHitTarget = result.target;
      state.lastHitRawDamage = result.rawDamage ?? result.damage;
      state.lastHitDamage = result.damage;
      state.blockHitPendingForLastHit = true;
    }
  }

  private use(state: PlayerActions, input: TickInput, time?: number) {
    if (input.breakingBlock ?? state.breakingBlock) return;
    state.rightClickDelayTimer = PLACEMENT.rightClickDelayTicks;
    if (input.heldItem === 'water_bucket') this.useWaterBucket(time);
    else if (input.heldItem === 'tnt') this.placeAndPrimeTnt(time, state.actor);
    else if (input.heldItem === 'snowball') this.throwSnowball(state.actor, time);
    else if (input.heldItem === 'ender_pearl') this.throwEnderPearl(state.actor, time);
    else if (input.heldItem === 'fireball') {
      if (this.fireballProfile.throwFromItem) this.launchFireball(state.actor, time);
    } else if (input.heldItem === 'bow') {
      this.startBowDraw(state.actor);
      state.bowFromInput = true;
    } else if (input.heldItem === 'sword') {
      state.actor.isUsingItem = state.actor.isBlocking = true;
      state.actor.useTicks = COMBAT.swordBlockMaxUseTicks;
      if (state.blockHitPendingForLastHit && state.lastHitTarget
        && state.lastHitTarget.hurtResistantTime > state.lastHitTarget.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor) {
        state.emit({
          type: 'blockHitApplied', entity: state.actor, role: 'blockhit',
          rawDamage: state.lastHitRawDamage, damage: state.lastHitDamage,
        }, time);
        state.blockHitPendingForLastHit = false;
      }
    } else if (input.heldItem === 'kb_stick') {
      // Knockback stick has no right-click action in 1.8.9.
    } else if (!input.heldItem || input.heldItem === 'block' || input.heldItem === 'ladder') {
      const block = input.heldItem === 'ladder' ? ladderBlock('north') : state.block;
      state.emit(placeBlock(this.world, state.target, [this.player, ...this.entities, ...this.primedTnt], block, this.creative), time);
    }
  }

  private miningTool(input: TickInput): ToolLoadout {
    const item = input.heldItem;
    const tool = item === 'hand' || item === 'shears' || item?.startsWith('pickaxe_') || item?.startsWith('axe_')
      ? item as ToolType : item ? 'hand' : this.loadout.toolType;
    return { ...this.loadout, ...input, toolType: input.toolType ?? tool };
  }

  private handleClicks(state: PlayerActions, input: TickInput) {
    const p = state.actor;
    if (input.knockbackEnchantLevel !== undefined) p.knockbackEnchantLevel = input.knockbackEnchantLevel;
    const stickOverride = input.heldItem === 'kb_stick' && input.knockbackEnchantLevel === undefined && p.knockbackEnchantLevel === 0;
    if (stickOverride) p.knockbackEnchantLevel = 1;
    try {
      if (p.isDrawingBow) {
        if (state.bowFromInput && !input.useHeld && !input.useItem) this.releaseBow(p);
      } else if (p.isUsingItem) {
        if (!input.useHeld && !input.useItem) {
          p.isUsingItem = p.isBlocking = false;
          p.useTicks = 0;
        }
        // Even on the release tick both queues are discarded (§6.6).
      } else {
        const rawAttackClicks = input.attackClicks !== undefined ? input.attackClicks : input.attackClicksThisTick;
        state.attackClicksThisTick = consume(
          rawAttackClicks, (time, idx) => this.attack(state, time, idx), this.profile.maxAttackClicksPerTick,
        );
        consume(input.useClicks, time => this.use(state, input, time));
      }
    } finally {
      if (stickOverride) p.knockbackEnchantLevel = 0;
    }
    if (input.useHeld && !p.isUsingItem) {
      if (state.rightClickDelayTimer === 0) this.use(state, input);
      else if (!input.heldItem || input.heldItem === 'block') {
        const clicks = input.useClicks;
        if (!(typeof clicks === 'number' ? clicks : clicks?.length)) {
          state.emit({ type: 'blockPlaceFailed', reason: 'COOLDOWN' });
        }
      }
    }
    // handleBlockBreaking runs AFTER both press queues. Held LMB alone
    // must not suppress a use while the miss penalty prevents mining.
    const mining = (input.attackHeld || state.attackClicksThisTick > 0) && !p.isUsingItem && state.leftClickCounter === 0;
    const pos = mining && state.target.type === 'BLOCK' ? state.target.blockPos : undefined;
    if (pos && this.tickCount - state.swingTick >= 6) state.swingTick = this.tickCount;
    const broken = state.breaking.tick(this.world, p, pos, pos ? this.miningTool(input) : this.loadout,
      !!input.attackHeld, this.creative);
    if (broken) state.emit(broken);
    if (!input.attackHeld) state.leftClickCounter = 0;
    state.breakingBlock = !broken && !this.creative && !!input.attackHeld && !p.isUsingItem
      && state.leftClickCounter === 0 && state.target.type === 'BLOCK';
  }

  private move(entity: LivingEntityState, input: MovementInput) {
    if (!entity.alive) return;
    updateFov(entity);
    const grounded = entity.onGround, climbing = entity.isClimbing;
    const distance = entity.fallDistance;
    // Player clicks precede bot movement. Do not lose the first visible tick
    // when stepLivingMovement decrements a newly started damage animation.
    const freshlyHurt = (entity !== this.player || !!this.secondary) && entity.hurtTime === COMBAT.hurtAnimationTicks &&
      entity.hurtTimeAtTickStart !== entity.hurtTime;
    const edge = stepLivingMovement(entity, input, this.world, this.profile, snapshot => {
      this.emit({ type: 'jumpResetTriggered', entity, ...snapshot });
    });
    if (freshlyHurt) entity.hurtTime = COMBAT.hurtAnimationTicks;
    const landed = !grounded && entity.onGround;
    let fallDamage = 0;
    if (landed && !entity.inWater && !entity.isClimbing && !(entity === this.player && this.creative)) {
      // LivingEntity.handleFallDamage uses the accumulated float before the clipped landing move.
      const boost = entity.jumpBoostAmplifier === undefined ? 0 : entity.jumpBoostAmplifier + 1;
      const amount = Math.ceil(Math.fround(Math.fround(distance - 3) - boost));
      if (amount > 0) fallDamage = applyDamage(entity, amount, this.profile, true)?.damage ?? 0;
    }
    if (entity === this.player) {
      if (entity.isClimbing && !climbing) {
        const blockPos = { x: Math.floor(entity.prevPosX), y: Math.floor(entity.prevPosY), z: Math.floor(entity.prevPosZ) };
        this.emit({ type: 'ladderGrabbed', blockPos, fallHeight: distance });
      }
      if (entity.posY < entity.prevPosY && this.fallStartY === undefined) {
        this.fallStartY = entity.prevPosY + distance;
      }
      if (landed && this.fallStartY !== undefined) {
        const fallHeight = this.fallStartY - entity.posY;
        const placed = this.waterPlacement;
        const timingDeltaTicks = placed && this.world.getBlock(placed.pos.x, placed.pos.y, placed.pos.z)?.water
          ? this.tickCount - placed.tick : null;
        if (fallHeight > 3 || timingDeltaTicks !== null) {
          this.emit({ type: 'mlgLanding', fallHeight, timingDeltaTicks, fallDamage, inWater: entity.inWater });
        }
      }
      if (entity.onGround || entity.posY > entity.prevPosY || entity.isClimbing) {
        this.fallStartY = undefined;
        this.waterPlacement = undefined;
      }
    }
    if (entity === this.player && grounded && input.jump && entity.jumpTicks === MOVEMENT.jumpCooldownTicks) {
      this.lastJumpTick = this.tickCount;
    }
    if (edge) this.emit({ type: 'sneakEdgeClamp', entity, ...edge });
    if (entity === this.player && grounded && !entity.onGround && entity.posY < entity.prevPosY) {
      this.emit({ type: 'playerFell', fromY: entity.prevPosY });
    }
  }

  /** A controller never supplies an item, damage, reach or position. The mode equips the slot. */
  protected selectFrame(_actor: LivingEntityState, _frame: PlayerInputFrame, keys: TickInput): TickInput {
    return { ...keys, heldItem: 'sword' };
  }

  protected prepareInput(_actor: LivingEntityState, keys: TickInput): TickInput { return keys; }
  protected selectBlock(actor: LivingEntityState, block: BlockState) { this.actions(actor).block = block; }

  private readFrame(state: PlayerActions, frame: PlayerInputFrame) {
    const keys = frameKeys(frame, state.frame);
    state.frame = frame;
    const actor = state.actor;
    if (!actor.alive) return {};
    // Look is applied before the survival ray, as it is for local mouse input.
    actor.yaw = Math.fround(frame.yaw);
    actor.pitch = Math.fround(clamp(frame.pitch, -90, 90));
    return this.selectFrame(actor, frame, keys);
  }

  stepFrame(frame: PlayerInputFrame) {
    this.stepTick(this.readFrame(this.primary, frame));
  }

  get secondInput(): PlayerInputSource | undefined {
    return this.externalInput ?? (this.botAi && this.entities[0] ? this.botSource(this.entities[0]) : undefined);
  }

  playerFrame(actor: LivingEntityState) {
    if (actor === this.player) return this.primary.frame;
    if (actor === this.secondary?.actor) return this.secondary.frame;
    return this.planned.get(actor);
  }

  private botSource(actor: LivingEntityState) {
    let source = this.botSources.get(actor);
    if (!source) {
      source = new BotInputSource(tick => {
        // Only the BedWars macro can hand steering between navigation and combat.
        const combat = !this.botFrame || (this.botActive?.(actor, tick) ?? true);
        let keys: MovementInput;
        if (combat) {
          const aim = this.botAi!.input(this, actor);
          keys = this.botSteering?.(actor, aim, tick) ?? aim;
        } else keys = this.entityInput?.(actor, tick) ?? {};
        const frame = steeringFrame(tick, actor, keys);
        frame.attack = combat && this.botAi!.readyToAttack(actor, tick);
        const plan = this.botFrame?.(frame) ?? frame;
        this.planned.set(actor, plan);
        return plan;
      });
      this.botSources.set(actor, source);
    }
    return source;
  }

  private beginActions(state: PlayerActions, targets: LivingEntityState[]) {
    state.attackClicksThisTick = 0;
    if (state.rightClickDelayTimer > 0) state.rightClickDelayTimer--;
    state.target = getMouseOver(this.world, state.actor, targets, this.creative, this.profile, 1, this.projectiles);
  }

  private processActions(state: PlayerActions, keys: TickInput) {
    const p = state.actor;
    if (p.isDrawingBow && keys.heldItem !== undefined && keys.heldItem !== 'bow') this.cancelBowDraw(p);
    if (p.isBlocking && keys.heldItem !== undefined && keys.heldItem !== 'sword') {
      p.isBlocking = p.isUsingItem = false;
      p.useTicks = 0;
    }
    if (state.leftClickCounter > 0) state.leftClickCounter--;
    if (state === this.primary) this.runDelayed('pre');
    this.handleClicks(state, keys);
    if (p.isBlocking && --p.useTicks === 0) p.isBlocking = p.isUsingItem = false;
    if (state === this.secondary && this.tickCount === state.swingTick) this.swingBotArm(p);
  }

  private movePlayer(state: PlayerActions, keys: TickInput) {
    const p = state.actor;
    this.move(p, keys);
    updateStride(p);
    const packet = onUpdateWalkingPlayer(p);
    if (packet) {
      state.emit({ type: 'sprintPacket', packet });
      if (packet === 'STOP_SPRINTING') p.resetPending = true;
      else if (p.resetPending) {
        p.resetPending = false;
        state.emit({ type: 'sprintReset' });
      }
    }
  }

  stepTick(input?: TickInput) {
    this.tickCount++;
    for (const e of this.entities) {
      e.hurtTimeAtTickStart = e.hurtTime;
      if (e.leftClickCounter) e.leftClickCounter--;
      e.prevSwingProgress = e.swingProgress ?? 0;
      if (e.prevSwingProgress)
        e.swingProgress = (Math.round(e.prevSwingProgress * BOT_SWING_TICKS) + 1) % BOT_SWING_TICKS / BOT_SWING_TICKS;
    }
    this.shotsDone = false;
    this.beginActions(this.primary, this.entities);
    const p = this.player, other = this.secondary;
    const keys = this.prepareInput(p, input ?? this.readInput?.() ?? {});
    let remote: TickInput | undefined;
    if (other) {
      p.hurtTimeAtTickStart = p.hurtTime;
      const frame = this.externalInput!.read(this.tickCount);
      remote = this.prepareInput(other.actor, this.readFrame(other, frame));
      this.beginActions(other, [p]);
    }
    // Both rays are acquired before movement. Rotate initiative on simultaneous actions.
    const remoteFirst = this.tickCount % 2 === 0;
    if (other && remote && remoteFirst) this.processActions(other, remote);
    this.processActions(this.primary, keys);
    if (other && remote && !remoteFirst) this.processActions(other, remote);
    this.movePlayer(this.primary, keys);
    for (const e of this.entities) {
      if (!e.id) e.id = this.nextEntityId++;
      e.prevHeadYaw = e.headYaw ?? e.yaw;
      e.prevHeadPitch = e.headPitch ?? e.pitch;
      if (other && remote && e === other.actor) {
        this.movePlayer(other, remote);
        updateBotPose(e, p, 'smart');
      } else if (this.botAi && (this.botActive?.(e, this.tickCount) ?? true)) {
        e.heldItem ??= e.knockbackLevel ? 'kb_stick' : 'sword';
        const frame = this.botSource(e).read(this.tickCount);
        const steering = { ...movementKeys(frame), useItem: frame.use };
        // SwordItem.java:72-78. ClientPlayerEntity.java:545-548 applies the
        // normal item slowdown in stepLivingMovement, including while strafing.
        e.isBlocking = !e.isDrawingBow && e.heldItem === 'sword' && !!steering.useItem;
        e.isUsingItem = e.isDrawingBow || e.isBlocking;
        if (e.isBlocking) this.botGuards.add(e);
        else this.botGuards.delete(e);
        const speed = clamp(this.botSpeed?.(e) ?? 1, 0, 1);
        this.move(e, { ...steering, moveForward: (steering.moveForward ?? 0) * speed,
          moveStrafe: (steering.moveStrafe ?? 0) * speed });
        onUpdateWalkingPlayer(e);
        updateBotPose(e, p, 'smart');
      } else {
        // Scripted navigation may take over mid-guard. Release only the AI's
        // own sword block, preserving independent item use on scripted actors.
        if (this.botGuards.delete(e)) {
          e.isBlocking = false;
          e.isUsingItem = e.isDrawingBow;
        }
        const { yaw, pitch } = e;
        const plan = this.botFrame && this.botAi ? this.botSource(e).read(this.tickCount) : undefined;
        const input = plan ? { ...movementKeys(plan), useItem: plan.use && e.heldItem === 'gapple' }
          : this.entityInput?.(e, this.tickCount) ?? {};
        const scripted = input.yaw !== undefined || input.pitch !== undefined || e.yaw !== yaw || e.pitch !== pitch;
        this.move(e, input);
        updateBotPose(e, p, this.followInputLook ? 'smart' : scripted ? 'scripted' : 'free');
      }
    }
    this.shots.tick();
    this.tickTnt();
    this.shotsDone = true;
    this.runDelayed('post');
    this.emit({ type: 'tick', target: this.target });
  }
}
