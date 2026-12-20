import { attackEntity, onUpdateWalkingPlayer, replayRandom, type AttackResult, type SprintPacket } from './combat';
import {
  BOW, COMBAT, PLACEMENT, TICK, TICK_MS, VANILLA_189_PROFILE, VANILLA_FIREBALL_PROFILE,
  type FireballProfile, type ServerPhysicsProfile,
} from './constants';
import { LivingEntityState, stepLivingMovement, type MovementInput } from './entities';
import { updateFov } from './interpolation';
import { applyMouseDelta, clamp } from './math';
import { placeBlock, type PlacementResult } from './placement';
import { bowCharge, ProjectileSystem, type ProjectileEvent, type ProjectileState } from './projectiles';
import { getMouseOver, type MouseOver } from './raycast';
import { SOLID_BLOCK, VoxelWorld, type BlockState } from './world';

export interface TickInput extends MovementInput {
  /** Preserve W + S for telemetry even when the movement axis cancels. */
  forwardHeld?: boolean;
  backHeld?: boolean;
  /** Press counts for replays or original monotonic timestamps from InputManager. */
  attackClicks?: number | readonly number[];
  useClicks?: number | readonly number[];
  attackHeld?: boolean;
  useHeld?: boolean;
  breakingBlock?: boolean;
  heldItem?: 'block' | 'sword' | 'bow' | 'snowball' | 'ender_pearl' | 'fireball';
}

type EdgeClamp = NonNullable<ReturnType<typeof stepLivingMovement>>;
type Action =
  | { type: 'tick'; target: MouseOver }
  | ({ type: 'sneakEdgeClamp'; entity: LivingEntityState } & EdgeClamp)
  | PlacementResult | AttackResult | ProjectileEvent
  | { type: 'sprintPacket'; packet: SprintPacket }
  | { type: 'sprintReset' }
  | { type: 'knockbackApplied'; target: LivingEntityState; motionX: number; motionY: number; motionZ: number;
      sprintBonus: boolean; knockbackLevel: number }
  | { type: 'playerFell'; fromY: number };

export type PhysicsEvent = Action & { tick: number; timeMs: number; inputTimeMs?: number };
export interface SimulationOptions {
  world?: VoxelWorld;
  player?: LivingEntityState;
  entities?: LivingEntityState[];
  profile?: Partial<ServerPhysicsProfile>;
  fireballProfile?: Partial<FireballProfile>;
  disableRandomSpread?: boolean;
  creative?: boolean;
  block?: BlockState;
  readInput?: () => TickInput;
  entityInput?: (entity: LivingEntityState, tick: number) => MovementInput;
  seed?: number;
}

