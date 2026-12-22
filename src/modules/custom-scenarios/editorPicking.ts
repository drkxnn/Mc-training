import { AxisAlignedBB, eyePosition, getRotationVector, traceSegment,
  type Mc189Simulation, type Vec3, type VoxelWorld } from '../../core/physics/mc189';
import type { DrillBlueprintV1, Spawn, Zone } from '../../core/scenarios/schema';
import type { Marker, Selection } from './blueprintEditor';

export function box({ min, max }: Zone) {
  return new AxisAlignedBB(min.x, min.y, min.z, max.x, max.y, max.z);
}

export function markerBox(p: Spawn) {
  return new AxisAlignedBB(p.x - .37, p.y, p.z - .37, p.x + .37, p.y + 1.84, p.z + .37);
}

const along = (o: Vec3, d: Vec3, distance: number) => ({
  x: o.x + distance * d.x, y: o.y + distance * d.y, z: o.z + distance * d.z,
});

export function markerAtRay(drill: DrillBlueprintV1, origin: Vec3, dir: Vec3, reach: number) {
  let nearest = reach;
  let marker: Marker | undefined;
  const end = along(origin, dir, reach);
  function check(key: Marker, bounds: AxisAlignedBB) {
    const d = bounds.contains(origin) ? 0 : bounds.calculateIntercept(origin, end)?.distance;
    if (d !== undefined && d < nearest) {
      nearest = d;
      marker = key;
    }
  }
  check('player', markerBox(drill.world.playerSpawn));
  drill.entities.bots.forEach((bot, i) => check(i, markerBox(bot.spawn)));
  // A spawn inside a zone is a smaller and more specific target.
  if (marker === undefined) {
    if (drill.rules.goalZone) check('goal', box(drill.rules.goalZone));
    if (drill.entities.gridTargets) check('grid', box(drill.entities.gridTargets.zone));
  }
  return marker;
}

// Use the engine's exact block bounds (including beds, water and ladders).
// Segment long orbit rays so the survival ray's per-call step cap still holds.
export function pickRay(world: VoxelWorld, origin: Vec3, dir: Vec3, planeY: number, planeOnly = false, reach = 1200) {
  if (!planeOnly) {
    for (let distance = 0; distance < reach; distance += 80) {
      const hit = traceSegment(world, along(origin, dir, distance), along(origin, dir, Math.min(distance + 80, reach)), false, true);
      if (hit) return { selection: { pos: hit.blockPos, face: hit.face } as Selection, distance: distance + hit.distance };
    }
  }
  const t = (planeY - origin.y) / dir.y;
  if (!(t > 0 && t <= reach)) return { selection: undefined, distance: reach };
  const x = Math.floor(origin.x + dir.x * t), z = Math.floor(origin.z + dir.z * t);
  const selection = Math.abs(x) <= 256 && Math.abs(z) <= 256 ? { pos: { x, y: planeY, z } } : undefined;
  return { selection: selection as Selection | undefined, distance: reach };
}

export function pick(sim: Mc189Simulation, planeY: number): Selection | undefined {
  return pickRay(sim.world, eyePosition(sim.player), getRotationVector(sim.player.yaw, sim.player.pitch), planeY, false, 64).selection;
}
