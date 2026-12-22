import {
  attackEntity, BEDWARS_FIREBALL_PROFILE, getMouseOver, ICE, LivingEntityState, wrapAngleTo180,
  Mc189Simulation, onUpdateWalkingPlayer, PACKED_ICE, SLIME, SOLID_BLOCK, VoxelWorld, WATER,
  BED_FOOT, BED_HEAD, BLAST_GLASS, ENDSTONE, OBSIDIAN, WOOD_PLANKS, WOOL, ladderBlock, terrain,
  type SmartBotSkill, type BlockState, type MovementInput,
} from '../physics/mc189';
import type { Bot, Cell, DrillBlueprintV1, Material, Spawn } from './schema';

const materials: Record<Material, BlockState> = {
  solid: SOLID_BLOCK, ice: ICE, packed_ice: PACKED_ICE, slime: SLIME, water: WATER, ladder: ladderBlock('north'),
  wool: WOOL, wood_planks: WOOD_PLANKS, endstone: ENDSTONE, obsidian: OBSIDIAN, blast_glass: BLAST_GLASS,
  bed_head: BED_HEAD, bed_foot: BED_FOOT, goal: { ...terrain('buildable_all'), goal: true },
  no_place: terrain('no_place'), buildable_all: terrain('buildable_all'), ladder_only: terrain('ladder_only'),
  water_only: terrain('water_only'), player_placed: terrain('player_placed'),
};

export function stateForCell({ block, facing }: Pick<Cell, 'block' | 'facing'>): BlockState {
  return facing && block === 'ladder' ? ladderBlock(facing)
    : facing && (block === 'bed_head' || block === 'bed_foot') ? { ...materials[block], facing } : materials[block];
}

// Ordered overlays are shared by the runner and the editor, including overlapping primitives.
export function* cells(world: DrillBlueprintV1['world']): Generator<Cell> {
  for (const { min, max, block } of world.primitives) {
    for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++)
      for (let z = min.z; z <= max.z; z++) yield { x, y, z, block };
  }
  yield* world.blocks ?? [];
}

export function buildWorld(source: DrillBlueprintV1['world']) {
  const world = new VoxelWorld();
  for (const { x, y, z, block, facing } of cells(source)) {
    const state = stateForCell({ block, facing });
    world.setBlock(x, y, z, state, block === 'player_placed');
  }
  return world;
}

export function spawn({ x, y, z, yaw, pitch }: Spawn) {
  const e = new LivingEntityState(x, y, z, true);
  e.yaw = e.prevYaw = yaw;
  e.pitch = e.prevPitch = pitch;
  e.isPlayer = true;
  return e;
}

export function spawnBot(bot: Bot) {
  const e = spawn(bot.spawn);
  e.heldItem = bot.type === 'fireball_shooter' ? 'fireball'
    : bot.type === 'stationary' || bot.type === 'bridge_runner' ? 'hand' : 'sword';
  return e;
}

function steer(e: LivingEntityState, bot: Bot, sim: Mc189Simulation, tick: number): MovementInput {
  if (bot.type === 'stationary' || tick <= 0) return {};
  const { player } = sim;
  const dx = player.posX - e.posX, dz = player.posZ - e.posZ;
  const distance = Math.hypot(dx, dz);
  const speed = bot.baiting && tick % 50 >= 40 ? -bot.speed : bot.speed;
  if (bot.type === 'bridge_runner') return { yaw: bot.spawn.yaw, moveForward: speed, sprint: speed >= 0.9 };
  e.yaw += wrapAngleTo180(Math.atan2(-dx, dz) * 180 / Math.PI - e.yaw);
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

export function createArena(b: DrillBlueprintV1, ping = 0, impulse = true, smartBotAi = true,
  smartBotSkill: SmartBotSkill = 'advanced') {
  const world = buildWorld(b.world);
  const player = spawn(b.world.playerSpawn);
  const kb = b.rules.startKnockback;
  if (impulse && kb) {
    player.motionX = kb.x;
    player.motionY = kb.y;
    player.motionZ = kb.z;
    player.onGround = false;
  }
  const entities = b.entities.bots.map(spawnBot);
  const config = (e: LivingEntityState) => b.entities.bots[entities.indexOf(e)];
  const smart = (bot: Bot) => bot.type !== 'stationary' && bot.type !== 'fireball_shooter'
    && (bot.smartBotAi ?? smartBotAi);
  const starts = new WeakMap<LivingEntityState, number>();
  const elapsed = (e: LivingEntityState, tick: number) => {
    if (!starts.has(e)) starts.set(e, tick - 1 + Math.ceil((config(e).botStartDelaySec ?? 0) * 20));
    return tick - starts.get(e)!;
  };
  const active = (e: LivingEntityState, tick: number) => smart(config(e)) && elapsed(e, tick) > 0;
  const fireballProfile = { ...BEDWARS_FIREBALL_PROFILE, ...b.physics?.fireballProfile };
  const sim: Mc189Simulation = new Mc189Simulation({
    world, player, entities, disableRandomSpread: true,
    profile: { ...b.physics?.profile, simulatedPingMs: b.physics?.simulatedPingMs ?? ping },
    fireballProfile: { ...fireballProfile, cooldownTicks: b.loadout.fireballCooldown ?? fireballProfile.cooldownTicks },
    hasteLevel: b.loadout.hasteLevel, efficiencyLevel: b.loadout.efficiencyLevel,
    smartBotAi: b.entities.bots.some(smart), botActive: active, botSpeed: e => config(e).speed,
    smartBotSkill: e => config(e).smartBotSkill ?? smartBotSkill,
    entityInput: (e, tick): MovementInput => steer(e, config(e), sim, elapsed(e, tick)),
  });
  if (sim.botAi) sim.subscribe(event => {
    if (event.type === 'tick') entities.forEach(bot => {
      if (active(bot, event.tick)) sim.botAi?.attack(sim, bot);
    });
  });
  return sim;
}
