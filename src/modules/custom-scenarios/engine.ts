import { loadout } from '../../core/ui/hotbar';
import { type SmartBotSkill, AxisAlignedBB, LivingEntityState, TICK_MS, type PhysicsEvent, type ProjectileState, type TickInput, type Vec3 } from '../../core/physics/mc189';
import { RoundRun } from '../../core/render/roundRun';
import type { RenderTargetBox } from '../../core/render/mc189Renderer';
import { createArena, spawn } from '../../core/scenarios/arena';
import { gridCapacity, gridDimensions } from '../../core/scenarios/validator';
import type { DrillBlueprintV1, Zone } from '../../core/scenarios/schema';
import type { NormalizedInputEvent } from '../../core/types';

function bounds({ min, max }: Zone) {
  return new AxisAlignedBB(min.x, min.y, min.z, max.x, max.y, max.z);
}

export function gridBox(grid: NonNullable<DrillBlueprintV1['entities']['gridTargets']>, i: number) {
  const { size, zone: { min } } = grid;
  const [nx, ny] = gridDimensions(grid);
  const x = min.x + i % nx * size, y = min.y + Math.floor(i / nx) % ny * size;
  const z = min.z + Math.floor(i / nx / ny) * size;
  return new AxisAlignedBB(x, y, z, x + size, y + size, z + size);
}

export class ScenarioRunner extends RoundRun {
  get hotbar() {
    return loadout(this.blueprint.loadout.items.map(i => i === 'water_bucket' && !this.sim.bucketFull ? 'empty_bucket' : i), this.slot);
  }
  private startedAtTick?: number;
  private brokenBed = false;
  get timing() { return this.startedAtTick !== undefined; }
  get elapsedTicks() { return this.ticks - (this.startedAtTick ?? this.ticks); }
  override get progress() { return { elapsedMs: this.elapsedTicks * TICK_MS, hits: this.wins }; }
  slot = 1;
  private targets = new Map<number, RenderTargetBox>();
  private cursor = 0;
  private impacts = new Map<ProjectileState, Vec3>();
  private hits = new Map<LivingEntityState, number>();
  private successes = 0;
  private mistakes = 0;
  private airborne = false;
  private landed = 0;
  private pearl = false;

  constructor(readonly blueprint: DrillBlueprintV1, read: () => TickInput, readonly smartBotAi = true,
    readonly smartBotSkill: SmartBotSkill = 'advanced') {
    super('custom-scenarios', read);
    if ((blueprint.rules.timerStart ?? 'immediate') === 'immediate') this.startedAtTick = 0;
    this.reset();
  }

  get hasValidAttempt() { return this.elapsedTicks > 0; }

  override restartAttempt() {
    this.startedAtTick = (this.blueprint.rules.timerStart ?? 'immediate') === 'immediate' ? this.ticks : undefined;
    this.cursor = 0;
    this.impacts.clear();
    super.restartAttempt();
  }

  protected arena() {
    this.slot = this.blueprint.loadout.startSlot;
    this.hits.clear();
    this.brokenBed = false;
    this.targets.clear();
    this.refill();
    this.airborne = this.pearl = false;
    this.landed = 0;
    return createArena(this.blueprint, this.ping, true, this.smartBotAi, this.smartBotSkill);
  }

  private refill() {
    const grid = this.blueprint.entities.gridTargets;
    if (!grid) return;
    while (this.targets.size < grid.count) {
      const i = this.cursor++ % gridCapacity(grid);
      if (this.targets.has(i)) continue;
      this.targets.set(i, { id: String(i), box: gridBox(grid, i) });
    }
  }

  getTargetBoxes() {
    const boxes = [...this.targets.values()];
    const zone = this.blueprint.rules.goalZone;
    if (zone) boxes.push({ id: 'goal', box: bounds(zone), wireframeOnly: true, edgeColor: 0x209660 });
    return boxes;
  }

  onInput(e: Pick<NormalizedInputEvent, 'action' | 'kind'>) {
    if (e.kind === 'up' || !e.action?.startsWith('hotbar')) return;
    const slot = Number(e.action.slice(6));
    if (slot === this.slot || !this.blueprint.loadout.items[slot - 1]) return;
    this.sim.cancelBowDraw();
    this.sim.player.isBlocking = this.sim.player.isUsingItem = false;
    this.slot = slot;
  }

  protected event(e: PhysicsEvent) {
    const { player } = this.sim;
    const score = this.blueprint.rules.scoreOn;
    if (e.type === 'blockPlaced' && this.blueprint.rules.timerStart === 'first_block_placed')
      this.startedAtTick ??= this.ticks;
    if (e.type === 'blockBroken' && e.isBed && score === 'bed_break') this.brokenBed = true;
    if (e.type === 'attackHit') {
      this.hits.set(e.target, e.tick);
      if (score === 'entity_hit') this.successes++;
    }
    if (e.type === 'attackMiss' && e.reason !== 'COOLDOWN' && score === 'entity_hit') this.mistakes++;
    if (e.type === 'projectileHitBlock' || e.type === 'projectileHitEntity') {
      if (e.projectile.owner !== player) return;
      this.impacts.set(e.projectile, e.hitVec);
      if (e.type === 'projectileHitEntity' && e.target instanceof LivingEntityState && e.target !== player) {
        this.hits.set(e.target, e.tick);
        if (score === 'entity_hit') this.successes++;
      } else if (score === 'entity_hit') this.mistakes++;
    }
    if (e.type === 'fireballExploded' && e.projectile.owner === player) {
      for (const bot of this.sim.entities) {
        if (Math.hypot(bot.posX - e.position.x, bot.posY - e.position.y, bot.posZ - e.position.z) < e.radius)
          this.hits.set(bot, e.tick);
      }
    }
    if (e.type === 'fireballDeflected' && e.ownerId === player.id && e.previousOwnerId !== player.id &&
        score === 'fireball_deflect') this.successes++;
    if (e.type === 'enderPearlTeleport' && e.target === player && score === 'pearl_land_zone') this.pearl = true;
  }

