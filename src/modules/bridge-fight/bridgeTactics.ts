import {
  clamp, getMouseOver, placeBlock, skillProfiles, smartProfile, WOOL, wrapAngleTo180,
  type LivingEntityState, type Mc189Simulation, type MovementInput, type SmartBotSkill, type Vec3,
} from '../../core/physics/mc189';

/** One block to stop a rush. The bot must turn, select wool, find the live
 * top face, pay from its own budget and jump to take the raised cell. */
export class BridgeTactics {
  private target?: Vec3;
  private since = 0;
  private ready = 0;
  private climbUntil = 0;
  private approach = 0;
  placed = 0;

  constructor(private readonly skill: SmartBotSkill, private readonly budget: number | null) {}

  steer(sim: Mc189Simulation, bot: LivingEntityState, input: MovementInput, tick: number) {
    if (this.skill !== 'sweat' && this.skill !== 'pro') return input;
    const { player, world } = sim;
    const dx = player.posX - bot.posX, dz = player.posZ - bot.posZ;
    const distance = Math.hypot(dx, dz);
    const facing = Math.abs(wrapAngleTo180(bot.yaw - 180)) < 22 && dz < 0;
    bot.heldItem = 'sword';
    if (tick < this.climbUntil && !bot.hurtTime && facing) {
      // Keep the landing lane straight. A block higher than the lane has
      // no same-level neighbors, so step down deliberately after the trade.
      if (bot.posY < 2 || !bot.onGround) {
        return { ...input, jump: bot.onGround, sprint: false, sneak: false, moveForward: 1, moveStrafe: 0 };
      }
      this.climbUntil = 0;
    }
    if (bot.posY === 2 && bot.onGround && distance > 3.4 && facing &&
      world.getBlock(Math.floor(bot.posX), 0, Math.floor(bot.posZ) - 1)?.solid)
      return { ...input, moveForward: 1, moveStrafe: 0, sprint: false, sneak: false, jump: false };
    const incoming = player.isSprinting && player.posZ > player.prevPosZ && Math.abs(dx) < 1;
    this.approach = incoming ? this.approach + 1 : 0;
    const profile = skillProfiles[this.skill];
    if (!this.target && tick >= this.ready && this.approach >= profile.reaction && facing && bot.onGround &&
      !bot.hurtTime && bot.posY === 1 && distance >= 5 && distance <= 7 &&
      (this.budget === null || this.placed < this.budget)) {
      const x = Math.floor(bot.posX), z = Math.floor(bot.posZ + bot.motionZ * 2.2 - .32) - 1;
      if (world.getBlock(x, 0, z)?.solid && !world.getBlock(x, 1, z) && !world.getBlock(x, 2, z)) {
        this.target = { x, y: 1, z };
        this.since = tick;
      }
    }
    const p = this.target;
    if (!p) return input;
    if (tick - this.since > 7 || distance < 2.8 || bot.hurtTime || !bot.onGround) {
      this.target = undefined;
      this.ready = tick + 20;
      return input;
    }
    bot.heldItem = 'wool';
    const x = p.x + .5 - bot.posX, z = p.z + .5 - bot.posZ;
    const turn = smartProfile.turnDegrees * profile.turn;
    const yaw = Math.atan2(-x, z) * 180 / Math.PI;
    const pitch = Math.atan2(bot.posY + bot.eyeHeight - p.y, Math.hypot(x, z)) * 180 / Math.PI;
    return {
      yaw: bot.yaw + clamp(wrapAngleTo180(yaw - bot.yaw), -turn, turn),
      pitch: bot.pitch + clamp(pitch - bot.pitch, -turn * .7, turn * .7),
      moveForward: 0, moveStrafe: 0, sneak: true,
    };
  }

  act(sim: Mc189Simulation, bot: LivingEntityState) {
    const p = this.target;
    if (!p || bot.heldItem !== 'wool' || bot.hurtTime) return;
    const hit = getMouseOver(sim.world, bot, [sim.player], false, sim.profile, 1, sim.projectiles);
    if (hit.type !== 'BLOCK' || hit.face !== 'UP' || hit.blockPos.x !== p.x || hit.blockPos.z !== p.z ||
      hit.blockPos.y !== p.y - 1) return;
    if (placeBlock(sim.world, hit, [sim.player, bot], WOOL).type !== 'blockPlaced') return;
    sim.swingBotArm(bot);
    this.placed++;
    this.target = undefined;
    this.ready = sim.tickCount + 60;
    this.climbUntil = sim.tickCount + 14;
  }
}
