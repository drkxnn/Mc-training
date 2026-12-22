import { loadout } from '../../core/ui/hotbar';
import { soundEngine } from '../../core/audio/soundEngine';
import {
  LivingEntityState, Mc189Simulation, snapshotGhost, TICK_MS, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { clock, RoundRun } from '../../core/render/roundRun';
import type { KeybindConfig, NormalizedInputEvent } from '../../core/types';
import { buildCourse, courses, courseSpawn, WALL, type Course, type CourseId, type Item, type Platform } from './courses';
import { CourseRecords } from './records';

export interface ParkourConfig {
  course: CourseId;
  mode: 'timed' | 'endless';
  showPbGhost: boolean;
  practiceSegment?: number;
}

export const defaults: ParkourConfig = { course: 'classic-speed', mode: 'endless', showPbGhost: true };
export const slots: Item[] = ['block', 'ladder', 'water_bucket', 'tnt'];
export const names = { block: 'Blöcke', ladder: 'Leiter', water_bucket: 'Wasser', tnt: 'TNT' };

export function resetKeys(keys: KeybindConfig) {
  const checkpoint = [...'CTVBFGHJKLZXNMYUIOPQWASDER'].map(k => 'Key' + k).find(k => !Object.values(keys).includes(k))!;
  return [checkpoint, keys.restartRun];
}

export { clock };

function onPad(p: LivingEntityState, [x,y,z,w,l]: Platform) {
  return p.onGround && p.posY === y + 1 && p.posX >= x && p.posX < x+w && p.posZ >= z && p.posZ < z+l;
}

export class ParkourRun extends RoundRun {
  get hotbar() { return loadout(slots, slots.indexOf(this.item) + 1, slots.map(s => this.stock[s] ?? 0)); }
  readonly course: Course;
  checkpoint = 0;
  falls = 0;
  wallFalls = 0;
  restarts = 0;
  elapsed = 0;
  running = false;
  splitDelta?: number;
  lastTime?: number;
  splits: number[] = [];
  stock: Partial<Record<Item, number>> = {};
  item: Item = 'block';
  achieved = false;
  private attached = false;
  private failedDrop = false;
  private segmentStart = 0;
  private fastest?: number;

  constructor(readonly config: ParkourConfig, read: () => TickInput, readonly keys = ['KeyC', 'KeyR'],
    readonly records = new CourseRecords(config.course)) {
    super('parkour-trainer', read);
    this.course = courses[config.course];
    this.checkpoint = this.practice ?? 0;
    this.reset();
  }

  get hasValidAttempt() { return this.running || this.attempts > 0 || this.restarts > 0; }
  get segment() { return this.course.segments[this.checkpoint]; }
  get practice() {
    const index = this.config.practiceSegment;
    return this.config.mode === 'endless' && index !== undefined && this.course.segments[index] ? index : undefined;
  }
  private get origin() { return this.checkpoint ? this.course.segments[this.checkpoint-1].target : this.course.start; }

  private refill() {
    this.stock = { ...this.segment.stock };
    this.item = slots.find(s => this.stock[s]) ?? 'block';
    this.achieved = this.attached = this.failedDrop = false;
  }

  protected arena() {
    this.refill();
    const { x, y, z, yaw } = courseSpawn(this.course, this.checkpoint);
    const player = new LivingEntityState(x, y, z, true);
    player.prevYaw = player.yaw = yaw;
    player.pitch = player.prevPitch = 18;
    return new Mc189Simulation({ world: buildCourse(this.course), player, profile: { simulatedPingMs: this.ping },
      tntProfile: { selfDamage: 2 } });
  }

  private restart(manual = false) {
    this.checkpoint = this.practice ?? 0;
    this.elapsed = this.segmentStart = 0;
    this.running = false;
    this.splitDelta = undefined;
    this.splits = [];
    this.records.restart();
    if (manual) super.restartAttempt();
    else this.reset();
  }

  override restartAttempt() {
    this.restarts++;
    this.restart(true);
    this.feedback = 'Neustart';
  }

  onInput(e: Pick<NormalizedInputEvent, 'action' | 'kind' | 'code'>) {
    if (e.kind === 'up' || this.done) return;
    if (e.code === this.keys[1]) {
      this.restartAttempt();
    } else if (e.code === this.keys[0]) {
      this.reset();
      this.feedback = 'Zurück zu CP ' + this.checkpoint;
    } else {
      const slot = slots.find((_, i) => e.action === 'hotbar' + (i + 1));
      if (slot && this.stock[slot] !== undefined) this.item = slot;
    }
  }

  getGhostPose() {
    if (!this.config.showPbGhost || !this.running || this.practice !== undefined) return null;
    return this.records.pose(Math.max(0, this.elapsed - 1 + this.sim.renderPartialTicks));
  }

  protected event(e: PhysicsEvent) {
    const req = this.segment.requirement;
    if (e.type === 'blockPlaced') {
      this.stock[this.item] = (this.stock[this.item] ?? 1) - 1;
      const hit = this.sim.target;
      if (req === 'extension' && hit.type === 'BLOCK' && hit.blockPos.y === e.blockPos.y)
        this.attached = true;
      if (req === 'wall' && hit.type === 'BLOCK' && hit.blockPos.y === e.blockPos.y) {
        const { x,y,z } = hit.blockPos;
        if (this.sim.world.getBlock(x,y,z) === WALL) this.attached = true;
      }
    }
    if (e.type === 'tntPrimed') this.stock.tnt = 0;
    if (e.type === 'tntExploded' && req === 'blast' && e.jumpDeltaTicks !== null && e.distance < 8)
      this.achieved = true;
    if (e.type === 'ladderGrabbed') {
      const { x,y,z } = e.blockPos;
      if (req === 'climb' || (req === 'catch' && e.fallHeight > 0 && this.sim.world.isPlaced(x,y,z)))
        this.achieved = true;
    }
    if (e.type === 'mlgLanding' && req === 'mlg') {
      this.achieved = e.inWater && e.timingDeltaTicks !== null && e.fallDamage === 0;
      this.failedDrop = !this.achieved;
    }
  }

  protected step(keys: TickInput) {
    const { sim, segment } = this;
    const p = sim.player;
    const count = this.stock[this.item] ?? 0;
    const clicks = keys.useClicks;
    sim.stepTick({ ...keys, heldItem: this.item, attackHeld: false, attackClicks: 0,
      useClicks: typeof clicks === 'number' ? Math.min(count, clicks) : clicks?.slice(0, count),
      useHeld: count > 0 && keys.useHeld });
    if (!this.running) {
      if (onPad(p, this.origin)) return;
      this.running = true;
    } else this.elapsed++;
    this.records.sample(this.elapsed, snapshotGhost(p));
    if (this.attached && p.onGround && sim.world.isPlaced(Math.floor(p.posX), Math.floor(p.posY)-1, Math.floor(p.posZ)))
      this.achieved = true;
    const reached = onPad(p, segment.target);
    if (p.posY < Math.min(this.origin[1], segment.target[1]) - 3 || this.failedDrop ||
        (reached && segment.requirement && !this.achieved)) {
      this.falls++;
      if (segment.requirement === 'wall' || segment.requirement === 'extension') this.wallFalls++;
      this.recorder.annotate({ parkourFall: segment.hint });
      this.record(false, 'Wiederholen · ' + segment.hint, { checkpoint: this.checkpoint, ticks: this.elapsed });
      this.reset();
      return;
    }
    if (!reached) return;
    const duration = this.elapsed - this.segmentStart;
    this.segmentStart = this.elapsed;
    this.splits.push(this.elapsed);
    if (segment.requirement === 'wall' && duration <= 100)
      this.recorder.annotate({ wallSplitTicks: duration });
    if (this.practice !== undefined) {
      this.lastTime = this.elapsed;
      this.record(true, 'Abschnitt geschafft · ' + clock(this.elapsed), { segment: this.checkpoint, ticks: this.elapsed });
      this.restart();
      return;
    }
    if (this.checkpoint < this.course.segments.length - 1) {
      this.splitDelta = this.records.split(this.checkpoint, this.elapsed);
      this.checkpoint++;
      if (this.splitDelta === undefined || this.splitDelta < 0)
        this.recorder.annotate({ checkpointBest: this.checkpoint });
      this.feedback = 'Checkpoint ' + this.checkpoint + ' · ' + clock(this.elapsed);
      this.refill();
      soundEngine.play('accent');
      return;
    }
    this.lastTime = this.elapsed;
    this.fastest = Math.min(this.fastest ?? Infinity, this.elapsed);
    const pb = this.records.finish(this.elapsed, snapshotGhost(p));
    this.record(true, (pb ? 'Neue Bestzeit · ' : 'Ziel · ') + clock(this.elapsed),
      { ticks: this.elapsed, splits: JSON.stringify(this.splits), pb });
    if (this.config.mode === 'endless') this.restart();
    else this.done = true;
  }

  result(startedAt: string) {
    return this.summary(startedAt, {
      ...this.config, difficulty: this.course.difficulty, length: this.course.length,
      endless: this.config.mode === 'endless', falls: this.falls, wallFalls: this.wallFalls,
      restarts: this.restarts, checkpoints: this.checkpoint, splits: JSON.stringify(this.splits),
      ...(this.fastest !== undefined && { raceMs: this.fastest * TICK_MS }),
    }, null);
  }
}
