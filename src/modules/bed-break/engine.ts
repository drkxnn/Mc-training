import { loadout } from '../../core/ui/hotbar';
import { BedInterceptor } from './intercept';
import {
  type SmartBotSkill, attackEntity, clamp, wrapAngleTo180, BLAST_GLASS, blockDamagePerTick, ENDSTONE, getMouseOver, HORIZONTAL, LivingEntityState,
  Mc189Simulation, OBSIDIAN, onUpdateWalkingPlayer, TICK_MS, VoxelWorld, WOOD_PLANKS, WOOL,
  type PhysicsEvent, type TickInput, type ToolType,
} from '../../core/physics/mc189';
import { Average, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';
import type { NormalizedInputEvent } from '../../core/types';

export const defenses = {
  wool: '1-Layer Wolle', planks: '1-Layer Holz', wood: 'Holz + Wolle', endstone: 'Endstone + Wolle',
  triple: 'Endstone + Holz + Wolle', butterfly: 'Butterfly · Endstone, Glas und Wolle',
  obsidian: 'Obsidian + Wolle', random: 'Zufällig',
};
type Defense = Exclude<keyof typeof defenses, 'random'>;
const layers = {
  wool: [WOOL], planks: [WOOD_PLANKS], wood: [WOOD_PLANKS, WOOL], endstone: [ENDSTONE, WOOL],
  triple: [ENDSTONE, WOOD_PLANKS, WOOL], butterfly: [ENDSTONE, WOOL], obsidian: [OBSIDIAN, WOOL],
};
const variants = Object.keys(layers) as Defense[];

export const tiers = { wood: 'Holz', stone: 'Stein', iron: 'Eisen', diamond: 'Diamant' };
type Tier = keyof typeof tiers;

export interface BedConfig {
  smartBotAi: boolean;
  smartBotSkill?: SmartBotSkill;
  mode: 'speed-break' | 'block-in-pressure';
  defense: keyof typeof defenses;
  shears: boolean;
  pickaxe: Tier | 'none';
  axe: Tier | 'none';
  efficiency: number;
  haste: number;
  botDelaySec: number;
  rushSeconds?: number;
  spawnMode?: 'distance' | 'high_island';
  distance: number;
  height: number;
  goal: AttemptGoal;
}

const defaultTools = { shears: true, pickaxe: 'diamond', axe: 'iron' } as const;

export const defaults: BedConfig = {
  smartBotAi: true, smartBotSkill: 'advanced',
  mode: 'speed-break', defense: 'wool', ...defaultTools,
  efficiency: 0, haste: 0, botDelaySec: 3, distance: 14, height: 7, goal: 'endless',
};

// Older callers without a spawn mode start at the mining position.
export const trainingDefaults: BedConfig = { ...defaults, spawnMode: 'distance' };

// Old playlists may omit tools or explicitly disable individual slots.
export function withBedTools(config: BedConfig) {
  const tier = (value: BedConfig['pickaxe'], fallback: Tier): Tier =>
    value !== 'none' && Object.hasOwn(tiers, value) ? value : fallback;
  return { ...config, shears: true, pickaxe: tier(config.pickaxe, defaultTools.pickaxe), axe: tier(config.axe, defaultTools.axe) };
}

export function base(defense: Defense) {
  const world = new VoxelWorld().fillBox({ x: -6, y: 0, z: -6 }, { x: 7, y: 0, z: 9 }, START);
  world.setBed(0,1,3,'east');
  const shell = layers[defense];
  for (let x = -3; x <= 4; x++) for (let z = 0; z <= 6; z++) for (let y = 1; y <= 4; y++) {
    const depth = Math.min(Math.abs(x), Math.abs(x-1)) + Math.abs(z-3) + y-1;
    if (!depth || depth > shell.length) continue;
    const wing = defense === 'butterfly' && depth === 2 && (x < 0 || x > 1);
    world.setBlock(x,y,z,wing ? (y === 2 ? BLAST_GLASS : ENDSTONE) : shell[depth-1]);
  }
  return world;
}

export class BedRun extends RoundRun {
  get hotbar() { return loadout(this.items, this.slot + 1, [,,,this.blocks]); }
  defense: Defense = 'wool';
  startTick?: number;
  private activeTicks = 0;
  private startLine = 0;
  slot = 0;
  blocks = 0;
  secured = false;
  switchLoss = 0;
  airLoss = 0;
  totalSwitch = 0;
  totalAir = 0;
  readonly times = new Average();
  best?: number;
  private broken = false;
  private progressTicks = 0;
  private activeSlot = 0;
  private groundedDamage = 0;
  private previousTarget = '';
  private idealTicks = 0;

  readonly config: ReturnType<typeof withBedTools>;

  constructor(config: BedConfig, read: () => TickInput) {
    super('bed-break', read);
    this.config = withBedTools(config);
    this.reset();
  }

  get botDistance() {
    const { player, entities: [bot] } = this.sim;
    return bot ? Math.hypot(bot.posX-player.posX, bot.posY-player.posY, bot.posZ-player.posZ) : 0;
  }
  get pressure() { return this.config.mode === 'block-in-pressure'; }
  get started() { return this.startTick !== undefined; }
  get elapsed() { return this.startTick === undefined ? 0 : this.sim.tickCount - this.startTick; }
  get progress() { return { elapsedMs: this.activeTicks * TICK_MS, hits: this.wins }; }
  private get delay() { return Math.round((this.config.rushSeconds ?? this.config.botDelaySec) * 20); }
  get rushIn() { return Math.max(0, this.delay - this.elapsed); }

  private checkStart(tick: number, p: LivingEntityState) {
    if (!this.started && (this.config.spawnMode === 'high_island' ? !p.onGround : p.posZ >= this.startLine))
      this.startTick = tick;
    if (!this.config.spawnMode) return tick > this.delay;
    return this.startTick !== undefined && tick - this.startTick >= this.delay;
  }
  get items(): (ToolType | 'block' | 'sword')[] {
    const { pickaxe, axe } = this.config;
    return ['shears', `pickaxe_${pickaxe}`, `axe_${axe}`, 'block', 'sword', 'hand', 'hand', 'hand', 'hand'];
  }

  protected arena() {
    this.slot = this.pressure ? 3 : 0;
    this.secured = this.broken = false;
    this.blocks = 24;
    this.switchLoss = this.airLoss = 0;
    this.clearProgress();
    const { spawnMode, distance, height, defense } = this.config;
    this.defense = defense === 'random' ? variants[Math.floor(Math.random()*variants.length)] : defense;
    const world = base(this.defense);
    const depth = layers[this.defense].length;
    const high = spawnMode === 'high_island';
    const z = high ? -5.5 : spawnMode ? 3.5 - distance : 2.5 - depth;
    this.startTick = spawnMode ? undefined : 0;
    this.startLine = Math.floor(z) + 1;
    if (high) {
      world.fillBox({ x: -1, y: height, z: -7 }, { x: 1, y: height, z: -5 }, START);
    } else if (spawnMode) {
      world.fillBox({ x: -1, y: 0, z: this.startLine-3 }, { x: 1, y: 0, z: -7 }, START);
      world.fillBox({ x: -1, y: 0, z: this.startLine }, { x: 1, y: 0, z: this.startLine },
        { ...START, surface: 'no_place' });
    } else {
      world.fillBox({ x: -6, y: 0, z: -11 }, { x: 7, y: 0, z: -7 }, START);
    }
    const player = new LivingEntityState(.5, high ? height + 1 : 1, z, true);
    player.pitch = player.prevPitch = high ? 44 : spawnMode ? 8 : depth === 1 ? 40 : 27;
    const bot = spawnMode ? new LivingEntityState(6.5, 1, -2.5, true) : new LivingEntityState(.5, 1, -9.5, true);
    if (spawnMode) bot.prevYaw = bot.yaw = 90;
    bot.isPlayer = true;
    bot.heldItem = 'sword';
    const routeToBridge = () => player.posZ < -6 && Math.abs(bot.posX - .5) > .7;
    const interceptor = new BedInterceptor();
    return new Mc189Simulation({
      player, world, entities: this.pressure ? [bot] : [], block: WOOL,
      profile: { simulatedPingMs: this.ping }, efficiencyLevel: this.config.efficiency, hasteLevel: this.config.haste,
      smartBotAi: this.config.smartBotAi, smartBotSkill: this.config.smartBotSkill,
      botActive: (_, tick) => this.checkStart(tick, player) && !routeToBridge(),
      botSteering: (actor, input, tick) => interceptor.steer(world, actor, player, input, tick),
      entityInput: (_, tick) => {
        if (!this.checkStart(tick, player)) return {};
        // Enter the narrow spawn bridge through its mouth, never across the void.
        const approach = routeToBridge();
        const dx = (approach ? .5 : player.posX) - bot.posX;
        const dz = (approach ? -5 : player.posZ) - bot.posZ;
        const turn = wrapAngleTo180(Math.atan2(-dx,dz) * 180 / Math.PI - bot.yaw);
        const pitch = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1, Math.hypot(dx,dz)) * 180 / Math.PI;
        return { yaw: bot.yaw + clamp(turn, -22, 22), pitch: bot.pitch + clamp(pitch-bot.pitch, -22, 22),
          sprint: true, moveForward: Math.abs(turn) < 60 ? 1 : 0, jump: bot.isCollidedHorizontally };
      },
    });
  }

  onInput(e: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (e.kind === 'up' || !e.action?.startsWith('hotbar')) return;
    const slot = Number(e.action.slice(6)) - 1;
    if (this.items[slot]) this.slot = slot;
  }

  private covered() {
    const { world, player } = this.sim;
    const x = Math.floor(player.posX), z = Math.floor(player.posZ);
    if (player.posY !== 1 || !world.isPlaced(x,3,z)) return false;
    let sides = 0, defense = false;
    for (const d of Object.values(HORIZONTAL)) {
      const a = x+d.x, b = z+d.z;
      if (world.isPlaced(a,1,b) && world.isPlaced(a,2,b)) sides++;
      else if (world.getBlock(a,1,b)?.hardness !== undefined && !world.isPlaced(a,1,b)) defense = true;
    }
    return sides === 3 && defense;
  }

  private interrupted() {
    const { sim } = this;
    const { player, entities: [bot] } = sim;
    if (!bot || !this.started || this.rushIn > 0) return false;
    if (sim.botAi) return !!sim.botAi.attack(sim, bot);
    onUpdateWalkingPlayer(bot);
    if (getMouseOver(sim.world, bot, [player], false, sim.profile).type !== 'ENTITY') return false;
    return sim.applyServerVelocity(player, 'set', () =>
      attackEntity(bot, player, sim.world, sim.profile)).type === 'attackHit';
  }

  private clearProgress() {
    this.progressTicks = this.groundedDamage = this.idealTicks = 0;
    this.previousTarget = '';
  }

  // Replay the same mining ticks with ground speed to isolate the airborne penalty.
  private miningTick(pos: {x:number; y:number; z:number}, grounded: boolean, damage: number) {
    const target = [pos.x,pos.y,pos.z].join(',');
    if (this.previousTarget !== target) this.clearProgress();
    this.previousTarget = target;
    this.activeSlot = this.slot;
    this.progressTicks++;
    this.groundedDamage = Math.fround(this.groundedDamage + damage);
    if (!this.idealTicks && this.groundedDamage >= 1) this.idealTicks = this.progressTicks;
    if (!grounded && !this.idealTicks) this.recorder.annotate({ miningAirborne: true });
    if (this.idealTicks && this.progressTicks > this.idealTicks) this.airLoss++;
  }

  protected event(e: PhysicsEvent) {
    if (e.type === 'blockPlaced') this.blocks--;
    if (e.type === 'blockBroken') {
      this.broken = e.isBed;
      this.miningTick(e.blockPos, this.sim.player.onGround,
        blockDamagePerTick(e.block, { ...this.sim.loadout, toolType: e.toolType }));
      this.clearProgress();
      if (e.isBed) this.recorder.annotate({ bedBreakTicks: this.elapsed });
    }
  }

  protected step(keys: TickInput) {
    const { sim } = this;
    const item = this.items[this.slot];
    // Cover is a tactic and a replay metric. Only the start line gates mining.
    const mining = keys.attackHeld || (typeof keys.attackClicks === 'number' ? keys.attackClicks : keys.attackClicks?.length)
      || keys.attackClicksThisTick;
    const canUse = this.started && !mining && (item === 'sword' || (item === 'block' && this.blocks > 0));
    const clicks = canUse ? keys.useClicks : 0;
    const grounded = sim.player.onGround;
    const lostMiningTicks = this.activeSlot !== this.slot ? this.progressTicks : 0;
    if (lostMiningTicks) {
      this.switchLoss += lostMiningTicks;
      this.clearProgress();
    }
    const before = this.elapsed;
    sim.stepTick({
      ...keys, heldItem: item, attackHeld: this.started && keys.attackHeld,
      attackClicks: this.started ? keys.attackClicks : 0,
      useClicks: item !== 'block' ? clicks : typeof clicks === 'number' ? Math.min(this.blocks, clicks) : clicks?.slice(0, this.blocks),
      useHeld: canUse && keys.useHeld, useItem: canUse && keys.useItem,
    });
    this.checkStart(sim.tickCount, sim.player);
    this.activeTicks += this.elapsed - before;
    const hit = !this.broken && this.interrupted();
    if (hit) this.recorder.annotate({ rushHit: true });
    if (lostMiningTicks) this.recorder.annotate({ lostMiningTicks });
    const pos = sim.breaking.progress?.blockPos;
    const block = pos && sim.world.getBlock(pos.x,pos.y,pos.z);
    if (block && pos) this.miningTick(pos, grounded,
      blockDamagePerTick(block, { ...sim.loadout, toolType: item === 'block' || item === 'sword' ? 'hand' : item }));
    else this.clearProgress();
    if (this.pressure && !this.secured && this.covered()) {
      this.secured = true;
      this.recorder.annotate({ blockIn: true });
    }
    if (!this.broken && !hit && sim.player.posY > -4) return;
    const ticks = this.elapsed;
    if (this.broken) {
      this.times.add(ticks);
      this.best = Math.min(this.best ?? Infinity, ticks);
    }
    this.totalSwitch += this.switchLoss;
    this.totalAir += this.airLoss;
    this.record(this.broken, this.broken ? 'Bett zerstört · ' + ticks + ' T / ' + ticks*TICK_MS + ' ms'
      : hit ? 'Bot-Treffer' : 'Ins Void gefallen',
      { ticks, defense: this.defense, blockIn: this.secured, switchLossTicks: this.switchLoss, airLossTicks: this.airLoss, hit });
    if (this.attempts === this.config.goal) this.done = true;
    else this.reset();
  }

  result(startedAt: string) {
    const result = this.summary(startedAt, {
      ...this.config, endless: this.config.goal === 'endless', switchLossTicks: this.totalSwitch,
      airLossTicks: this.totalAir, ...(this.best && { bestTicks: this.best, avgBedMs: this.times.value! * TICK_MS }),
    }, null);
    return { ...result, durationMs: this.progress.elapsedMs };
  }
}
