import { GOAL } from '../../core/render/roundRun';
import { ladderBlock, terrain as surfaceBlock, VoxelWorld, type BlockState } from '../../core/physics/mc189';

// Coordinates refer to the lower corner of the floor block. Travel is usually along +Z.
export type Platform = [x: number, y: number, z: number, width: number, length: number];
type Box = [...Platform, height: number, block?: BlockState];
export type Item = 'block' | 'ladder' | 'water_bucket' | 'tnt';
export interface Segment {
  hint: string;
  target: Platform;
  terrain?: Box[];
  stock?: Partial<Record<Item, number>>;
  requirement?: 'wall' | 'climb' | 'catch' | 'mlg' | 'blast';
}

export interface Course {
  title: string;
  start: Platform;
  // Every intermediate target is a checkpoint. Only the last one is the finish.
  segments: Segment[];
}

const ladder = ladderBlock('north');
const climb = (floor: number, z: number): Segment => ({
  hint: 'An die Leitern springen und nach oben laufen',
  target: [-1, floor + 4, z, 3, 5], requirement: 'climb',
  terrain: [[-1, floor - 2, z, 3, 1, 6], [-1, floor - 1, z - 1, 3, 1, 6, ladder]],
});

export const courses = {
  'classic-speed': {
    title: 'Classic Speed', start: [-1, 0, -6, 3, 7],
    segments: [
      { hint: '3-Block-Sprung', target: [-1, 0, 4, 3, 5] },
      { hint: '4-Block-Sprint-Jump mit Anlauf', target: [-1, 0, 13, 3, 5] },
      { hint: 'Zwei Stufen nach oben', terrain: [[0, 1, 20, 2, 3, 1]], target: [0, 2, 25, 3, 4] },
      { hint: '45° nach links, dann zurück', terrain: [[5, 2, 31, 3, 3, 1]], target: [0, 1, 36, 3, 4] },
    ],
  },
  'neo-precision': {
    title: 'Neo Precision', start: [0, 0, -5, 1, 6],
    segments: [
      { hint: '1-Block-Neo außen herum', terrain: [[0, 1, 1, 1, 1, 4]], target: [0, 0, 2, 1, 5] },
      { hint: '2-Block-Neo mit Anlauf', terrain: [[0, 1, 7, 1, 2, 4]], target: [0, 0, 9, 1, 6] },
      { hint: 'Headhitter unter der Decke', terrain: [[0, 3, 11, 1, 4, 1]], target: [0, 0, 17, 1, 4] },
      { hint: 'Enge Ecken', terrain: [[2, 0, 22, 1, 2, 1], [1, 1, 23, 1, 1, 3]], target: [0, 0, 25, 1, 4] },
    ],
  },
  'wall-block-parkour': {
    title: 'Wall Block Parkour', start: [-1, 0, -4, 2, 5],
    segments: [
      { hint: 'Seitlich an der Wand verlängern', terrain: [[1, -3, 0, 1, 11, 11]],
        target: [-1, 0, 10, 2, 4], stock: { block: 10 }, requirement: 'wall' },
      { hint: 'Um die Ecke nach links (+X) bauen', terrain: [[1, -3, 14, 1, 6, 11], [2, -3, 19, 7, 1, 11]],
        target: [8, 0, 20, 4, 2], stock: { block: 16 }, requirement: 'wall' },
      { hint: 'An der Wand drei Blöcke hochbauen', terrain: [[10, -3, 22, 1, 10, 14]],
        target: [8, 3, 31, 2, 5], stock: { block: 14 }, requirement: 'wall' },
      { hint: 'Letzte Extension über dem Void', terrain: [[7, 0, 36, 1, 9, 11]],
        target: [8, 3, 45, 2, 4], stock: { block: 10 }, requirement: 'wall' },
    ],
  },
  'ladder-water-parkour': {
    title: 'Ladder & Water', start: [-1, 24, -4, 3, 5],
    segments: [
      climb(24, 4),
      { hint: 'An der Seitenwand im Fall eine Leiter setzen', target: [0, 19, 10, 1, 6],
        terrain: [[1, 18, 9, 1, 7, 14]], stock: { ladder: 4 }, requirement: 'catch' },
      { hint: 'Wassereimer vor dem Aufprall einsetzen', target: [-3, 0, 16, 7, 12],
        stock: { water_bucket: 1 }, requirement: 'mlg' },
      climb(0, 31),
    ],
  },
  'bedwars-gauntlet': {
    title: 'BedWars Gauntlet', start: [-1, 0, -5, 3, 6],
    segments: [
      { hint: '45° nach links und zurück', terrain: [[4, 0, 3, 3, 3, 1]], target: [-1, 0, 8, 3, 5] },
      { hint: 'Seitliche Wall-Extension', terrain: [[2, -3, 12, 1, 10, 11]],
        target: [-2, 0, 22, 5, 8], stock: { block: 10 }, requirement: 'wall' },
      { hint: 'TNT nahe der Kante setzen, vor der Explosion abspringen',
        target: [-3, 0, 40, 7, 8], stock: { tnt: 1 }, requirement: 'blast' },
      climb(0, 51),
    ],
  },
} satisfies Record<string, Course>;

export type CourseId = keyof typeof courses;
export const CHECKPOINT = surfaceBlock('no_place');
export const WALL = surfaceBlock('buildable_all');
const ladderWall = surfaceBlock('ladder_only');
const landing = surfaceBlock('water_only');
const launch = surfaceBlock('buildable_all');

export function buildCourse(course: Course) {
  const world = new VoxelWorld();
  function fill([x,y,z,w,l]: Platform | Box, h: number, block: BlockState) {
    world.fillBox({ x,y,z }, { x: x+w-1, y: y+h-1, z: z+l-1 }, block);
  }
  fill(course.start, 1, CHECKPOINT);
  course.segments.forEach(({ target, terrain, requirement }, i) => {
    const wall = requirement === 'wall' ? WALL
      : requirement === 'catch' || requirement === 'climb' ? ladderWall : CHECKPOINT;
    for (const box of terrain ?? []) fill(box, box[5], box[6] ?? wall);
    // The pad before a TNT jump must accept the charge.
    const floor = requirement === 'mlg' ? landing :
      course.segments[i+1]?.requirement === 'blast' ? launch : CHECKPOINT;
    fill(target, 1, i === course.segments.length - 1 ? { ...GOAL, surface: floor.surface } : floor);
  });
  return world;
}
