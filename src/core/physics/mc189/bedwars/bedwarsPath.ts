import type { Vec3 } from '../aabb';
import type { LivingEntityState } from '../entities';
import { isFullCube, type VoxelWorld } from '../world';
import { sameCell, type BedwarsMap } from './bedwarsMap';

export const directions = [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }];
export const below = (p: Vec3): Vec3 => ({ ...p, y: p.y - 1 });
export const footCell = (e: LivingEntityState): Vec3 => ({
  x: Math.floor(e.posX), y: Math.floor(e.posY + .01), z: Math.floor(e.posZ),
});
export const distanceXZ = (e: LivingEntityState, p: Vec3) => Math.hypot(e.posX - p.x - .5, e.posZ - p.z - .5);
export const solid = (w: VoxelWorld, p: Vec3) => {
  const block = w.getBlock(p.x, p.y, p.z);
  return !!block && isFullCube(block);
};
export const space = (w: VoxelWorld, { x, y, z }: Vec3) =>
  !w.getBlock(x, y, z)?.solid && !w.getBlock(x, y + 1, z)?.solid;
export const walkable = (w: VoxelWorld, p: Vec3) => solid(w, below(p)) && space(w, p);

/** A sneaking player's center can already be over air. Use the actual supporting neighbor in that case. */
export function standingCell(world: VoxelWorld, actor: LivingEntityState) {
  const feet = footCell(actor);
  if (solid(world, below(feet))) return feet;
  for (const { x, z } of directions) {
    const p = { x: feet.x + x, y: feet.y, z: feet.z + z };
    if (distanceXZ(actor, p) < .96 && solid(world, below(p))) return p;
  }
  return feet;
}

interface Node {
  cell: Vec3;
  parent?: Node;
  cost: number;
  score: number;
  blocks: number;
}
const key = (p: Vec3) => (p.x + 32) * 4096 + (p.z + 32) * 64 + p.y + 8;
const heuristic = (p: Vec3, goal: Vec3) =>
  Math.abs(p.x - goal.x) + Math.abs(p.z - goal.z) + Math.abs(p.y - goal.y);

/**
 * A* over feet cells. A missing floor costs one real block. A vertical edge means
 * jump, look down, then build underfoot. Only the controller can change the world.
 */
export function findBedwarsPath(map: BedwarsMap, from: Vec3, goal: Vec3, wool: number): Vec3[] | null {
  const { world, limits } = map;
  if (!space(world, goal)) return null;
  const start = { cell: from, cost: 0, score: 0, blocks: 0 };
  const open: Node[] = [start];
  const best = new Map<number, number>([[key(from), 0]]);
  const canBuild = (p: Vec3) => (world.canPlace?.(p) ?? true) && !world.getBlock(p.x, p.y, p.z);
  function add(parent: Node, cell: Vec3, stepCost: number, build = false) {
    const blocks = parent.blocks + Number(build);
    if (blocks > wool) return;
    const cost = parent.cost + stepCost, id = key(cell);
    if (cost >= (best.get(id) ?? Infinity)) return;
    best.set(id, cost);
    open.push({ parent, cell, cost, blocks, score: cost + heuristic(cell, goal) });
  }

  for (let visited = 0; open.length && visited < 2400; visited++) {
    let pick = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].score < open[pick].score || (open[i].score === open[pick].score && open[i].cost > open[pick].cost)) pick = i;
    }
    const node = open[pick];
    open[pick] = open[open.length - 1];
    open.pop();
    const p = node.cell;
    if (node.cost !== best.get(key(p))) continue;
    if (sameCell(p, goal)) {
      const result: Vec3[] = [];
      for (let n: Node | undefined = node; n?.parent; n = n.parent) result.push(n.cell);
      return result.reverse();
    }
    let wall = false;
    const canJump = !world.getBlock(p.x, p.y + 2, p.z)?.solid;
    for (const d of directions) {
      const x = p.x + d.x, z = p.z + d.z;
      if (Math.abs(x) > limits.x || Math.abs(z) > limits.z) continue;
      const next = { x, y: p.y, z };
      if (!space(world, next)) {
        const up = { ...next, y: p.y + 1 };
        if (canJump && walkable(world, up)) add(node, up, 2.4);
        else if (solid(world, up)) wall = true;
        continue;
      }
      if (solid(world, below(next))) add(node, next, 1);
      else {
        const down = below(next);
        if (walkable(world, down)) add(node, down, 1.4);
        else if (space(world, down) && walkable(world, below(down))) add(node, below(down), 1.8);
        else if (canBuild(down)) add(node, next, 3.4, true);
      }
    }
    if (canJump && (wall || goal.y > p.y) && canBuild(p) && space(world, p)) {
      add(node, { ...p, y: p.y + 1 }, 5, true);
    }
  }
  return null;
}
