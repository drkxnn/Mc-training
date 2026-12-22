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
  obstacleDelay?: number;
  /** A separate path planner handles ledges and takes back control between trades. */
  externalNavigation?: boolean;
}
export const smartProfile: Readonly<BotAiProfile> = Object.freeze({
  turnDegrees: 22, jumpResetChance: .45, wTapTicks: 2, sprint: true, strafe: true, hitSelect: true,
});

export const smartBotSkills = ['beginner', 'casual', 'advanced', 'sweat', 'pro'] as const;
export type SmartBotSkill = typeof smartBotSkills[number];
export type BotSkillInput = SmartBotSkill | 'medium' | 'hard';
export const defaultSkill: SmartBotSkill = 'advanced';
export const smartBotLabels: Record<SmartBotSkill, string> = {
  beginner: 'Anfänger', casual: 'Casual', advanced: 'Fortgeschritten', sweat: 'Sweat', pro: 'Pro',
};
export function normalizeBotSkill(value?: BotSkillInput): SmartBotSkill {
  if (value === 'medium') return 'casual';
  if (!value || value === 'hard') return defaultSkill;
  return value;
}

// Training decisions, not physics multipliers. The same 20 Hz movement, ray,
// item use, cooldowns and server knockback apply at every difficulty.
export const skillProfiles = {
  beginner: { reaction: 6, jumpScale: .16, tracking: .24, noise: .16, cps: 4, turn: .58, block: 0, select: 0 },
  casual:   { reaction: 5, jumpScale: .4, tracking: .32, noise: .09, cps: 6, turn: .72, block: 0, select: .08 },
  advanced: { reaction: 4, jumpScale: 1, tracking: .41, noise: .06, cps: 7.5, turn: .85, block: .35, select: .2 },
  sweat:    { reaction: 3, jumpScale: 1.35, tracking: .5, noise: .035, cps: 9, turn: .95, block: .55, select: .32 },
  pro:      { reaction: 2, jumpScale: 1.65, tracking: .56, noise: .023, cps: 11, turn: .99, block: .72, select: .43 },
} as const;

export type CombatState = 'APPROACH' | 'SPACING_TRADE' | 'COMBO_HOLD' | 'COMBO_ESCAPE';
type Escape = 'back' | 'strafe' | 'jump' | 'hitselect';

class Decision {
  constructor(readonly level: SmartBotSkill, readonly phase: number) {}
  get skill() { return skillProfiles[this.level]; }
  mode: CombatState = 'APPROACH';
  escape: Escape = 'back';
  escapeUntil = 0;
  incoming = 0;
  lastTaken = -Infinity;
  lastLanded = -Infinity;
  blockUntil = 0;
  unguardedHits = 0;
  obstructionTicks = 0;
  burst = 0;
  lastVx = 0;
  lastVz = 0;
  overshoot = 0;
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
  pressureAt = 0;
  pressing = false;
}
/** One controller per world. Replacements get fresh state, even in multi-bot scenarios. */
export class BotAi {
  private states = new WeakMap<LivingEntityState, Decision>();
  private random: () => number;
  constructor(readonly profile = smartProfile, seed = 0x31ad278b,
    private skill: BotSkillInput | ((bot: LivingEntityState) => BotSkillInput) = defaultSkill) {
    this.random = replayRandom(seed);
  }

  private state(bot: LivingEntityState) {
    let state = this.states.get(bot);
    if (!state) {
      const level = typeof this.skill === 'function' ? this.skill(bot) : this.skill;
      state = new Decision(normalizeBotSkill(level), this.random() * Math.PI * 2);
      this.states.set(bot, state);
    }
    return state;
  }

  status(bot: LivingEntityState) {
    const { level, mode, escape, incoming, escapeUntil, pauseUntil, blockUntil, burst } = this.state(bot);
    return { level, mode, escape, incoming, escapeUntil, pauseUntil, blockUntil, burst };
  }

  reset(bot: LivingEntityState) {
    this.states.delete(bot);
  }

