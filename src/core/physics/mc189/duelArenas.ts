import { LivingEntityState } from './entities';
import { SOLID_BLOCK, VoxelWorld, type BlockState } from './world';

export const DUEL_WALL = Object.freeze({ ...SOLID_BLOCK });

export function duelArena() {
  const world = new VoxelWorld().fillBox({ x: -14, y: 0, z: -14 }, { x: 13, y: 0, z: 13 });
  for (const side of [-15, 14]) {
    world.fillBox({ x: side, y: 1, z: -15 }, { x: side, y: 5, z: 14 }, DUEL_WALL);
    world.fillBox({ x: -14, y: 1, z: side }, { x: 13, y: 5, z: side }, DUEL_WALL);
  }
  const player = new LivingEntityState(.5, 1, -3, true);
  player.pitch = player.prevPitch = 8;
  const opponent = new LivingEntityState(.5, 1, 1, true);
  opponent.yaw = opponent.prevYaw = 180;
  opponent.heldItem = 'sword';
  return { world, player, opponent };
}

export function bridgeArena(length: number, width: 1 | 2, holding = false, start: BlockState = SOLID_BLOCK,
  goal: BlockState = { ...SOLID_BLOCK, goal: true }) {
  const world = new VoxelWorld()
    .fillBox({ x: -2, y: 0, z: -5 }, { x: 2, y: 0, z: -1 }, start)
    .fillBox({ x: 0, y: 0, z: 0 }, { x: width - 1, y: 0, z: length - 1 }, start)
    .fillBox({ x: -2, y: 0, z: length }, { x: 2, y: 0, z: length + 4 }, goal);
  const player = new LivingEntityState(.5, 1, holding ? length / 2 - 2 : .5, true);
  player.pitch = player.prevPitch = holding ? 9 : 3;
  const opponent = new LivingEntityState(.5, 1, holding ? length / 2 + 2 : length - .5, true);
  opponent.isPlayer = true;
  opponent.yaw = opponent.prevYaw = 180;
  opponent.heldItem = 'sword';
  return { world, player, opponent };
}
