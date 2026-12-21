import { attackEntity, replayRandom } from './combat';
import { COMBAT } from './constants';
import type { LivingEntityState, MovementInput } from './entities';
import { clamp, wrapAngleTo180 } from './math';
import type { Mc189Simulation } from './simulation';

export interface BotAiProfile {
  turnDegrees: number;
  jumpResetChance: number;
  wTapTicks: 2 | 3 | 4;
  sprint: boolean;
  strafe: boolean;
  hitSelect: boolean;
}
export const smartProfile: Readonly<BotAiProfile> = Object.freeze({
  turnDegrees: 22, jumpResetChance: .45, wTapTicks: 2, sprint: true, strafe: true, hitSelect: true,
});

export const smartBotSkills = ['medium', 'hard', 'sweat'] as const;
export type SmartBotSkill = typeof smartBotSkills[number];
const skills = {
  medium: { reaction: 5, jumpScale: .4, tracking: .32, noise: .09, cps: 6, turn: .72 },
  hard:   { reaction: 4, jumpScale: 1, tracking: .41, noise: .06, cps: 7.5, turn: .85 },
  sweat:  { reaction: 3, jumpScale: 1.35, tracking: .5, noise: .035, cps: 9, turn: .98 },
};

class Decision {
  constructor(readonly skill: typeof skills[SmartBotSkill], readonly phase: number) {}
  samples: { x: number; y: number; z: number; vx: number; vz: number }[] = [];
  yawRate = 0;
  pitchRate = 0;
  nextClick = 0;
  pauseUntil = 0;
  tapFrom = 0;
  tapUntil = 0;
  backUntil = 0;
  backReady = true;
  side = 0;
  changeAt = 0;
  edgeUntil = 0;
  pressing = false;
}
/** One controller per world. Replacements get fresh state, even in multi-bot scenarios. */
export class BotAi {
  private states = new WeakMap<LivingEntityState, Decision>();
  private random: () => number;
  constructor(readonly profile = smartProfile, seed = 0x31ad278b,
    private skill: SmartBotSkill | ((bot: LivingEntityState) => SmartBotSkill) = 'hard') {
    this.random = replayRandom(seed);
  }

  private state(bot: LivingEntityState) {
    let state = this.states.get(bot);
    if (!state) {
      const level = typeof this.skill === 'function' ? this.skill(bot) : this.skill;
      state = new Decision(skills[level] ?? skills.hard, this.random() * Math.PI * 2);
      this.states.set(bot, state);
    }
    return state;
  }