  /** Only accepted player attacks count. Rejected clicks and fall damage cannot start a combo. */
  tookHit(bot: LivingEntityState, tick: number) {
    const s = this.state(bot);
    s.incoming = tick - s.lastTaken <= 30 ? s.incoming + 1 : 1;
    s.lastTaken = tick;
    s.lastLanded = -Infinity;
    s.tapUntil = s.blockUntil = tick;
    if (s.incoming < 2) return;

    s.mode = 'COMBO_ESCAPE';
    s.side = this.random() < .5 ? 1 : -1;
    const select = this.profile.hitSelect && this.random() < s.skill.select;
    const reset = bot.pendingKnockback && bot.onGround &&
      this.random() < this.profile.jumpResetChance * s.skill.jumpScale;
    s.escape = select ? 'hitselect' : reset ? 'jump'
      : this.profile.strafe && this.random() < s.skill.tracking ? 'strafe' : 'back';
    const duration = 2 + Math.floor(this.random() * 3);
    s.escapeUntil = tick + duration;
    s.pauseUntil = select ? s.escapeUntil : tick + Math.max(1, s.skill.reaction - 2);
    s.changeAt = s.escapeUntil;
  }

  private transition(s: Decision, distance: number, tick: number) {
    if (tick - s.lastTaken > 30) s.incoming = 0;
    if (s.mode === 'COMBO_ESCAPE' && tick < s.escapeUntil) return;
    if (tick - s.lastLanded <= 16 && distance < 5.2) {
      s.mode = 'COMBO_HOLD';
      return;
    }
    // A small dead band prevents toggling as the opponent skims the trade radius.
    if (s.mode === 'APPROACH') {
      if (distance <= 3.05) s.mode = 'SPACING_TRADE';
    } else s.mode = distance > 3.35 ? 'APPROACH' : 'SPACING_TRADE';
  }

