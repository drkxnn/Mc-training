import {
  ICE, PACKED_ICE, WOOD_PLANKS, WOOL, ladderBlock, terrain, VoxelWorld, type BlockState,
} from '../../core/physics/mc189';
import { courseInfo, courseIds, type CourseId, type CourseInfo } from './courseCatalog';

export type { CourseId } from './courseCatalog';

// Coordinates refer to the lower corner of the floor block, along +Z unless noted.
export type Platform = [x: number, y: number, z: number, width: number, length: number];
type Box = [...Platform, height: number, block?: BlockState];
export type Item = 'block' | 'ladder' | 'water_bucket' | 'tnt';

export interface Segment {
  hint: string;
  target: Platform;
  terrain?: Box[];
  stock?: Partial<Record<Item, number>>;
  requirement?: 'wall' | 'extension' | 'climb' | 'catch' | 'mlg' | 'blast';
  /** Facing at practice and checkpoint spawns. Turns during a run are manual. */
  yaw?: number;
}
interface Layout {
  start: Platform;
  segments: Segment[];
}
export interface Course extends Layout, CourseInfo {
  checkpoints: Platform[];
}

const stone = terrain('no_place');
const runway = { ...stone, tint: 0x92b2d1 };
const start = { ...stone, tint: 0x50caca };
const innerWall = { ...stone, tint: 0x586783 };
const overhead = { ...stone, tint: 0xd78160, kind: 'wood_planks' } as const;
const blueIce = { ...ICE, tint: 0x88e4fa, surface: 'no_place' } as const;
const fastIce = { ...PACKED_ICE, tint: 0x72c8f4, surface: 'no_place' } as const;
const red = { ...WOOL, tint: 0xc74e4b };
const blue = { ...WOOL, tint: 0x3779c8 };
const wood = { ...WOOD_PLANKS, tint: 0xd5a375 };
const ladderWall = { ...terrain('ladder_only'), tint: 0xe59a50 };
export const CHECKPOINT = { ...stone, tint: 0xf2c549 };
export const WALL = { ...terrain('buildable_all'), tint: 0x4288d0 };

const climb = (floor: number, z: number): Segment => ({
  hint: 'An die Leitern springen und oben auf die Plattform laufen',
  target: [-1, floor + 4, z, 3, 5], requirement: 'climb',
  terrain: [[-1, floor - 2, z, 3, 1, 6, ladderWall],
    [-1, floor - 1, z - 1, 3, 1, 6, ladderBlock('north')]],
});
const catchDrop = (floor: number, z: number): Segment => ({
  hint: 'Im Fall links an der orangefarbenen Wand eine Leiter setzen',
  target: [0, floor - 9, z, 1, 6], terrain: [[1, floor - 10, z - 1, 1, 7, 14, ladderWall]],
  stock: { ladder: 4 }, requirement: 'catch',
});
const mlg = (floor: number, z: number): Segment => ({
  hint: 'Über der Landefläche nach unten blicken und kurz vor dem Aufprall Wasser setzen',
  target: [-3, floor, z, 7, 12], stock: { water_bucket: 1 }, requirement: 'mlg',
});
const neo = (y: number, z: number, depth: number, length = 6): Segment => ({
  hint: ['Single-Neo', 'Double-Neo', 'Triple-Neo'][depth - 1] + ' · außen abspringen und hinter der Wand einlenken',
  terrain: [[0, y + 1, z, 1, depth, 4, innerWall]], target: [0, y, z + depth, 1, length],
});
const tunnel = (y: number, z: number, depth: number, width: 1 | 3): Box[] => {
  const x = (1 - width) / 2;
  return [[x, y + 3, z, width, depth, 1, overhead],
    [x - 1, y + 1, z, 1, depth, 3, innerWall], [x + width, y + 1, z, 1, depth, 3, innerWall]];
};
const wall = (x: number, y: number, z: number, gap: number, hint: string, rise = 0): Segment => ({
  hint, target: [-1, y + rise, z + gap, 2, 5],
  terrain: [[x, y - 2, z - 1, 1, gap + 2, 8 + rise, WALL]],
  stock: { block: gap + 1 + rise }, requirement: 'wall',
});
const save = (target: Platform, hint: string, yaw = 0): Segment => ({
  target, hint, yaw, stock: { block: 2 }, requirement: 'extension',
});

