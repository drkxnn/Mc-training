import {
  LivingEntityState, Mc189Simulation, terrain, VoxelWorld, type PhysicsEvent, type TickInput,
} from '../../core/physics/mc189';
import { Average, RoundRun, type AttemptGoal } from '../../core/render/roundRun';
import { loadout } from '../../core/ui/hotbar';

export interface BlockExtensionsConfig {
  gapBlocks: number;
  heightOffset: number;
  lateralOffset: number;
  blockLimit: 2 | 3 | 5 | 'unlimited';
  progressive: boolean;
  goal: AttemptGoal;
}
export const defaults: BlockExtensionsConfig = {
  gapBlocks: 5, heightOffset: 0, lateralOffset: 0, blockLimit: 'unlimited', progressive: false, goal: 'endless',
};
const start = terrain('no_place'), wall = terrain('buildable_all');
const goal = Object.freeze({ ...wall, goal: true });
const stableTicks = 4;
export const needsSideWall = (gap: number, height: number) => gap >= 7 || height > 0;

export function islands(gap: number, height: number, offset: number) {
  const bottom = Math.min(0, height) - 3;
  const world = new VoxelWorld()
    .fillBox({ x: -2, y: -2, z: -9 }, { x: 2, y: 0, z: -1 }, start)
    .fillBox({ x: offset - 1, y: bottom, z: gap }, { x: offset + 2, y: height, z: gap + 5 }, wall)
    .fillBox({ x: offset, y: height, z: gap + 1 }, { x: offset + 1, y: height, z: gap + 5 }, goal);
  // A normal sprint jump cannot reach arbitrarily distant faces. Extend the target's
  // left wall into reach, leaving the full lane over the void and its top out of reach.
  if (needsSideWall(gap, height)) world.fillBox(
    { x: offset - 1, y: bottom, z: 3 }, { x: offset - 1, y: Math.max(4, height + 3), z: gap - 1 }, wall);
  return world;
}

export class BlockExtensionsRun extends RoundRun {
  gap = 5;
  placed = 0;
  stable = 0;
  confirmation = 0;
  peakCps = 0;
  sessionPeak = 0;
  readonly blocksPerSave = new Average();
  private clicks: number[] = [];
  private extended = false;

  constructor(readonly config: BlockExtensionsConfig, read: () => TickInput) {
    super('block-extensions', read);
    this.reset();
  }

  get remaining() {
    return this.config.blockLimit === 'unlimited' ? Infinity : this.config.blockLimit - this.placed;
  }
  get hotbar() { return loadout(['block'], 1, [this.remaining]); }

  protected arena() {
    const { gapBlocks, heightOffset, lateralOffset, progressive } = this.config;
    this.gap = Math.min(12, gapBlocks + (progressive ? this.wins : 0));
    this.placed = this.stable = this.peakCps = this.confirmation = 0;
    this.extended = false;
    this.clicks = [];
    const player = new LivingEntityState(.5, 1, -5.4, true);
    player.pitch = player.prevPitch = 15;
    return new Mc189Simulation({
      world: islands(this.gap, heightOffset, lateralOffset), player, profile: { simulatedPingMs: this.ping },
    });
  }

  protected event(e: PhysicsEvent) {
    if (e.type !== 'blockPlaced') return;
    this.placed++;
    if (!this.sim.player.onGround && e.blockPos.z < this.gap) this.extended = true;
  }

  override advance(deltaMs: number) {
    super.advance(deltaMs);
    if (this.confirmation) this.sim.renderPartialTicks = 1;
  }

  private next() {
    if (this.attempts === this.config.goal) this.done = true;
    else this.reset();
  }

  protected step(keys: TickInput) {
    if (this.confirmation) {
      if (!--this.confirmation) this.next();
      return;
    }
    const { sim, remaining } = this;
    const clicks = keys.useClicks;
    const useClicks = typeof clicks === 'number' ? Math.min(clicks, remaining) : clicks?.slice(0, remaining);
    const count = typeof useClicks === 'number' ? useClicks : useClicks?.length ?? 0;
    // Peak manual placement clicks in a sliding second. Holding use is not repeated clicking.
    this.clicks.push(count);
    if (this.clicks.length > 20) this.clicks.shift();
    this.peakCps = Math.max(this.peakCps, this.clicks.reduce((sum, n) => sum + n, 0));
    this.sessionPeak = Math.max(this.sessionPeak, this.peakCps);
    sim.stepTick({ ...keys, heldItem: remaining ? 'block' : 'hand', useClicks,
      useHeld: remaining > 0 && keys.useHeld });
    const p = sim.player;
    const below = sim.world.getBlock(Math.floor(p.posX), Math.floor(p.posY) - 1, Math.floor(p.posZ));
    const onGoal = p.onGround && p.posZ >= this.gap && p.posY === this.config.heightOffset + 1
      && (below === wall || below === goal);
    this.stable = onGoal ? this.stable + 1 : 0;
    const fell = p.posY < Math.min(0, this.config.heightOffset) - 6;
    if (!fell && this.stable < stableTicks) return;
    const saved = !fell && this.extended;
    const reason = fell ? 'Zu spät platziert / Void-Fall' : saved ? 'Gerettet' : 'Keine Extension im Flug';
    const stats = { gap: this.gap, blocks: this.placed, peakCps: this.peakCps, saved };
    this.recorder.annotate({ extension: { ...stats, reason } });
    this.record(saved, reason, stats);
    if (saved) {
      this.blocksPerSave.add(this.placed);
      this.confirmation = 12;
    } else this.next();
  }

  result(startedAt: string) {
    return this.summary(startedAt, { ...this.config, endless: this.config.goal === 'endless',
      finalGap: this.gap, peakPlacementCps: this.sessionPeak, blocksPerSave: this.blocksPerSave.value ?? 0 }, null);
  }
}