  input(sim: Mc189Simulation, bot: LivingEntityState, player = sim.player): MovementInput {
    const { world, tickCount: tick } = sim;
    const state = this.state(bot), profile = this.profile;
    const { skill } = state;
    // Track a delayed observation, extrapolating only the velocity known at that
    // time. A reversal or jump cannot affect the aim until its sample arrives.
    state.samples.push({ x: player.posX, y: player.posY, z: player.posZ,
      vx: player.posX - player.prevPosX, vz: player.posZ - player.prevPosZ });
    if (state.samples.length > skill.reaction + 1) state.samples.shift();
    const seen = state.samples[0], age = state.samples.length - 1;
    const distance = Math.hypot(seen.x - bot.posX, seen.z - bot.posZ);
    this.transition(state, distance, tick);
    const escaping = state.mode === 'COMBO_ESCAPE';
    const holding = state.mode === 'COMBO_HOLD';
    const wave = state.phase + tick * .16;
    const dx = seen.x + seen.vx * age - bot.posX - bot.motionX * 3 + Math.sin(wave) * skill.noise;
    const dz = seen.z + seen.vz * age - bot.posZ - bot.motionZ * 3 + Math.cos(wave) * skill.noise;
    const dy = bot.posY + bot.eyeHeight - (seen.y + 1.42 + Math.sin(wave * .7) * .1);
    let turn = wrapAngleTo180(Math.atan2(-dx, dz) * 180 / Math.PI - bot.yaw);
    // Nearly antipodal observations can alternate sides from aim noise.
    // Finish the initial turn instead of reversing acceleration each tick.
    if (!profile.externalNavigation && Math.abs(turn) > 177 && Math.abs(state.yawRate) > 1 && turn * state.yawRate < 0)
      turn = Math.sign(state.yawRate) * (360 - Math.abs(turn));
    const tilt = Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI - bot.pitch;
    const limit = profile.turnDegrees * skill.turn;
    const steer = (rate: number, error: number, max: number) => {
      if (!profile.externalNavigation && Math.abs(error) < .06 && Math.abs(rate) < .06) return 0;
      const desired = clamp(error * skill.tracking, -max, max);
      return rate + clamp((desired - rate) * .62, -max * .32, max * .32);
    };
    // Momentum carries the reticle slightly past a reversing opponent. Feed only
    // delayed samples into the correction. Angular acceleration stays bounded.
    state.overshoot *= .54;
    if (state.lastVx * seen.vx + state.lastVz * seen.vz < -.003)
      state.overshoot = clamp(state.yawRate * .62, -3, 3);
    state.lastVx = seen.vx;
    state.lastVz = seen.vz;
    state.yawRate = steer(state.yawRate, turn + state.overshoot, limit);
    state.pitchRate = steer(state.pitchRate, tilt, limit * .7);
    const yaw = bot.yaw + state.yawRate, pitch = clamp(bot.pitch + state.pitchRate, -90, 90);
    const angle = yaw * Math.PI / 180, sin = Math.sin(angle), cos = Math.cos(angle);

    if (bot.pendingKnockback && !escaping) state.pauseUntil = tick + skill.reaction - 2;
    const recovering = tick < state.pauseUntil;
    const facing = Math.abs(turn) < 55;
    const tapping = tick >= state.tapFrom && tick < state.tapUntil;
    const blocking = tick < state.blockUntil && bot.heldItem === 'sword' && !bot.isDrawingBow;
    // Wind up the click burst in close quarters, never while running in from afar.
    state.burst = distance < 3.8 ? Math.min(1, state.burst + .25) : 0;
    if (tick >= state.changeAt && facing && !escaping) {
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
    // Allow an extra tick of braking after a sideways correction on a
    // narrow lane. Otherwise the remaining sprint momentum overshoots.
    if (gap < (!profile.externalNavigation && tick < state.edgeUntil ? 2.9 : 2.8)) state.pressing = false;
    if (distance > 2.7) state.backReady = true;
    if (distance < 2.55 && state.backReady && !recovering && facing && !tapping && !holding) {
      state.backUntil = tick + 2;
      state.backReady = false;
    }
    const backing = tick < state.backUntil;
    let forward = !facing || recovering ? 0 : backing ? -1 : Number(!tapping && state.pressing);
    let strafe = recovering || tick < state.edgeUntil || distance > 3.6 ? 0 : state.side;
    if (holding && distance > 3.05) strafe = 0;
    if (escaping) {
      const pivot = !profile.externalNavigation && state.escape === 'back' && profile.strafe &&
        tick > state.lastTaken && tick + 1 >= state.escapeUntil;
      forward = !pivot && (state.escape === 'back' || state.escape === 'hitselect') ? -1 : 0;
      strafe = pivot || state.escape === 'strafe' || state.escape === 'jump' && profile.strafe ? state.side : 0;
    }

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
        if (escaping) forward = -1;
        state.edgeUntil = tick + 12;
      }
      if (!safe(forward, strafe)) {
        forward = strafe = 0;
        sneak = true;
      }
      // On a single lane, a small offset before the hit gives knockback
      // a lateral component. Keep the projected footprint on the bridge.
      if (profile.strafe && facing && !recovering && !escaping && !sneak && distance < 4.5 &&
        distance > 2.4 && skill.tracking >= .4 && !ground(px + cos * .8, pz + sin * .8) &&
        !ground(px - cos * .8, pz - sin * .8)) {
        const offset = (px - Math.floor(px) - .5) * cos + (pz - Math.floor(pz) - .5) * sin;
        const bias = Math.sin(state.phase) > 0 ? 1 : -1;
        const ready = profile.externalNavigation || (tick >= state.pressureAt && tick >= state.edgeUntil);
        const direction = ready && bias * offset < .12 ? bias : 0;
        if (ground(px + direction * cos * .32, pz + direction * sin * .32)) {
          strafe = direction;
          if (direction) state.pressureAt = tick + 10;
        }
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
    } else if (!escaping) {
      strafe = 0;
      if (forward < 0 && !backing) forward = 0;
    }
    if (escaping && forward > 0) forward = 0;
    // A sprint jump requires a continuous landing lane. Narrow bridges favor
    // grounded sprinting, where a last-moment change of direction is possible.
    const clearRun = () => {
      const margin = profile.externalNavigation ? .6 : 1.05;
      for (let d = .5; d <= 4.5; d += .5) {
        const x = bot.posX - sin * d, z = bot.posZ + cos * d;
        if (!ground(x, z) || !ground(x + cos * margin, z + sin * margin) || !ground(x - cos * margin, z - sin * margin))
          return false;
        for (let h = 1; h <= 3; h++)
          if (world.getBlock(Math.floor(x), floor + h, Math.floor(z))?.solid) return false;
      }
      return true;
    };
    const reset = bot.pendingKnockback && bot.onGround && !sneak && (escaping
      ? state.escape === 'jump' : this.random() < profile.jumpResetChance * skill.jumpScale);
    const sprint = profile.sprint && forward > 0 && !sneak && !blocking;
    state.obstructionTicks = bot.isCollidedHorizontally ? state.obstructionTicks + 1 : 0;
    const approachJump = sprint && state.mode === 'APPROACH' && distance > 4.8 &&
      bot.onGround && !strafe && Math.abs(turn) < 12 && clearRun();
    return {
      yaw, pitch, moveForward: forward, moveStrafe: strafe, sneak, sprint,
      jump: reset || approachJump || (forward > 0 && !sneak && bot.onGround &&
        state.obstructionTicks >= (profile.obstacleDelay ?? 2)),
      useItem: blocking,
    };
  }

