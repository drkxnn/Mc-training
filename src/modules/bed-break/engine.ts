import { loadout } from '../../core/ui/hotbar';
import {
  attackEntity, BLAST_GLASS, blockDamagePerTick, ENDSTONE, getMouseOver, HORIZONTAL, LivingEntityState,
  Mc189Simulation, OBSIDIAN, onUpdateWalkingPlayer, TICK_MS, VoxelWorld, WOOD_PLANKS, WOOL,
  type PhysicsEvent, type TickInput, type ToolType,
} from '../../core/physics/mc189';
import { Average, RoundRun, START, type AttemptGoal } from '../../core/render/roundRun';
import type { NormalizedInputEvent } from '../../core/types';

export const defenses = {
  wool: '1-Layer Wolle', wood: 'Holz + Wolle', endstone: 'Endstone + Wolle', butterfly: 'Butterfly / Obsidian',
};

export interface BedConfig {
  smartBotAi: boolean;
  mode: 'speed-break' | 'block-in-pressure';
  defense: keyof typeof defenses;
  shears: boolean;
  pickaxe: 'wood' | 'stone' | 'iron' | 'diamond' | 'none';
  axe: 'wood' | 'stone' | 'iron' | 'diamond' | 'none';
  efficiency: number;
  haste: number;
  rushSeconds: number;
  goal: AttemptGoal;
}

export const defaults: BedConfig = {
  smartBotAi: false,
  mode: 'speed-break', defense: 'wool', shears: true, pickaxe: 'diamond', axe: 'iron',
  efficiency: 0, haste: 0, rushSeconds: 8, goal: 10,
};

export function base(defense: BedConfig['defense']) {
  const world = new VoxelWorld().fillBox({ x: -6, y: 0, z: -11 }, { x: 7, y: 0, z: 9 }, START);
  world.setBed(0,1,3,'east');
  const core = { wool: WOOL, wood: WOOD_PLANKS, endstone: ENDSTONE, butterfly: OBSIDIAN }[defense];
  for (let x = -2; x <= 3; x++) for (let z = 1; z <= 5; z++) for (let y = 1; y <= 3; y++) {
    const depth = Math.min(Math.abs(x), Math.abs(x-1)) + Math.abs(z-3) + y-1;
    if (depth === 1) world.setBlock(x,y,z,core);
    if (depth === 2 && defense !== 'wool') {
      const wing = defense === 'butterfly' && (x < 0 || x > 1);
      world.setBlock(x,y,z,wing ? (y === 2 ? BLAST_GLASS : ENDSTONE) : WOOL);
    }
  }
  return world;
}

export class BedRun extends RoundRun {
  get hotbar() { return loadout(this.items, this.slot + 1, [,,,this.blocks]); }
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

  constructor(readonly config: BedConfig, read: () => TickInput) {
    super('bed-break', read);
    this.reset();
  }

  get pressure() { return this.config.mode === 'block-in-pressure'; }
  get rushIn() { return Math.max(0, this.config.rushSeconds * 20 - this.sim.tickCount); }
  get items(): (ToolType | 'block')[] {
    const { shears, pickaxe, axe } = this.config;
    return [shears ? 'shears' : 'hand', pickaxe === 'none' ? 'hand' : 'pickaxe_' + pickaxe as ToolType,
      axe === 'none' ? 'hand' : 'axe_' + axe as ToolType, 'block'];
  }

  protected arena() {
    this.slot = this.pressure ? 3 : 0;
    this.secured = this.broken = false;
    this.blocks = 24;
    this.switchLoss = this.airLoss = 0;
    this.clearProgress();
    const single = this.config.defense === 'wool';
    const player = new LivingEntityState(0.5, 1, single ? 1.5 : 0.5, true);
    player.pitch = player.prevPitch = single ? 40 : 27;
    const bot = new LivingEntityState(0.5, 1, -9.5, true);
    bot.isPlayer = true;
    return new Mc189Simulation({
      player, world: base(this.config.defense), entities: this.pressure ? [bot] : [], block: WOOL,
      profile: { simulatedPingMs: this.ping }, efficiencyLevel: this.config.efficiency, hasteLevel: this.config.haste,
      smartBotAi: this.config.smartBotAi,
      botActive: (_, tick) => tick > this.config.rushSeconds * 20,
      entityInput: (_, tick) => {
        if (tick <= this.config.rushSeconds * 20) return {};
        const dx = player.posX - bot.posX, dz = player.posZ - bot.posZ;
        bot.yaw = Math.atan2(-dx,dz) * 180 / Math.PI;
        bot.pitch = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1, Math.hypot(dx,dz)) * 180 / Math.PI;
        return { sprint: true, moveForward: 1, jump: bot.isCollidedHorizontally };
      },
    });
  }

  onInput(e: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (e.kind === 'up') return;
    const i = ['hotbar1','hotbar2','hotbar3','hotbar4'].findIndex(action => action === e.action);
    if (i >= 0) this.slot = i;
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
    if (!bot || this.rushIn > 0) return false;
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
      if (e.isBed) this.recorder.annotate({ bedBreakTicks: e.tick });
    }
  }

  protected step(keys: TickInput) {
    const { sim } = this;
    const item = this.items[this.slot];
    const canMine = !this.pressure || this.secured;
    const clicks = keys.useClicks;
    const grounded = sim.player.onGround;
    const lostMiningTicks = this.activeSlot !== this.slot ? this.progressTicks : 0;
    if (lostMiningTicks) {
      this.switchLoss += lostMiningTicks;
      this.clearProgress();
    }
    const hit = this.interrupted();
    sim.stepTick(hit ? {} : {
      ...keys, heldItem: item, attackHeld: canMine && keys.attackHeld, attackClicks: canMine ? keys.attackClicks : 0,
      useClicks: typeof clicks === 'number' ? Math.min(this.blocks, clicks) : clicks?.slice(0, this.blocks),
      useHeld: this.blocks > 0 && keys.useHeld,
    });
    if (hit) this.recorder.annotate({ rushHit: true });
    if (lostMiningTicks) this.recorder.annotate({ lostMiningTicks });
    const pos = sim.breaking.progress?.blockPos;
    const block = pos && sim.world.getBlock(pos.x,pos.y,pos.z);
    if (block && pos) this.miningTick(pos, grounded,
      blockDamagePerTick(block, { ...sim.loadout, toolType: item === 'block' ? 'hand' : item }));
    else this.clearProgress();
    if (this.pressure && !this.secured && this.covered()) {
      this.secured = true;
      this.recorder.annotate({ blockIn: true });
    }
    if (!this.broken && !hit && sim.player.posY > -4) return;
    const ticks = sim.tickCount;
    if (this.broken) {
      this.times.add(ticks);
      this.best = Math.min(this.best ?? Infinity, ticks);
    }
    this.totalSwitch += this.switchLoss;
    this.totalAir += this.airLoss;
    this.record(this.broken, this.broken ? 'Bett zerstört · ' + ticks + ' T / ' + ticks*TICK_MS + ' ms'
      : hit ? 'Bot-Treffer' : 'Ins Void gefallen',
      { ticks, blockIn: this.secured, switchLossTicks: this.switchLoss, airLossTicks: this.airLoss, hit });
    if (this.attempts === this.config.goal) this.done = true;
    else this.reset();
  }

  result(startedAt: string) {
    return this.summary(startedAt, {
      ...this.config, endless: this.config.goal === 'endless', switchLossTicks: this.totalSwitch,
      airLossTicks: this.totalAir, ...(this.best && { bestTicks: this.best, avgBedMs: this.times.value! * TICK_MS }),
    }, null);
  }
}
