import { attackEntity, replayRandom } from './combat';
import { COMBAT } from './constants';
import type { LivingEntityState, MovementInput } from './entities';
import { clamp, wrapAngleTo180 } from './math';
import { getMouseOver } from './raycast';
import type { Mc189Simulation } from './simulation';

export interface BotAiProfile {
  turnDegrees: number;
  jumpResetChance: number;
  wTapTicks: 2 | 3;
  sprint: boolean;
  strafe: boolean;
  hitSelect: boolean;
}
export const smartProfile: Readonly<BotAiProfile> = Object.freeze({
  turnDegrees: 22, jumpResetChance: .45, wTapTicks: 2, sprint: true, strafe: true, hitSelect: true,
});

class Decision {
  lastHit = -Infinity;
  side = 1;
  changeAt = 0;
  tradeUntil = -Infinity;
}

/** One controller per world. Replacements get fresh state, even in multi-bot scenarios. */
export class BotAi {
  private states = new WeakMap<LivingEntityState, Decision>();
  private random: () => number;
  constructor(readonly profile = smartProfile, seed = 0x31ad278b) {
    this.random = replayRandom(seed);
  }

  private state(bot: LivingEntityState) {
    let state = this.states.get(bot);
    if (!state) this.states.set(bot, state = new Decision());
    return state;
  }

  input(sim: Mc189Simulation, bot: LivingEntityState): MovementInput {
    const { player, world, tickCount: tick } = sim;
    const state = this.state(bot), profile = this.profile;
    const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
    const distance = Math.hypot(x, z);
    const turn = wrapAngleTo180(Math.atan2(-x, z) * 180 / Math.PI - bot.yaw);
    const aim = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1.2, distance) * 180 / Math.PI;
    const limit = profile.turnDegrees;
    const yaw = bot.yaw + clamp(turn, -limit, limit);
    const pitch = bot.pitch + clamp(aim - bot.pitch, -limit, limit);
    const angle = yaw * Math.PI / 180, sin = Math.sin(angle), cos = Math.cos(angle);
    const lateral = (player.posX - player.prevPosX)*cos + (player.posZ - player.prevPosZ)*sin;
    if (tick >= state.changeAt) {
      state.side = Math.abs(lateral) > .04 ? -Math.sign(lateral) : -state.side;
      state.changeAt = tick + 7 + Math.floor(this.random()*7);
    }

    const tapping = tick - state.lastHit <= profile.wTapTicks;
    const facing = Math.abs(turn) <= 55;
    const gap = distance - (bot.motionZ*cos - bot.motionX*sin);
    let forward = !facing || tapping ? 0 : gap > 2.96 ? 1 : gap < 2.61 ? -1 : 0;
    let strafe = facing && profile.strafe && distance < 4.1 ? state.side : 0;

    // Check footing in the intended direction, including inertia. Drop lateral input first.
    const safe = (f: number, s: number) => {
      const px = bot.posX + bot.motionX*2 + (s*cos - f*sin)*.55;
      const pz = bot.posZ + bot.motionZ*2 + (f*cos + s*sin)*.55;
      return world.getBlock(Math.floor(px), Math.floor(bot.posY - .01), Math.floor(pz))?.solid;
    };
    let sneak = false;
    if (bot.onGround) {
      if (strafe && !safe(forward, strafe)) strafe = 0;
      if (!safe(forward, strafe)) {
        forward = strafe = 0;
        sneak = true;
      }
    }
    const reset = bot.pendingKnockback && bot.onGround && this.random() < profile.jumpResetChance;
    if (bot.pendingKnockback && profile.hitSelect) state.tradeUntil = tick + 5;
    return {
      yaw, pitch, moveForward: forward, moveStrafe: strafe, sneak,
      jump: reset || (forward > 0 && bot.isCollidedHorizontally && bot.onGround),
      sprint: profile.sprint && forward > 0 && !sneak,
    };
  }

  /** Called after movement and the sprint packet. Modules may further gate the attack tick. */
  attack(sim: Mc189Simulation, bot: LivingEntityState) {
    const { player, tickCount, world, profile } = sim;
    const state = this.state(bot);
    if (!bot.alive || tickCount - state.lastHit <= this.profile.wTapTicks ||
        player.hurtResistantTime > player.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor) return;
    // During our own immunity, take the first legal trade instead of waiting for the next click.
    if (tickCount > state.tradeUntil && tickCount - state.lastHit < 11) return;
    const hit = getMouseOver(world, bot, [player, ...sim.entities], false, profile, 1, sim.projectiles);
    if (hit.type !== 'ENTITY' || hit.entity !== player || hit.distance > COMBAT.entityReachSurvival) return;
    const result = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, world, profile, this.random));
    if (result.type !== 'attackHit') return;
    state.lastHit = tickCount;
    return { ...result, hitDistance: hit.distance };
  }
}