  readyToAttack(bot: LivingEntityState, tick: number) {
    const state = this.state(bot);
    return tick >= state.nextClick && (!this.profile.hitSelect || tick >= state.pauseUntil);
  }

  /** Modules choose the attack window. Combat validates the live ray after movement. */
  attack(sim: Mc189Simulation, bot: LivingEntityState, player = sim.player) {
    const { tickCount: tick, world, profile } = sim;
    const state = this.state(bot);
    const frame = sim.playerFrame(bot);
    if (!bot.alive || !player.alive || bot.isDrawingBow || bot.isBlocking || bot.isUsingItem || bot.leftClickCounter ||
        (frame?.tick === tick && !frame.attack) || !this.readyToAttack(bot, tick)) return;
    const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
    const distance = Math.hypot(x, z);
    if (distance >= 3.8 ||
        Math.abs(wrapAngleTo180(Math.atan2(-x, z) * 180 / Math.PI - bot.yaw)) > 28) return;

    const tilt = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1.42, distance) * 180 / Math.PI;
    if (Math.abs(tilt - bot.pitch) > 40) return;
    const result = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, world, profile, this.random, sim));
    if (result.type === 'attackMiss' && result.reason !== 'MISS' && result.reason !== 'INVULNERABLE') return;
    // Carry fractional ticks so the 20 Hz clock does not quantize every click to the same interval.
    if (tick - state.nextClick >= 1) state.nextClick = tick;
    const rate = state.skill.cps * (.65 + .35 * state.burst) + this.random() * 1.5;
    state.nextClick += 20 / rate;
    if (result.type !== 'attackHit' || result.hitDistance === undefined ||
        result.hitDistance > COMBAT.entityReachSurvival) return;

    state.lastLanded = tick;
    state.mode = 'COMBO_HOLD';
    state.incoming = 0;
    state.tapFrom = tick + 1 + Math.floor(this.random() * 2);
    state.tapUntil = state.tapFrom + Math.min(4, this.profile.wTapTicks + Math.floor(this.random() * 3));
    // Pull back at point-blank range. Further out, mix short S-taps with
    // W releases so the opponent does not simply escape the next ray.
    if (distance < 2.55 || distance < 3 && this.random() < .28) {
      state.backUntil = tick + 2;
      state.backReady = false;
    }
    if (bot.heldItem === 'sword' && state.skill.block > 0) {
      if (state.unguardedHits >= 2 || this.random() < state.skill.block) {
        state.blockUntil = tick + 2 + Math.floor(this.random() * 3);
        state.unguardedHits = 0;
      } else state.unguardedHits++;
    }
    return { ...result, hitDistance: result.hitDistance };
  }
}