  input(sim: Mc189Simulation, bot: LivingEntityState): MovementInput {
    const { player, world, tickCount: tick } = sim;
    const state = this.state(bot), profile = this.profile;
    const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
    const distance = Math.hypot(x, z);
    const { skill } = state;
    // Track a delayed observation, extrapolating only the velocity known at that
    // time. A reversal or jump cannot affect the aim until its sample arrives.
    state.samples.push({ x: player.posX, y: player.posY, z: player.posZ,
      vx: player.posX - player.prevPosX, vz: player.posZ - player.prevPosZ });
    if (state.samples.length > skill.reaction + 1) state.samples.shift();
    const seen = state.samples[0], age = state.samples.length - 1;
    const wave = state.phase + tick * .16;
    const dx = seen.x + seen.vx * age - bot.posX - bot.motionX * 3 + Math.sin(wave) * skill.noise;
    const dz = seen.z + seen.vz * age - bot.posZ - bot.motionZ * 3 + Math.cos(wave) * skill.noise;
    const dy = bot.posY + bot.eyeHeight - (seen.y + 1.42 + Math.sin(wave * .7) * .1);
    const turn = wrapAngleTo180(Math.atan2(-dx, dz) * 180 / Math.PI - bot.yaw);
    const tilt = Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI - bot.pitch;
    const limit = profile.turnDegrees * skill.turn;
    const steer = (rate: number, error: number, max: number) => {
      const desired = clamp(error * skill.tracking, -max, max);
      return rate + clamp((desired - rate) * .62, -max * .32, max * .32);
    };
    state.yawRate = steer(state.yawRate, turn, limit);
    state.pitchRate = steer(state.pitchRate, tilt, limit * .7);
    const yaw = bot.yaw + state.yawRate, pitch = clamp(bot.pitch + state.pitchRate, -90, 90);
    const angle = yaw * Math.PI / 180, sin = Math.sin(angle), cos = Math.cos(angle);

    if (bot.pendingKnockback) state.pauseUntil = tick + skill.reaction - 2;
    const recovering = tick < state.pauseUntil;
    const facing = Math.abs(turn) < 55;
    const tapping = tick >= state.tapFrom && tick < state.tapUntil;
    if (tick >= state.changeAt && facing) {
      const lateral = seen.vx * cos + seen.vz * sin;
      if (!profile.strafe || distance > 3.25) {
        state.side = 0;
      } else {
        const counter = Math.abs(lateral) > .05 && this.random() < .7;
        state.side = counter ? -Math.sign(lateral) : state.side && this.random() < .25 ? 0
          : state.side ? -state.side : this.random() < .5 ? 1 : -1;
        state.changeAt = tick + 10 + Math.floor(this.random() * 17);
      }
    }
    const gap = distance + (seen.vz - 2 * bot.motionZ) * cos - (seen.vx - 2 * bot.motionX) * sin;
    if (gap > 3.02) state.pressing = true;
    if (gap < 2.86) state.pressing = false;
    if (distance > 2.3) state.backReady = true;
    if (distance < 2 && state.backReady && !recovering && facing) {
      state.backUntil = tick + 2;
      state.backReady = false;
    }
    const backing = tick < state.backUntil && distance < 2;
    let forward = !facing || recovering ? 0 : backing ? -1 : Number(!tapping && state.pressing);
    let strafe = recovering || tick < state.edgeUntil ? 0 : state.side;

    // Project inertia first. Sample along the path so even a one-cell hole stops a strafe.
    const floor = Math.floor(bot.posY - .01);
    const ground = (px: number, pz: number) => world.getBlock(Math.floor(px), floor, Math.floor(pz))?.solid;
    const px = bot.posX + bot.motionX * 2, pz = bot.posZ + bot.motionZ * 2;
    const safe = (f: number, s: number) => {
      const length = Math.hypot(f, s) || 1;
      const ux = (s*cos - f*sin)/length, uz = (f*cos + s*sin)/length;
      return [.4, 1, 1.7].every(d => ground(px + ux*d, pz + uz*d));
    };
    let sneak = false;
    if (bot.onGround) {
      if (strafe && !safe(forward, strafe)) {
        strafe = 0;
        state.edgeUntil = tick + 12;
      }
      if (!safe(forward, strafe)) {
        forward = strafe = 0;
        sneak = true;
      }
      const cx = Number(!!ground(px+.32, pz)) - Number(!!ground(px-.32, pz));
      const cz = Number(!!ground(px, pz+.32)) - Number(!!ground(px, pz-.32));
      if (cx || cz) {
        sneak = true;
        state.edgeUntil = tick + 12;
        const f = cz*cos - cx*sin, s = cx*cos + cz*sin;
        if (Math.abs(f) > .4) forward = tapping && f > 0 ? 0 : Math.sign(f);
        if (Math.abs(s) > .4) strafe = Math.sign(s);
      }
    } else {
      strafe = 0;
      if (forward < 0) forward = 0;
    }
    // Jump reset is an anticipated input on impact. Steering still pauses.
    const reset = bot.pendingKnockback && bot.onGround && !sneak &&
      this.random() < profile.jumpResetChance * skill.jumpScale;
    return {
      yaw, pitch, moveForward: forward, moveStrafe: strafe, sneak,
      jump: reset || (!sneak && distance > 4.5 && forward > 0 && bot.isCollidedHorizontally && bot.onGround),
      sprint: profile.sprint && forward > 0 && !sneak,
    };
  }

  /** Modules choose the attack window. Combat validates the live ray after movement. */
  attack(sim: Mc189Simulation, bot: LivingEntityState) {
    const { player, tickCount: tick, world, profile } = sim;
    const state = this.state(bot);
    if (!bot.alive || !player.alive || bot.isDrawingBow || bot.leftClickCounter ||
        tick < state.nextClick || (this.profile.hitSelect && tick < state.pauseUntil)) return;
    const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
    const distance = Math.hypot(x, z);
    if (distance > COMBAT.entityReachSurvival + .6 ||
        Math.abs(wrapAngleTo180(Math.atan2(-x, z) * 180 / Math.PI - bot.yaw)) > 28) return;

    const tilt = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1.42, distance) * 180 / Math.PI;
    if (Math.abs(tilt - bot.pitch) > 40) return;
    const result = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, world, profile, this.random));
    if (result.type === 'attackMiss' && result.reason !== 'MISS' && result.reason !== 'INVULNERABLE') return;
    // Carry fractional ticks so the 20 Hz clock does not quantize every click to the same interval.
    if (tick - state.nextClick >= 1) state.nextClick = tick;
    state.nextClick += 20 / (state.skill.cps + this.random() * 2);
    if (result.type !== 'attackHit' || result.hitDistance === undefined) return;
    state.tapFrom = tick + 1 + Math.floor(this.random() * 2);
    state.tapUntil = state.tapFrom + Math.min(4, this.profile.wTapTicks + Math.floor(this.random() * 3));
    return { ...result, hitDistance: result.hitDistance };
  }
}
