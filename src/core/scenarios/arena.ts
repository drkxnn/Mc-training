import {
  attackEntity, BEDWARS_FIREBALL_PROFILE, getMouseOver, ICE, LivingEntityState,
  Mc189Simulation, onUpdateWalkingPlayer, PACKED_ICE, SLIME, SOLID_BLOCK, VoxelWorld, WATER,
  type MovementInput,
} from '../physics/mc189';
import type { Bot, DrillBlueprintV1, Spawn } from './schema';

const materials = { solid: SOLID_BLOCK, ice: ICE, packed_ice: PACKED_ICE, slime: SLIME, water: WATER };

export function spawn({ x, y, z, yaw, pitch }: Spawn) {
  const e = new LivingEntityState(x, y, z, true);
  e.yaw = e.prevYaw = yaw;
  e.pitch = e.prevPitch = pitch;
  e.isPlayer = true;
  return e;
}

function steer(e: LivingEntityState, bot: Bot, sim: Mc189Simulation, tick: number): MovementInput {
  const { player } = sim;
  const dx = player.posX - e.posX, dz = player.posZ - e.posZ;
  const distance = Math.hypot(dx, dz);
  const speed = bot.baiting && tick % 50 >= 40 ? -bot.speed : bot.speed;
  if (bot.type === 'bridge_runner') return { moveForward: speed, sprint: speed >= 0.9 };
  e.yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
  e.pitch = Math.atan2(e.posY - player.posY + 0.35, distance) * 180 / Math.PI;
  const strafe = (tick % 32 < 16 ? 1 : -1) * speed;
  switch (bot.type) {
    case 'fireball_shooter':
      if (tick % 45 === 10) sim.launchFireball(e);
      return { moveStrafe: strafe };
    case 'strafe': return { moveStrafe: strafe };
    case 'approach': return { moveForward: distance > 1 ? speed : 0 };
    case 'trade':
    case 'bridge_fighter': {
      onUpdateWalkingPlayer(e);
      if (tick % 12 === 0 && getMouseOver(sim.world, e, [player], false, sim.profile).type === 'ENTITY') {
        sim.applyServerVelocity(player, 'set', () => attackEntity(e, player, sim.world, sim.profile));
      }
      const rush = bot.type === 'bridge_fighter';
      return { moveForward: distance > (rush ? 1 : 2.2) ? speed : 0, sprint: rush, jump: rush && e.isCollidedHorizontally };
    }
  }
}

export function createArena(b: DrillBlueprintV1, ping = 0, impulse = true, smartBotAi = false) {
  const world = new VoxelWorld();
  for (const p of b.world.primitives) world.fillBox(p.min, p.max, materials[p.block]);
  const player = spawn(b.world.playerSpawn);
  const kb = b.rules.startKnockback;
  if (impulse && kb) {
    player.motionX = kb.x;
    player.motionY = kb.y;
    player.motionZ = kb.z;
    player.onGround = false;
  }
  const entities = b.entities.bots.map(bot => spawn(bot.spawn));
  const fireballProfile = { ...BEDWARS_FIREBALL_PROFILE, ...b.physics?.fireballProfile };
  const sim: Mc189Simulation = new Mc189Simulation({
    world, player, entities, disableRandomSpread: true,
    profile: { ...b.physics?.profile, simulatedPingMs: b.physics?.simulatedPingMs ?? ping },
    fireballProfile: { ...fireballProfile, cooldownTicks: b.loadout.fireballCooldown ?? fireballProfile.cooldownTicks },
    smartBotAi,
    botActive: e => b.entities.bots[entities.indexOf(e)].type !== 'fireball_shooter',
    entityInput: (e, tick): MovementInput => steer(e, b.entities.bots[entities.indexOf(e)], sim, tick),
  });
  if (sim.botAi) sim.subscribe(event => {
    if (event.type === 'tick') entities.forEach((bot, i) => {
      if (b.entities.bots[i].type !== 'fireball_shooter') sim.botAi?.attack(sim, bot);
    });
  });
  return sim;
}
