import {
  eyePosition, traceSegment, type LivingEntityState, type MovementInput, type VoxelWorld,
} from '../../core/physics/mc189';

interface Step { x: number; z: number; prev?: Step }
const clear = (world: VoxelWorld, x: number, z: number) => world.getBlock(x, 0, z)?.solid &&
  !world.getBlock(x, 1, z)?.solid && !world.getBlock(x, 2, z)?.solid;

/** Find the nearest open cell with a line to the miner. The defender
 * circles the shell instead of continuously jumping at a two-high wall. */
function flank(world: VoxelWorld, bot: LivingEntityState, player: LivingEntityState) {
  const x = Math.floor(bot.posX), z = Math.floor(bot.posZ);
  const queue: Step[] = [{ x, z }];
  const index = (x: number, z: number) => (x + 6) * 16 + z + 6;
  const seen = new Set([index(x, z)]);
  const eye = eyePosition(player);
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i], cx = cell.x + .5, cz = cell.z + .5;
    if (i && Math.hypot(cx - player.posX, cz - player.posZ) < 2.7 &&
      !traceSegment(world, { x: cx, y: 1 + bot.eyeHeight, z: cz }, eye)) {
      const result: Step[] = [];
      for (let step: Step | undefined = cell; step?.prev; step = step.prev) result.push(step);
      return result.reverse();
    }
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const x = cell.x + dx, z = cell.z + dz, id = index(x, z);
      if (x < -6 || x > 7 || z < -6 || z > 9 || seen.has(id) || !clear(world, x, z)) continue;
      seen.add(id);
      queue.push({ x, z, prev: cell });
    }
  }
  return [];
}

export class BedInterceptor {
  private path: Step[] = [];
  private retryAt = 0;

  steer(world: VoxelWorld, bot: LivingEntityState, player: LivingEntityState, input: MovementInput, tick: number) {
    if (!bot.onGround || bot.posY !== 1 || bot.posZ < -6 || player.posZ < -5 || player.posY > 3 ||
        bot.hurtTime || !player.alive) return input;
    const distance = Math.hypot(player.posX - bot.posX, player.posZ - bot.posZ);
    if (!traceSegment(world, eyePosition(bot), eyePosition(player)) &&
      (distance < 3.1 || (!bot.isCollidedHorizontally && !this.path.length))) {
      this.path = [];
      return input;
    }
    if (tick >= this.retryAt) {
      this.path = flank(world, bot, player);
      this.retryAt = tick + 12;
    }
    while (this.path.length &&
      Math.hypot(this.path[0].x + .5 - bot.posX, this.path[0].z + .5 - bot.posZ) < .33) this.path.shift();
    const cell = this.path[0];
    if (!cell || !clear(world, cell.x, cell.z)) return input;
    // Keep the delayed aim facing the player. Express the route in local
    // digital movement keys, compensating for inertia before a corner.
    const dx = cell.x + .5 - bot.posX - 1.6 * bot.motionX;
    const dz = cell.z + .5 - bot.posZ - 1.6 * bot.motionZ;
    const yaw = (input.yaw ?? bot.yaw) * Math.PI / 180;
    const axis = (value: number) => Math.abs(value) < .36 * Math.hypot(dx, dz) ? 0 : Math.sign(value);
    const forward = axis(dz * Math.cos(yaw) - dx * Math.sin(yaw));
    return { ...input, moveForward: forward, moveStrafe: axis(dx * Math.cos(yaw) + dz * Math.sin(yaw)),
      jump: false, sneak: false, sprint: forward === 1 && distance > 4 };
  }
}