  private checkShot(p: ProjectileState, end: Vec3) {
    const start = { x: p.prevPosX, y: p.prevPosY, z: p.prevPosZ };
    let nearest = Infinity, id = -1;
    for (const [i, { box }] of this.targets) {
      const distance = box.contains(start) ? 0 : box.calculateIntercept(start, end)?.distance;
      if (distance !== undefined && distance < nearest) {
        nearest = distance;
        id = i;
      }
    }
    if (id < 0) return false;
    this.targets.delete(id);
    this.successes++;
    this.refill();
    this.recorder.annotate({ gridHit: true });
    return true;
  }

  protected step(keys: TickInput) {
    const { rules, loadout, world, entities } = this.blueprint;
    const { sim } = this;
    const p = sim.player;
    const item = loadout.items[this.slot - 1];
    if (p.isDrawingBow && !keys.useHeld && p.bowChargeTicks < ({ free: 3, half: 10, full: 20 }[loadout.bowDrawRule ?? 'free'])) {
      sim.cancelBowDraw();
      this.feedback = 'Bogen länger spannen';
    }
    const input = loadout.allowMovement === false
      ? { useHeld: keys.useHeld, useClicks: keys.useClicks, attackHeld: keys.attackHeld, attackClicks: keys.attackClicks }
      : keys;
    this.impacts.clear();
    sim.stepTick({ ...input, heldItem: item === 'blocks' ? 'block' : item });
    const spawnPos = world.playerSpawn;
    if (rules.timerStart === 'leave_spawn_zone' && (Math.floor(p.posX) !== Math.floor(spawnPos.x)
      || Math.floor(p.posZ) !== Math.floor(spawnPos.z))) this.startedAtTick ??= this.ticks;
    for (const shot of new Set([...sim.projectiles, ...this.impacts.keys()])) {
      const end = this.impacts.get(shot);
      const expired = shot.ticksExisted >= 240 || shot.posY < world.voidY;
      if (shot.owner === p && shot.type !== 'ender_pearl' && rules.scoreOn === 'target_box_hit') {
        if (this.checkShot(shot, end ?? { x: shot.posX, y: shot.posY, z: shot.posZ })) sim.removeProjectile(shot);
        else if (end || expired) this.mistakes++;
      }
      if (end || expired) sim.removeProjectile(shot);
    }
    sim.entities.forEach((bot, i) => {
      if (bot.posY > world.voidY) return;
      if (rules.scoreOn === 'entity_void_kill' && sim.tickCount - (this.hits.get(bot) ?? -Infinity) <= 100) this.successes++;
      this.hits.delete(bot);
      sim.entities[i] = spawn(entities.bots[i].spawn);
    });
    let reset = p.posY <= world.voidY;
    if (reset) {
      if (rules.onPlayerFall === 'fail_attempt') this.record(false, 'Ins Void gefallen', {});
      else this.feedback = 'Zurück am Start';
    } else {
      this.airborne ||= !p.onGround;
      this.landed = p.onGround ? this.landed + 1 : 0;
      const inZone = !rules.goalZone || bounds(rules.goalZone).expand(1e-6).contains({ x: p.posX, y: p.posY, z: p.posZ });
      const onGoal = p.onGround && (rules.goalZone ? inZone :
        sim.world.getBlock(Math.floor(p.posX), Math.floor(p.posY) - 1, Math.floor(p.posZ))?.goal);
      if (this.brokenBed || (rules.scoreOn === 'goal_reached' && onGoal)) {
        this.record(true, this.brokenBed ? 'Bett abgebaut' : 'Ziel erreicht', {});
        reset = true;
      } else if ((this.pearl && p.onGround) || (rules.scoreOn === 'clutch_survive' && this.airborne && this.landed >= 4)) {
        this.record(inZone, inZone ? 'Sicher gelandet' : 'Zielzone verfehlt', {});
        reset = true;
      }
    }
    const goal = rules.mode === 'target_count' ? rules.targetCount! : Infinity;
    for (let i = 0; i < this.successes && this.wins < goal; i++) this.record(true, 'Treffer', {});
    for (let i = 0; i < this.mistakes; i++) this.record(false, 'Verfehlt', {});
    this.successes = this.mistakes = 0;
    this.done = this.wins >= goal || (rules.mode === 'timed' && this.elapsedTicks * TICK_MS >= rules.durationSec! * 1000);
    if (!this.done && reset) this.reset();
  }

  result(startedAt: string) {
    const { rules, id } = this.blueprint;
    const result = this.summary(startedAt, { scenarioId: id, smartBotAi: !!this.sim.botAi, scoreOn: rules.scoreOn,
      goal: rules.mode === 'timed' ? rules.durationSec + 's' : rules.mode === 'target_count' ? rules.targetCount! : 'endless',
      timerStart: rules.timerStart ?? 'immediate', endless: rules.mode === 'endless',
      simulatedPingMs: this.sim.profile.simulatedPingMs }, null);
    result.durationMs = this.progress.elapsedMs;
    if (this.startedAtTick) {
      const offset = this.startedAtTick * TICK_MS;
      result.events = result.events?.map(e => ({ ...e, timestamp: Math.max(0, e.timestamp - offset) }));
    }
    return result;
  }
}
