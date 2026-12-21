import { attackEntity, replayRandom } from './combat';
import { COMBAT, HITBOX } from './constants';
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

export const smartBotSkills = ['medium', 'hard', 'sweat'] as const;
export type SmartBotSkill = typeof smartBotSkills[number];
const skills = {
  medium: { reaction: 3, resetDelayChance: .55, switchTicks: 10, jumpScale: .5, tracking: .45 },
  hard:   { reaction: 1, resetDelayChance: .18, switchTicks: 6, jumpScale: 1, tracking: .68 },
  sweat:  { reaction: 0, resetDelayChance: .04, switchTicks: 4, jumpScale: 1.5, tracking: .85 },
};

class Decision {
  constructor(readonly skill: typeof skills[SmartBotSkill]) {}
  resetUntil = -Infinity;
  backUntil = -Infinity;
  lateral = 0;
  lastHit = -Infinity;
  side = 1;
  changeAt = 0;
  tradeFrom = Infinity;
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
      state = new Decision(skills[level] ?? skills.hard);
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
    // Aim at the nearest point just inside the body, including above/below eye level.
    const inset = HITBOX.playerWidth / 2 - .04;
    const dx = x - clamp(x, -inset, inset), dz = z - clamp(z, -inset, inset);
    const eye = bot.posY + bot.eyeHeight;
    const dy = eye - clamp(eye, player.posY + .04, player.posY + HITBOX.playerHeight - .04);
    const turn = dx || dz ? wrapAngleTo180(Math.atan2(-dx, dz) * 180 / Math.PI - bot.yaw) : 0;
    const aim = Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
    const track = (delta: number) => clamp(delta * skill.tracking, -profile.turnDegrees, profile.turnDegrees);
    const yaw = bot.yaw + track(turn), pitch = bot.pitch + track(aim - bot.pitch);
    const angle = yaw * Math.PI / 180, sin = Math.sin(angle), cos = Math.cos(angle);
    const vx = player.posX - player.prevPosX, vz = player.posZ - player.prevPosZ;
    const lateral = vx*cos + vz*sin;
    const look = Math.sin((yaw - player.yaw) * Math.PI / 180);
    if (tick >= state.changeAt) {
      const counter = lateral * 5 + look * .45;
      state.side = Math.abs(counter) > .16 && this.random() < .8 ? -Math.sign(counter) : -state.side;
      state.changeAt = tick + skill.switchTicks + Math.floor(this.random() * 7);
    } else if (lateral * state.lateral < 0 && Math.abs(lateral) > .05) {
      state.changeAt = Math.min(state.changeAt, tick + skill.reaction + 1);
    }
    state.lateral = lateral;

    const tapping = tick <= state.resetUntil;
    const facing = Math.abs(turn) <= 55;
    const gap = distance + (vz-bot.motionZ)*cos - (vx-bot.motionX)*sin;
    let forward = !facing ? 0 : tapping ? (tick <= state.backUntil ? -1 : 0)
      : gap > 2.9 ? 1 : gap < 2.58 ? -1 : 0;
    let strafe = facing && profile.strafe && distance < 4.8 ? state.side : 0;

    // Project inertia first. Sample along the path so even a one-cell hole stops a strafe.
    const floor = Math.floor(bot.posY - .01);
    const ground = (px: number, pz: number) => world.getBlock(Math.floor(px), floor, Math.floor(pz))?.solid;
    const px = bot.posX + bot.motionX*2, pz = bot.posZ + bot.motionZ*2;
    const safe = (f: number, s: number) => {
      const length = Math.hypot(f, s) || 1;
      const ux = (s*cos - f*sin)/length, uz = (f*cos + s*sin)/length;
      return [.4, 1, 1.7].every(d => ground(px + ux*d, pz + uz*d));
    };
    let sneak = false;
    if (bot.onGround) {
      if (strafe && !safe(forward, strafe)) strafe = 0;
      if (!safe(forward, strafe)) {
        forward = strafe = 0;
        sneak = true;
      }
      // Brake toward supported ground even if the remaining forward vector is oblique.
      const cx = Number(!!ground(px+.32, pz)) - Number(!!ground(px-.32, pz));
      const cz = Number(!!ground(px, pz+.32)) - Number(!!ground(px, pz-.32));
      if (cx || cz) {
        sneak = true;
        const f = cz*cos - cx*sin, s = cx*cos + cz*sin;
        if (Math.abs(f) > .4) forward = tapping && f > 0 ? 0 : Math.sign(f);
        if (Math.abs(s) > .4) strafe = Math.sign(s);
      }
    } else {
      strafe = 0;
      if (forward < 0) forward = 0;
    }
    const reset = bot.pendingKnockback && bot.onGround && !sneak &&
      this.random() < profile.jumpResetChance * skill.jumpScale;
    if (bot.pendingKnockback && profile.hitSelect) state.tradeFrom = tick + skill.reaction;
    return {
      yaw, pitch, moveForward: forward, moveStrafe: strafe, sneak,
      jump: reset || (!sneak && forward > 0 && bot.isCollidedHorizontally && bot.onGround),
      sprint: profile.sprint && forward > 0 && !sneak,
    };
  }

  /** Called after movement and the sprint packet. Modules may further gate the attack tick. */
  attack(sim: Mc189Simulation, bot: LivingEntityState) {
    const { player, tickCount, world, profile } = sim;
    const state = this.state(bot);
    if (!bot.alive || !player.alive || tickCount <= state.resetUntil ||
        player.hurtResistantTime > player.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor) return;
    // During our own immunity, take the first legal trade instead of waiting for the next click.
    const trading = state.tradeFrom < Infinity &&
      bot.hurtResistantTime > bot.maxHurtResistantTime / COMBAT.invulnerabilityThresholdDivisor;
    if (trading && tickCount < state.tradeFrom) return;
    if (!trading && tickCount - state.lastHit < 10 + state.skill.reaction) return;
    const hit = getMouseOver(world, bot, [player, ...sim.entities], false, profile, 1, sim.projectiles);
    if (hit.type !== 'ENTITY' || hit.entity !== player || hit.distance > COMBAT.entityReachSurvival) return;
    const result = sim.applyServerVelocity(player, 'set', () => attackEntity(bot, player, world, profile, this.random));
    if (result.type !== 'attackHit') return;
    state.lastHit = tickCount;
    state.tradeFrom = Infinity;
    state.resetUntil = tickCount + (this.random() < state.skill.resetDelayChance ? 3 : this.profile.wTapTicks);
    state.backUntil = Math.hypot(player.posX-bot.posX, player.posZ-bot.posZ) < 2.2
      ? tickCount + (this.random() < .5 ? 1 : 2) : tickCount;
    return { ...result, hitDistance: hit.distance };
  }
}