const layouts: Record<CourseId, Layout> = {
  'classic-speed': {
    start: [-1, 0, -6, 3, 7],
    segments: [
      { hint: 'Mit Anlauf über drei freie Blöcke', target: [-1, 0, 4, 3, 6] },
      { hint: 'Im Sprint bleiben und den nächsten Dreier nehmen', target: [-1, 0, 13, 3, 5] },
      { hint: 'Leicht nach links auf den Trittstein, dann geradeaus', terrain: [[0, 0, 20, 3, 2, 1]], target: [1, 0, 24, 3, 6] },
      { hint: 'Zwei kurze Sprünge über den letzten Trittstein ins Ziel', terrain: [[0, 0, 32, 3, 2, 1]], target: [0, 0, 36, 3, 5] },
    ],
  },
  'momentum-flow': {
    start: [-1, 0, -8, 3, 9],
    segments: [
      { hint: 'Vier Blöcke · spät von der Kante abspringen', target: [-1, 0, 5, 3, 9] },
      { hint: 'Zwei Blöcke und eine Stufe hoch', target: [-1, 1, 16, 3, 7] },
      { hint: 'Vierer mit schmaler Landung', target: [0, 1, 27, 2, 9] },
      { hint: 'Links versetzt eine Stufe aufwärts', target: [1, 2, 38, 3, 8] },
      { hint: 'Über den Vierer zurück zur Mittellinie', target: [0, 2, 50, 3, 9] },
      { hint: 'Höhe halten und den letzten Vierer überspringen', target: [0, 2, 63, 3, 6] },
    ],
  },
  'neo-precision': {
    start: [0, 0, -5, 1, 6],
    segments: [
      neo(0, 1, 1, 5), neo(0, 7, 2, 6),
      { hint: 'Links um die Stirnwand auf den Querbalken (+X)',
        terrain: [[0, 1, 15, 1, 2, 4, innerWall]], target: [1, 0, 15, 5, 1] },
      { hint: 'Am Ende des Balkens rechts um die Ecke (+Z)', yaw: -90,
        terrain: [[6, 1, 15, 2, 1, 4, innerWall]], target: [6, 0, 16, 1, 5] },
    ],
  },
  'headhitter-sprint': {
    start: [-1, 0, -7, 3, 8],
    segments: [
      { hint: 'Unter der ersten Decke kurz springen, dann die Kante treffen',
        terrain: tunnel(0, -5, 4, 3), target: [-1, 0, 3, 3, 8] },
      { hint: 'Mittig durch den schmalen Gang · drei Blöcke Anlauf',
        terrain: tunnel(0, 4, 4, 1), target: [0, 0, 14, 1, 9] },
      { hint: 'Zwei niedrige Balken, dann auf die höhere Plattform',
        terrain: [...tunnel(0, 14, 2, 1), ...tunnel(0, 17, 3, 1)], target: [-1, 1, 25, 3, 9] },
      { hint: 'Den niedrigen Gang für Tempo nutzen und gerade springen',
        terrain: tunnel(1, 25, 6, 1), target: [-1, 1, 37, 3, 9] },
      { hint: 'Breiter Ausgang · ein letzter Headhitter vor dem Ziel',
        terrain: tunnel(1, 38, 5, 3), target: [-1, 1, 49, 3, 5] },
    ],
  },
  'wall-block-parkour': {
    start: [-1, 0, -4, 2, 5],
    segments: [
      wall(1, 0, 1, 9, 'Links an der Wand entlang bauen (+X)'),
      wall(-2, 0, 15, 7, 'Seite wechseln und rechts weiterbauen (−X)'),
      wall(1, 0, 27, 8, 'An der linken Wand verlängern und eine Stufe höher landen', 1),
      wall(-2, 1, 40, 6, 'Rechts einen kurzen Steg setzen und abspringen'),
      wall(1, 1, 51, 10, 'Letzte lange Wand · früh zum Ziel springen'),
    ],
  },
  'ladder-water-parkour': {
    start: [-1, 24, -4, 3, 5],
    segments: [
      climb(24, 4), catchDrop(28, 10), mlg(0, 16),
      climb(0, 31), climb(4, 39),
      { hint: 'Aus dem Leiteraufstieg mit einem Stufensprung ins Ziel', target: [0, 9, 46, 2, 5] },
    ],
  },
  'bedwars-rush': {
    start: [-2, 0, -8, 5, 9],
    segments: [
      { hint: 'Vom roten Tor auf den schmalen Steg sprinten',
        terrain: [[-2, 1, -3, 1, 3, 3, red], [2, 1, -3, 1, 3, 3, red], [-2, 4, -2, 5, 1, 1, wood]],
        target: [0, 0, 4, 1, 8] },
      { hint: 'Gerade über die unterbrochene Brücke', target: [0, 0, 14, 1, 7] },
      save([0, 0, 25, 1, 7], 'Kante verlängern, auf dem eigenen Block laufen und über die Lücke springen'),
      { hint: 'Zur Mittelinsel hochspringen', terrain: [[-3, 2, 36, 1, 5, 2, wood], [3, 2, 36, 1, 5, 2, wood]],
        target: [-3, 1, 34, 7, 9] },
      { hint: 'Von der Mitte auf den linken Steg', target: [1, 1, 46, 2, 7] },
      save([1, 1, 57, 2, 7], 'Zweiter Save · an der abgebrochenen Kante einen eigenen Block nutzen'),
      { hint: 'Versetzt auf die schmale Rückbrücke', target: [0, 1, 66, 1, 7] },
      { hint: 'Die tiefere Plattform über den Steg erreichen', terrain: [[0, 0, 76, 1, 4, 1, wood]],
        target: [-1, 0, 82, 3, 6] },
      { hint: 'Durch das blaue Tor ins Ziel', terrain: [[-2, 1, 92, 1, 3, 3, blue], [2, 1, 92, 1, 3, 3, blue],
        [-2, 4, 93, 5, 1, 1, wood]], target: [-2, 0, 91, 5, 7] },
    ],
  },
  'triple-neo-ice': {
    // A full momentum jump must fit before the take-off on the outer edge.
    start: [0, 0, -14, 1, 15],
    segments: [
      { ...neo(0, 1, 3, 7), hint: 'Triple-Neo · mit einem Schwungsprung zur Außenkante, dann eng an der Wand entlang' },
      { hint: 'Auf dem Eis gerade halten, dann vier Blöcke weit springen',
        terrain: [[0, 0, 11, 1, 6, 1, blueIce]], target: [0, 0, 21, 1, 6] },
      { hint: 'Außen um die Säule auf den linken Steg (+X)',
        terrain: [[0, 1, 27, 1, 1, 5, innerWall]], target: [1, 0, 27, 6, 1] },
      { hint: 'Eisquerung nach links (+X) · auf einer Blockbreite bremsen', yaw: -90,
        terrain: [[7, 0, 27, 5, 1, 1, fastIce]], target: [16, 0, 27, 6, 1] },
      { hint: 'Um die Doppelsäule in die schmale Gerade einbiegen', yaw: -90,
        terrain: [[22, 1, 27, 2, 1, 5, innerWall]], target: [22, 0, 28, 1, 6] },
      { hint: 'Kantenwechsel und letzte Stufe hinauf', terrain: [[23, 0, 36, 1, 4, 1, blueIce]],
        target: [23, 1, 42, 1, 5] },
    ],
  },
  'vertical-tower': {
    start: [-1, 0, -2, 3, 5],
    segments: [
      { ...climb(0, 6), terrain: [...climb(0, 6).terrain!, [3, -2, 4, 2, 2, 20, innerWall]] },
      save([5, 5, 7, 5, 3], 'Nach links (+X) verlängern und eine Stufe hochspringen', -90),
      { hint: 'Links abbiegen (−Z) und die Rückseite hochklettern', yaw: 180,
        terrain: [[6, 3, 3, 3, 1, 6, ladderWall], [6, 4, 4, 3, 1, 6, ladderBlock('south')]],
        target: [6, 9, -1, 3, 5], requirement: 'climb' },
      save([-1, 10, 0, 3, 3], 'Zurück über den Start (−X) · beide Blöcke nutzen', 90),
      { hint: 'Den Kern links lassen und zur nächsten Stufe (+Z) springen', target: [-1, 11, 6, 3, 5] },
      { hint: 'Letzte Leiter links (+X) bis aufs Dach', yaw: -90, requirement: 'climb',
        terrain: [[5, 9, 7, 1, 3, 6, ladderWall], [4, 10, 7, 1, 3, 6, ladderBlock('west')]],
        target: [5, 15, 7, 5, 3] },
      { hint: 'Zur Spitze in Richtung −Z abspringen', yaw: 180, target: [6, 16, 1, 3, 4] },
    ],
  },
  'bedwars-gauntlet': {
    start: [-1, 0, -5, 3, 6],
    segments: [
      { hint: 'Über den versetzten Trittstein zur ersten Wand', terrain: [[1, 0, 3, 3, 3, 1]], target: [-1, 0, 8, 3, 5] },
      { hint: 'Links an der Wand bis zum TNT-Absprung verlängern', terrain: [[2, -3, 12, 1, 10, 11, WALL]],
        target: [-2, 0, 22, 5, 8], stock: { block: 10 }, requirement: 'wall' },
      { hint: 'TNT auf der Plattform setzen, kurz vor der Explosion abspringen',
        target: [-3, 0, 40, 7, 8], stock: { tnt: 1 }, requirement: 'blast' },
      climb(0, 51),
      { hint: 'Auf den ein Block breiten Anlauf springen', target: [0, 4, 58, 1, 6] },
      neo(4, 64, 2), climb(4, 75), catchDrop(8, 81), mlg(-20, 87),
      { hint: 'Nach dem MLG aus dem Wasser und auf den Steg', target: [0, -20, 101, 1, 7] },
      save([0, -20, 112, 1, 7], 'Über dem Void verlängern und auf dem eigenen Block abspringen'),
      { hint: 'Im letzten Tunnel beschleunigen und über die Ziellücke springen',
        terrain: tunnel(-20, 112, 4, 1), target: [-1, -20, 122, 3, 6] },
    ],
  },
};