function consume(clicks: TickInput['attackClicks'], run: (time?: number) => void) {
  if (typeof clicks === 'number') {
    if (!Number.isSafeInteger(clicks) || clicks < 0) throw new RangeError('Expected nonnegative click count');
    for (let i = 0; i < clicks; i++) run();
  } else {
    clicks?.forEach(time => run(time));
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
  private nextEntityId = 1;
  private bowFromInput = false;
  readonly creative: boolean;
  block: BlockState;
  tickCount = 0;
  renderPartialTicks = 0;
  leftClickCounter = 0;
  rightClickDelayTimer = 0;
  private breakingBlock = false;
  target: MouseOver = { type: 'MISS' };
  private readonly random: () => number;
  private readonly listeners = new Set<(event: PhysicsEvent) => void>();
  private readonly readInput?: SimulationOptions['readInput'];
  private readonly entityInput?: SimulationOptions['entityInput'];

  constructor(options: SimulationOptions = {}) {
    this.world = options.world ?? new VoxelWorld();
    this.player = options.player ?? new LivingEntityState(0, 0, 0);
    this.entities = options.entities ?? [];
    this.profile = Object.freeze({ ...VANILLA_189_PROFILE, ...options.profile });
    for (const [key, value] of Object.entries(this.profile)) {
      if (key === 'wTapRequiresServerSprintReset' || key === 'snowballPlayerKnockback') {
        if (typeof value !== 'boolean') throw new RangeError('Invalid combat profile setting: ' + key);
        continue;
      }
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (key === 'knockbackFriction' && value === 0)
        || (['missPenaltyTicks', 'maxHurtResistantTime', 'powerLevel', 'punchLevel'].includes(key) && !Number.isSafeInteger(value))) {
        throw new RangeError('Invalid combat profile setting: ' + key);
      }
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
    this.block = options.block ?? SOLID_BLOCK;
    this.readInput = options.readInput;
    this.entityInput = options.entityInput;
    this.random = replayRandom(options.seed);
    this.shots = new ProjectileSystem(this, this.random, (event, time) => this.emit(event, time));
    this.player.isPlayer = true;
    for (const e of [this.player, ...this.entities]) {
      e.id = this.nextEntityId++;
      e.maxHurtResistantTime = this.profile.maxHurtResistantTime;
    }
  }

  get projectiles() { return this.shots.active; }

  throwSnowball(owner = this.player, time?: number) {
    return this.shots.shoot('snowball', owner, 0, time);
  }

  throwEnderPearl(owner = this.player, time?: number) {
    if (owner === this.player && this.creative) return null;
    return this.shots.shoot('ender_pearl', owner, 0, time);
  }

  launchFireball(owner = this.player, time?: number) {
    return this.shots.launch(owner, time);
  }

  startBowDraw() {
    const p = this.player;
    if (p.isUsingItem) return;
    this.bowFromInput = false;
    p.isDrawingBow = p.isUsingItem = true;
    p.bowChargeTicks = 0;
  }

  releaseBow() {
    const p = this.player;
    if (!p.isDrawingBow) return null;
    const charge = bowCharge(p.bowChargeTicks);
    this.bowFromInput = p.isDrawingBow = p.isUsingItem = false;
    p.bowChargeTicks = 0;
    return charge < BOW.minChargeThreshold ? null : this.shots.shoot('arrow', p, charge);
  }

  cancelBowDraw() {
    const p = this.player;
    if (!p.isDrawingBow) return false;
    this.bowFromInput = p.isDrawingBow = p.isUsingItem = false;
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

  private emit(action: Action, inputTimeMs?: number) {
    const event = { ...action, tick: this.tickCount, timeMs: this.tickCount * TICK_MS, inputTimeMs };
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

  private attack(time?: number) {
    if (this.leftClickCounter > 0) {
      this.emit({ type: 'attackMiss', reason: 'COOLDOWN' }, time);
      return;
    }
    const hit = this.target;
    if (hit.type === 'FIREBALL') {
      this.shots.deflect(hit.projectile, this.player, true, time);
      return;
    }
    if (hit.type !== 'ENTITY') {
      if (hit.type === 'BLOCK' && !this.creative) this.breakingBlock = true;
      if (hit.type === 'MISS' && !this.creative) this.leftClickCounter = this.profile.missPenaltyTicks;
      this.emit({ type: 'attackMiss', reason: hit.type }, time);
      return;
    }
    const result = attackEntity(this.player, hit.entity, this.world, this.profile, this.random);
    this.emit(result, time);
    if (result.type === 'attackHit' && result.fullHit) {
      const { target, sprintBonus, knockbackLevel } = result;
      const { motionX, motionY, motionZ } = target;
      this.emit({ type: 'knockbackApplied', target, motionX, motionY, motionZ, sprintBonus, knockbackLevel }, time);
    }
  }

  private use(input: TickInput, time?: number) {
    if (input.breakingBlock ?? this.breakingBlock) return;
    this.rightClickDelayTimer = PLACEMENT.rightClickDelayTicks;
    if (input.heldItem === 'snowball') this.throwSnowball(this.player, time);
    else if (input.heldItem === 'ender_pearl') this.throwEnderPearl(this.player, time);
    else if (input.heldItem === 'fireball') {
      if (this.fireballProfile.throwFromItem) this.launchFireball(this.player, time);
    } else if (input.heldItem === 'bow') {
      this.startBowDraw();
      this.bowFromInput = true;
    } else if (input.heldItem === 'sword') {
      this.player.isUsingItem = this.player.isBlocking = true;
      this.player.useTicks = COMBAT.swordBlockMaxUseTicks;
    } else {
      this.emit(placeBlock(this.world, this.target, [this.player, ...this.entities], this.block, this.creative), time);
    }
  }

  private handleClicks(input: TickInput) {
    const p = this.player;
    if (p.isDrawingBow) {
      if (this.bowFromInput && !input.useHeld && !input.useItem) this.releaseBow();
    } else if (p.isUsingItem) {
      if (!input.useHeld && !input.useItem) {
        p.isUsingItem = p.isBlocking = false;
        p.useTicks = 0;
      }
      // Even on the release tick both queues are discarded (§6.6).
    } else {
      consume(input.attackClicks, time => this.attack(time));
      consume(input.useClicks, time => this.use(input, time));
    }
    if (input.useHeld && !p.isUsingItem) {
      if (this.rightClickDelayTimer === 0) this.use(input);
      else if (!input.heldItem || input.heldItem === 'block') {
        const clicks = input.useClicks;
        if (!(typeof clicks === 'number' ? clicks : clicks?.length)) {
          this.emit({ type: 'blockPlaceFailed', reason: 'COOLDOWN' });
        }
      }
    }
    // handleBlockBreaking runs AFTER both press queues. Held LMB alone
    // must not suppress a use while the miss penalty prevents mining.
    if (!input.attackHeld) this.leftClickCounter = 0;
    this.breakingBlock = !this.creative && !!input.attackHeld && !p.isUsingItem
      && this.leftClickCounter === 0 && this.target.type === 'BLOCK';
  }

  private move(entity: LivingEntityState, input: MovementInput) {
    updateFov(entity);
    const grounded = entity.onGround;
    const edge = stepLivingMovement(entity, input, this.world, this.profile);
    if (edge) this.emit({ type: 'sneakEdgeClamp', entity, ...edge });
    if (entity === this.player && grounded && !entity.onGround && entity.posY < entity.prevPosY) {
      this.emit({ type: 'playerFell', fromY: entity.prevPosY });
    }
  }

  stepTick(input?: TickInput) {
    this.tickCount++;
    if (this.rightClickDelayTimer > 0) this.rightClickDelayTimer--;
    this.target = getMouseOver(this.world, this.player, this.entities, this.creative, this.profile, 1, this.projectiles);
    const keys = input ?? this.readInput?.() ?? {};
    if (this.leftClickCounter > 0) this.leftClickCounter--;
    this.handleClicks(keys);

    const p = this.player;
    if (p.isBlocking && --p.useTicks === 0) p.isBlocking = p.isUsingItem = false;
    this.move(p, keys);
    const packet = onUpdateWalkingPlayer(p);
    if (packet) {
      this.emit({ type: 'sprintPacket', packet });
      if (packet === 'STOP_SPRINTING') p.resetPending = true;
      else if (p.resetPending) {
        p.resetPending = false;
        this.emit({ type: 'sprintReset' });
      }
    }
    for (const e of this.entities) {
      if (!e.id) e.id = this.nextEntityId++;
      this.move(e, this.entityInput?.(e, this.tickCount) ?? {});
    }
    this.shots.tick();
    this.emit({ type: 'tick', target: this.target });
  }
}
