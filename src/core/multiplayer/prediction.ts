import { LivingEntityState, stepLivingMovement } from '../physics/mc189/entities';
import { clamp, wrapAngleTo180 } from '../physics/mc189/math';
import type { VoxelWorld } from '../physics/mc189/world';
import { movementKeys } from './inputSources';
import type { NetworkVector, PlayerInputFrame, PlayerState, WorldSnapshot } from './types';

function restore(actor: LivingEntityState, state: PlayerState) {
  [actor.posX, actor.posY, actor.posZ] = state.position;
  [actor.motionX, actor.motionY, actor.motionZ] = state.velocity;
  actor.prevPosX = actor.posX;
  actor.prevPosY = actor.posY;
  actor.prevPosZ = actor.posZ;
  actor.prevYaw = actor.yaw = state.yaw;
  actor.prevPitch = actor.pitch = state.pitch;
  actor.alive = state.alive;
  actor.damageTaken = 20 - state.hp;
  actor.swingProgress = state.swing;
  for (const key of ['onGround', 'isSprinting', 'isSneaking', 'isBlocking', 'isUsingItem', 'isDrawingBow',
    'pendingKnockback', 'blind', 'isCollidedHorizontally'] as const) actor[key] = state[key];
  for (const key of ['hurtTime', 'hurtResistantTime', 'bowChargeTicks', 'jumpTicks', 'jumpMovementFactor',
    'sprintToggleTimer', 'sprintTicksLeft', 'previousForward', 'fallDistance'] as const) actor[key] = state[key];
}

/** Predict movement only. The client cannot award hits, resources, purchases or blocks. */
export class ClientPrediction {
  readonly actor = new LivingEntityState(.5, 1, .5, true);
  private readonly pending: PlayerInputFrame[] = [];
  private readonly history: WorldSnapshot[] = [];
  get latest() { return this.history.at(-1); }
  get bufferedInputs() { return this.pending.length; }

  constructor(readonly world: VoxelWorld) { this.actor.isPlayer = true; }

  private predict(frame: PlayerInputFrame, age: number) {
    const snapshot = this.latest;
    if (!snapshot || snapshot.winner || !this.actor.alive) return;
    const input = movementKeys(frame);
    const item = snapshot.players[1].slots[frame.selectedSlot - 1];
    this.actor.isBlocking = item === 'sword' && frame.use;
    this.actor.isDrawingBow = item === 'bow' && frame.use && snapshot.players[1].inventory.arrows > 0;
    input.useItem = this.actor.isBlocking || this.actor.isDrawingBow || (item === 'gapple' && frame.use);
    this.actor.blind = (snapshot.bedwars?.red.trapTicks ?? 0) > age;
    if (this.actor.blind) {
      input.moveForward = frame.forward * .7;
      input.moveStrafe = frame.strafe * .7;
      input.sprint = false;
    }
    stepLivingMovement(this.actor, input, this.world);
  }

  submit(frame: PlayerInputFrame) {
    this.pending.push({ ...frame });
    if (this.pending.length > 128) this.pending.shift();
    this.predict(frame, this.pending.length - 1);
  }

  reconcile(snapshot: WorldSnapshot) {
    this.history.push(snapshot);
    if (snapshot.winner) this.pending.length = 0;
    if (this.history.length > 12) this.history.shift();
    while (this.pending.length && this.pending[0].tick <= snapshot.lastInputTick) this.pending.shift();
    restore(this.actor, snapshot.players[1]);
    for (let i = 0; i < this.pending.length; i++) this.predict(this.pending[i], i);
  }

  /** Render the host a little behind real time, spanning irregular gaps between accepted snapshots. */
  sampleRemote(partialTicks: number, delayTicks = 1): PlayerState | undefined {
    const latest = this.latest;
    if (!latest) return;
    const at = latest.tick - Math.max(1, delayTicks) + clamp(partialTicks, 0, 1);
    const index = this.history.findIndex(s => s.tick >= at);
    if (index <= 0) return (this.history[index] ?? latest).players[0];
    const left = this.history[index - 1], right = this.history[index];
    const a = left.players[0], b = right.players[0];
    if (a.alive !== b.alive || Math.hypot(...a.position.map((v, i) => b.position[i] - v)) > 8) return b;
    const alpha = (at - left.tick) / (right.tick - left.tick);
    const lerp = (x: number, y: number) => x + (y - x) * alpha;
    const position: NetworkVector = [lerp(a.position[0], b.position[0]), lerp(a.position[1], b.position[1]),
      lerp(a.position[2], b.position[2])];
    return { ...b, position, yaw: a.yaw + wrapAngleTo180(b.yaw - a.yaw) * alpha, pitch: lerp(a.pitch, b.pitch) };
  }
}