export const courses = Object.fromEntries(courseIds.map(id => {
  const layout = layouts[id];
  const checkpoints = layout.segments.slice(0, -1).map(s => s.target);
  return [id, { ...courseInfo[id], ...layout, checkpoints }];
})) as Record<CourseId, Course>;

export function courseSpawn(course: Course, index: number) {
  const [x,y,z,w,l] = index ? course.checkpoints[index - 1] : course.start;
  return { x: x + w / 2, y: y + 1, z: z + l / 2, yaw: course.segments[index].yaw ?? 0 };
}

export function buildCourse(course: Course) {
  const world = new VoxelWorld();
  function fill([x,y,z,w,l]: Platform | Box, h: number, block: BlockState) {
    world.fillBox({ x,y,z }, { x: x+w-1, y: y+h-1, z: z+l-1 }, block);
  }
  fill(course.start, 1, start);
  for (const { terrain } of course.segments) {
    for (const box of terrain ?? []) fill(box, box[5], box[6] ?? runway);
  }
  course.segments.forEach(({ target, requirement }, i) => {
    const next = course.segments[i + 1]?.requirement;
    // Yellow checkpoints remain visually consistent even where a charge or bucket is required.
    const surface = requirement === 'mlg' ? 'water_only'
      : next === 'blast' || next === 'extension' ? 'buildable_all' : 'no_place';
    const finish = i === course.segments.length - 1;
    fill(target, 1, finish ? { ...stone, goal: true } :
      surface === 'no_place' ? CHECKPOINT : { ...CHECKPOINT, surface });
  });
  return world;
}
