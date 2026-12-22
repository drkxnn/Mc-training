import type { Vec3 } from '../aabb';
import { BED_FOOT, BED_HEAD, SOLID_BLOCK, VoxelWorld, WOOL, type BlockState } from '../world';

export const TEAMS = ['blue', 'red'] as const;
export type Team = typeof TEAMS[number];
export type ArenaId = 'classic' | 'standard';
export const TEAM_COLOR = { blue: 0x347ae8, red: 0xe34954 };
export const VOID_Y = -12;
export const opponent = (team: Team): Team => team === 'blue' ? 'red' : 'blue';
export const sameCell = (a: Vec3, b: Vec3) => a.x === b.x && a.y === b.y && a.z === b.z;
export const center = ({ x, y, z }: Vec3): Vec3 => ({ x: x + .5, y, z: z + .5 });

export interface Base {
  team: Team;
  /** Integer voxel coordinates. Spawn, shops and generators use the center of the cell. */
  forge: Vec3;
  shop: Vec3;
  upgrades: Vec3;
  bed: [Vec3, Vec3];
}

export interface BedwarsMap {
  id: ArenaId;
  world: VoxelWorld;
  bases: Record<Team, Base>;
  diamonds: Vec3[];
  emeralds: Vec3[];
  limits: { x: number; z: number; minY: number; maxY: number };
}

export function inBase(base: Base, p: Vec3) {
  return Math.abs(p.x - .5) <= 5.5 && Math.abs(p.z - base.forge.z - .5) <= 6.5 && p.y >= 0 && p.y < 8;
}

export function bedOwner(map: BedwarsMap, pos: Vec3) {
  return TEAMS.find(t => map.bases[t].bed.some(part => sameCell(part, pos)));
}

/** Manhattan shells leave no accessible face on either half, including the top. */
export function defenseCells({ bed }: Base, layer: 1 | 2 = 1): Vec3[] {
  const cells: Vec3[] = [];
  const low = Math.min(bed[0].z, bed[1].z);
  for (let h = 0; h <= layer; h++) {
    for (let x = -layer; x <= layer; x++) {
      for (let z = low - layer; z <= low + 1 + layer; z++) {
        const d = Math.max(0, low - z, z - low - 1);
        if (h + Math.abs(x) + d === layer) cells.push({ x, y: 1 + h, z });
      }
    }
  }
  return cells;
}

const stone = (tint: number): BlockState => ({ ...SOLID_BLOCK, tint });
export const teamWool = (team: Team): BlockState => ({ ...WOOL, tint: TEAM_COLOR[team] });
const cell = (x: number, z: number, y = 1): Vec3 => ({ x, y, z });

function island(world: VoxelWorld, cx: number, cz: number, w: number, d: number, trim: number) {
  const rim = stone(trim), top = stone(0xb4c4d2), path = stone(0xe4ddca);
  const skirt = stone(0x596a83), keel = stone(0x384966);
  for (let x = -w; x <= w; x++) {
    for (let z = -d; z <= d; z++) {
      const edge = Math.min(w - Math.abs(x), d - Math.abs(z), w + d - 2 - Math.abs(x) - Math.abs(z));
      if (edge < 0) continue;
      const surface = edge === 0 ? rim : x === 0 || z === 0 ? path : top;
      world.setBlock(cx + x, 0, cz + z, surface);
      if (edge > 0) world.setBlock(cx + x, -1, cz + z, skirt);
      if (edge > 1) world.setBlock(cx + x, -2, cz + z, keel);
    }
  }
}

function buildBase(world: VoxelWorld, team: Team, distance: number, defense: boolean): Base {
  const dir = team === 'blue' ? 1 : -1;
  const z = -dir * distance, facing = dir === 1 ? 'south' : 'north';
  const base: Base = {
    team, forge: cell(0, z), shop: cell(-3 * dir, z), upgrades: cell(3 * dir, z),
    bed: [cell(0, z + dir * 3), cell(0, z + dir * 4)],
  };
  const accent = stone(TEAM_COLOR[team]), pillar = stone(0x566785);
  island(world, 0, z, 5, 6, TEAM_COLOR[team]);
  // An open-fronted forge with two stalls and a rooftop pennant.
  for (const x of [-4, 4]) {
    for (const dz of [-3, 1]) world.fillBox(cell(x, z + dir * dz), cell(x, z + dir * dz, 3), pillar);
  }
  world.fillBox(cell(-4, z - dir * 3), cell(4, z - dir * 3, 2), pillar);
  world.fillBox(cell(-4, Math.min(z - dir * 3, z + dir), 4), cell(4, Math.max(z - dir * 3, z + dir), 4), accent);
  world.fillBox(cell(0, z - dir * 2, 5), cell(0, z - dir * 2, 8), pillar);
  world.fillBox(cell(Math.min(dir, dir * 2), z - dir * 2, 7), cell(Math.max(dir, dir * 2), z - dir * 2, 8), accent);
  world.setBlock(0, 0, z, stone(0xefb956));
  for (const npc of [base.shop, base.upgrades]) world.setBlock(npc.x, 0, z, accent);
  world.setBlock(0, 1, base.bed[0].z, { ...BED_FOOT, facing, tint: TEAM_COLOR[team] });
  world.setBlock(0, 1, base.bed[1].z, { ...BED_HEAD, facing, tint: TEAM_COLOR[team] });
  if (defense) for (const p of defenseCells(base)) world.setBlock(p.x, p.y, p.z, teamWool(team), true);
  return base;
}

export function createBedwarsMap(id: ArenaId = 'classic', defense = false): BedwarsMap {
  const world = new VoxelWorld(), rush = id === 'classic';
  const distance = rush ? 18 : 20, side = rush ? 11 : 13;
  const bases = { blue: buildBase(world, 'blue', distance, defense), red: buildBase(world, 'red', distance, defense) };
  const diamonds = [cell(-side, 0), cell(side, 0)];
  const emeralds = [cell(0, -2), cell(0, 2)];
  for (const { x, z } of diamonds) {
    island(world, x, z, 3, 3, 0x4abbd8);
    world.setBlock(x, 0, z, stone(0x7af3fa));
    for (const dz of [-1, 1]) world.setBlock(x + Math.sign(x) * 2, 1, dz, stone(0x5681a7));
  }
  island(world, 0, 0, 4, 4, 0x32ad88);
  for (const p of emeralds) world.setBlock(p.x, 0, p.z, stone(0x56efad));
  for (const x of [-2, 2]) {
    world.fillBox(cell(x, 0), cell(x, 0, 2), stone(0x546a82));
    world.setBlock(x, 1, Math.sign(x), stone(0x88a4b9));
  }
  world.fillBox(cell(-2, 0, 3), cell(2, 0, 3), stone(0x36b499));
  const limits = { x: side + 6, z: distance + 8, minY: -3, maxY: 12 };
  const protectedCells = [...diamonds, ...emeralds, ...TEAMS.flatMap(t => {
    const { forge, shop, upgrades } = bases[t];
    return [forge, shop, upgrades];
  })];
  world.canPlace = p => Math.abs(p.x) <= limits.x && Math.abs(p.z) <= limits.z
    && p.y >= limits.minY && p.y <= limits.maxY
    && (p.y > 3 || !protectedCells.some(c => Math.abs(c.x - p.x) <= 1 && Math.abs(c.z - p.z) <= 1));
  return { id, world, bases, diamonds, emeralds, limits };
}
