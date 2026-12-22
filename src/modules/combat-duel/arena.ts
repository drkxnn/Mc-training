import {
  type SmartBotSkill, attackEntity, clamp, getMouseOver, LivingEntityState, Mc189Simulation,
  onUpdateWalkingPlayer, SOLID_BLOCK, VANILLA_189_PROFILE, VoxelWorld, wrapAngleTo180,
  type MovementInput, type ServerPhysicsProfile, type TickInput,
} from '../../core/physics/mc189';
import { useAppStore } from '../../core/storage/appStore';

export type Bot = 'approach' | 'strafe' | 'trade';
export type Focus = 'w-tap' | 's-tap' | 'block-hit' | 'free';
export type Knockback = Pick<ServerPhysicsProfile,
  'knockbackHorizontal' | 'knockbackVertical' | 'knockbackExtraHorizontal' | 'knockbackFriction'>;
export interface CombatConfig {
  smartBotAi: boolean;
  smartBotSkill?: SmartBotSkill;
  bot: Bot;
  focus: Focus;
  goal: '20s' | '30s' | '60s' | '20hits' | '40hits' | 'endless';
  profile: Knockback;
  proximityCounterHit: boolean;
  proximityHitRange: number;
}

export const vanilla: Knockback = {
  knockbackHorizontal: VANILLA_189_PROFILE.knockbackHorizontal,
  knockbackVertical: VANILLA_189_PROFILE.knockbackVertical,
  knockbackExtraHorizontal: VANILLA_189_PROFILE.knockbackExtraHorizontal,
  knockbackFriction: VANILLA_189_PROFILE.knockbackFriction,
};
export const defaults: CombatConfig = {
  smartBotAi: true, smartBotSkill: 'advanced',
  bot: 'approach', focus: 'w-tap', goal: 'endless', profile: vanilla,
  proximityCounterHit: false, proximityHitRange: 2.2,
};
export const WALL = Object.freeze({ ...SOLID_BLOCK });

function face(bot: LivingEntityState, player: LivingEntityState) {
  const x = player.posX - bot.posX, z = player.posZ - bot.posZ;
  const distance = Math.hypot(x, z);
  if (distance > 0.001) {
    const yaw = Math.atan2(-x, z) * 180 / Math.PI;
    bot.yaw += wrapAngleTo180(yaw - bot.yaw);
  }
  bot.pitch = Math.atan2(bot.posY + bot.eyeHeight - player.posY - 1, distance) * 180 / Math.PI;
  return distance;
}

export function combatArena(config: CombatConfig, readInput: () => TickInput) {
  const world = new VoxelWorld().fillBox({ x: -14, y: 0, z: -14 }, { x: 13, y: 0, z: 13 });
  for (const side of [-15, 14]) {
    world.fillBox({ x: side, y: 1, z: -15 }, { x: side, y: 5, z: 14 }, WALL);
    world.fillBox({ x: -14, y: 1, z: side }, { x: 13, y: 5, z: side }, WALL);
  }
  const player = new LivingEntityState(0.5, 1, -3, true);
  player.pitch = player.prevPitch = 8;
  const dummy = new LivingEntityState(0.5, 1, 1, true);
  dummy.yaw = dummy.prevYaw = 180;
  dummy.heldItem = 'sword';

  function steer(bot: LivingEntityState, tick: number): MovementInput {
    const distance = face(bot, player);
    const trade = config.bot === 'trade';
    const forward = clamp((distance - (trade ? 2.4 : 2)) * 1.4, -1, 1);
    const strafe = config.bot === 'strafe' ? (Math.floor(tick / 16) % 2 ? -1 : 1) : 0;
    return { moveForward: forward, moveStrafe: strafe, sprint: trade && forward > 0.8 };
  }

  return new Mc189Simulation({
    world, player, entities: [dummy], smartBotAi: config.smartBotAi, smartBotSkill: config.smartBotSkill,
    profile: { simulatedPingMs: useAppStore.getState().settings.simulatedPingMs, ...config.profile },
    entityInput: steer,
    readInput: () => ({ ...readInput(), heldItem: 'sword' }),
  });
}

// After both actors move, use the same survival ray and combat routine as a player.
export function tradeAttack(sim: Mc189Simulation) {
  const bot = sim.entities[0];
  if (sim.botAi) return !!sim.botAi.attack(sim, bot);
  onUpdateWalkingPlayer(bot);
  face(bot, sim.player);
  const target = getMouseOver(sim.world, bot, [sim.player], false, sim.profile);
  if (target.type !== 'ENTITY') return false;
  return sim.applyServerVelocity(sim.player, 'set', () =>
    attackEntity(bot, sim.player, sim.world, sim.profile)).type === 'attackHit';
}
