import { FACE_NORMAL, type BlockFace, type Vec3 } from '../aabb';
import type { LivingEntityState, MovementInput } from '../entities';
import { clamp } from '../math';
import { checkPlacement, placeBlock } from '../placement';
import { eyePosition, getBlockReachDistance, getMouseOver, getRotationVector, traceSegment } from '../raycast';
import { type BlockState, type VoxelWorld } from '../world';
import { blockFor, type MaterialItem } from './bedwarsItems';
import { center, opponent, sameCell, type Team } from './bedwarsMap';
import type { BedwarsMatch } from './bedwarsMatch';
import { below, directions, distanceXZ, findBedwarsPath, solid, space, standingCell } from './bedwarsPath';

export function facePoint(actor: LivingEntityState, point: Vec3) {
  const x = point.x - actor.posX, z = point.z - actor.posZ;
  return {
    yaw: Math.atan2(-x, z) * 180 / Math.PI,
    pitch: Math.atan2(actor.posY + actor.eyeHeight - point.y, Math.hypot(x, z)) * 180 / Math.PI,
  };
}

/** Find a visible face of an actual neighbor. Even beds use their real (short) bounds. */
export function placementAim(world: VoxelWorld, actor: LivingEntityState, dest: Vec3, material: BlockState) {
  if (world.getBlock(dest.x, dest.y, dest.z) || world.canPlace?.(dest) === false
    || material.bounds.offset(dest.x, dest.y, dest.z).intersectsWith(actor.boundingBox)) return;
  const eye = eyePosition(actor);
  for (const face of ['UP', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'DOWN'] as BlockFace[]) {
    const d = FACE_NORMAL[face], x = dest.x - d.x, y = dest.y - d.y, z = dest.z - d.z;
    const b = world.getBlock(x, y, z)?.bounds;
    if (!b) continue;
    const point = {
      x: x + (b.minX + b.maxX) / 2 + d.x * ((b.maxX - b.minX) / 2 - .004),
      y: y + (b.minY + b.maxY) / 2 + d.y * ((b.maxY - b.minY) / 2 - .004),
      z: z + (b.minZ + b.maxZ) / 2 + d.z * ((b.maxZ - b.minZ) / 2 - .004),
    };
    // The quantized 1.8.9 look vector can clip a corner that the ideal line narrowly misses.
    const aim = facePoint(actor, point);
    const dir = getRotationVector(aim.yaw, aim.pitch), reach = getBlockReachDistance();
    const hit = traceSegment(world, eye, { x: eye.x + dir.x * reach, y: eye.y + dir.y * reach, z: eye.z + dir.z * reach });
    if (hit && hit.face === face && hit.distance <= getBlockReachDistance() && sameCell(hit.blockPos, { x, y, z })) {
      return aim;
    }
  }
}

export function botRay(match: BedwarsMatch, team: Team = 'red') {
  return getMouseOver(match.world, match.sides[team].actor, [match.sides[opponent(team)].actor],
    false, match.profile, 1, match.projectiles);
}

export function placeFromInventory(match: BedwarsMatch, dest: Vec3, item: MaterialItem, team: Team = 'red') {
  const side = match.sides[team];
  if (!side.actor.alive || !side.inventory[item]) return false;
  const hit = botRay(match, team), material = blockFor(side, item)!;
  const entities = [side.actor, match.sides[opponent(team)].actor, ...match.primedTnt];
  const checked = checkPlacement(match.world, hit, entities, material);
  if (checked.type !== 'blockPlaced' || !sameCell(checked.blockPos, dest)) return false;
  const result = placeBlock(match.world, hit, entities, material);
  if (result.type !== 'blockPlaced') return false;
  side.inventory[item]--;
  match.swingBotArm(side.actor);
  return true;
}

function walk(bot: LivingEntityState, dest: Vec3, speed: number, sneak = false): MovementInput {
  const point = center(dest);
  const x = point.x - bot.posX - bot.motionX * 1.65;
  const z = point.z - bot.posZ - bot.motionZ * 1.65;
  const distance = Math.hypot(x, z);
  if (distance < .035) return { yaw: bot.yaw, pitch: 8, sneak };
  return {
    yaw: Math.atan2(-x, z) * 180 / Math.PI, pitch: 8, sneak,
    moveForward: Math.min(speed, distance * (sneak ? 6 : 3.2)),
  };
}

export interface NavCommand {
  input: MovementInput;
  place?: Vec3;
}

/** Routes are cached until the goal changes, the next cell is obstructed, or progress stalls for 2.5 seconds. */
export class BedwarsNavigator {
  path: Vec3[] = [];
  goal?: Vec3;
  private lastProgress = 0;
  lastTick = -1;
  private closest = Infinity;
  private tower?: Vec3;
  private retryAt = 0;
  private checkLaneAt = 0;
  replans = 0;
  stalled = 0;
  noRoute = false;

  reset() {
    this.goal = this.tower = undefined;
    this.path = [];
    this.noRoute = false;
    this.retryAt = this.checkLaneAt = 0;
    this.closest = Infinity;
  }

  navigate(match: BedwarsMatch, goal: Vec3, level: number, team: Team = 'red'): NavCommand {
    const { world, tickCount: tick } = match, { actor, inventory } = match.sides[team];
    if (tick - this.lastTick > 1) this.lastProgress = tick;
    this.lastTick = tick;
    const at = standingCell(world, actor);
    if (this.tower && !actor.onGround) {
      return { input: { yaw: actor.yaw, pitch: 90 }, place: this.tower };
    }
    this.tower = undefined;
    const first = this.path[0];
    const changed = !this.goal || !sameCell(this.goal, goal);
    const stuck = !changed && actor.onGround && tick - this.lastProgress >= 50;
    if (stuck) this.stalled++;
    const blocked = first && (!space(world, first) || distanceXZ(actor, first) > 2.2);
    // A rival can extend a bridge after the original A* search. Recheck
    // adjacent lanes before spending more wool on a parallel crossing.
    const lane = first && actor.onGround && tick >= this.checkLaneAt && !solid(world, below(first))
      && directions.some(d => world.isPlaced(first.x + d.x, first.y - 1, first.z + d.z) &&
        (first.x + d.x !== at.x || first.z + d.z !== at.z));
    if (actor.onGround && (changed || blocked || stuck || lane || (!first && tick >= this.retryAt && !sameCell(at, goal)))) {
      this.goal = goal;
      this.closest = Infinity;
      this.lastProgress = tick;
      this.replans++;
      const route = findBedwarsPath(match.map, at, goal, inventory.wool);
      this.noRoute = !route;
      this.path = route ?? [];
      this.retryAt = tick + 12;
      this.checkLaneAt = tick + 15;
    }
    while (actor.onGround && this.path.length && distanceXZ(actor, this.path[0]) < .29
      && Math.abs(actor.posY - this.path[0].y) < .1) {
      this.path.shift();
      this.lastProgress = tick;
      this.closest = Infinity;
    }
    const next = this.path[0];
    if (!next) return { input: this.noRoute ? { sneak: true } : walk(actor, goal, .6, true) };
    const distance = distanceXZ(actor, next) + Math.abs(actor.posY - next.y);
    if (distance < this.closest - .06) {
      this.closest = distance;
      this.lastProgress = tick;
    }
    const floor = below(next);
    if (!solid(world, floor)) {
      if (!actor.onGround || !inventory.wool) return { input: { sneak: true } };
      if (next.x === at.x && next.z === at.z && next.y === at.y + 1) {
        if (distanceXZ(actor, at) > .14) return { input: walk(actor, at, .55, true) };
        this.tower = floor;
        return { input: { yaw: actor.yaw, pitch: 90, jump: true } };
      }
      const dx = next.x - at.x, dz = next.z - at.z;
      if (Math.abs(dx) + Math.abs(dz) !== 1 || at.y !== next.y) {
        this.reset();
        return { input: { sneak: true } };
      }
      // Back up over the lip until a ray can hit its side, never place against an invented face.
      const aim = placementAim(world, actor, floor, blockFor(match.sides[team], 'wool')!);
      if (aim) return { input: { ...aim, sneak: true }, place: floor };
      const offsetX = actor.posX - at.x - .5, offsetZ = actor.posZ - at.z - .5;
      const along = dx * offsetX + dz * offsetZ;
      const across = dz * offsetX - dx * offsetZ;
      const yaw = Math.atan2(dx, -dz) * 180 / Math.PI;
      const drift = dx * actor.motionX + dz * actor.motionZ;
      // Brake before momentum can carry the full 0.6-wide footprint off
      // the lip. Beginners stay crouched until the target is supported.
      const sneak = !level || along > [-1, -.15, 0, .1, .2][level] ||
        along + Math.max(0, drift) * 2 > .43 || Math.abs(across) > .18;
      return { input: { yaw, pitch: 82, sneak, moveStrafe: clamp(across * 5, -1, 1),
        moveForward: Math.abs(across) > .26 ? 0 : -1 } };
    }
    const speed = [.68, .8, .93, 1, 1][level];
    const x = Math.floor(actor.posX + actor.motionX * 2.2);
    const z = Math.floor(actor.posZ + actor.motionZ * 2.2);
    const beyondEdge = actor.onGround && !world.getBlock(x, at.y - 1, z)?.solid
      && !world.getBlock(x, at.y - 2, z)?.solid && !world.getBlock(x, at.y - 3, z)?.solid;
    const input = walk(actor, next, speed, beyondEdge);
    if (next.y > actor.posY + .5 && actor.onGround) input.jump = true;
    if (distance > 1.15 && actor.onGround && !input.jump && !input.sneak && this.path[1] && solid(world, below(this.path[1]))) {
      input.sprint = level > 1;
    }
    return { input };
  }
}
