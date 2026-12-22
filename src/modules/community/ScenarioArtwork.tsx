import { memo } from 'react';
import { cells } from '../../core/scenarios/arena';
import type { Cell, DrillBlueprintV1, Zone } from '../../core/scenarios/schema';
import { ArtworkFrame, Block } from '../../core/ui/ModeArtwork';
import { palette } from '../custom-scenarios/palette';

const project = ({ x, y, z }: Zone['min']) => ({ u: x + z, v: (x - z) / 2 - y });
function center(zone: Zone) {
  const { min, max } = zone;
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
}

export function EditorArtwork() {
  return <ArtworkFrame>
    <g stroke="#86a8cc" opacity=".48" fill="none" strokeWidth=".6">
      <path d="M5 57 77 21 155 60 83 96Z M23 48 101 87 M41 39 119 78 M59 30 137 69" />
      <path d="M24.5 66.75 96.5 30.75 M44 76.5 116 40.5 M63.5 86.25 135.5 50.25" />
    </g>
    <Block x={108} y={38} w={46} h={13} color="grass" />
    <Block x={48} y={63} w={46} h={13} />
    <Block x={46} y={46} w={24} color="blue" />
    <g fill="#4a8fdb" fillOpacity=".17" stroke="#286bbd" strokeWidth="1.25" strokeLinejoin="round" strokeDasharray="3 2">
      <path d="M64 39 81 30.5 98 39V56L81 64.5 64 56Z" />
      <path d="M64 39 81 47.5 98 39M81 47.5V64.5" />
    </g>
    <path d="M92 55 96 76 101 70 107 79 112 76 106 67 114 66Z" fill="#204676"
      stroke="white" strokeWidth="1.6" strokeLinejoin="round" />
  </ArtworkFrame>;
}

// Collapse occluded and sub-pixel columns to keep a long library of large
// arenas inexpensive. Geometry follows the same overlay order as buildWorld.
function miniature(drill: DrillBlueprintV1) {
  const { world, entities, rules } = drill;
  const columns = new Map<string, Cell>();
  for (const cell of cells(world)) {
    const key = cell.x + ',' + cell.z;
    if ((columns.get(key)?.y ?? -Infinity) <= cell.y) columns.set(key, cell);
  }
  const visible = [...columns.values()].map(cell => ({ ...cell, ...project({ x: cell.x + .5, y: cell.y + 1, z: cell.z + .5 }) }));
  const points = [project(world.playerSpawn), ...visible, ...entities.bots.map(bot => project(bot.spawn))];
  if (rules.goalZone) points.push(project(center(rules.goalZone)));
  if (entities.gridTargets) points.push(project(center(entities.gridTargets.zone)));
  const u = points.map(p => p.u), v = points.map(p => p.v);
  const x = Math.min(...u) - 1, y = Math.min(...v) - 1;
  const width = Math.max(...u) + 1 - x, height = Math.max(...v) + 1.6 - y;
  const k = Math.min(19, 140 / width, 77 / height);
  const map = (p: { u: number; v: number }) => ({
    x: 80 + k * (p.u - x - width / 2), y: 52 + k * (p.v - y - height / 2),
  });
  const samples = new Map<string, typeof visible[number]>();
  visible.sort((a,b) => a.x - a.z + a.y - (b.x - b.z + b.y));
  for (const cell of visible) {
    const p = map(cell);
    samples.set(Math.floor(p.x / 3.6) + ',' + Math.floor(p.y / 3.6), cell);
  }
  // Hide shared side faces and batch paths by material. This keeps the SVG
  // small even for an arena built from thousands of individual blocks.
  type Faces = { left: string[]; right: string[]; top: string[] };
  const surfaces = new Map<string, Faces>();
  const r = Math.max(k, 2.4), d = r / 2;
  for (const cell of samples.values()) {
    const p = map(cell), color = palette[cell.block][0];
    const start = (dx: number) => 'M' + (p.x + dx).toFixed(2) + ' ' + p.y.toFixed(2);
    const group: Faces = surfaces.get(color) ?? { left: [], right: [], top: [] };
    const exposed = (x: number, z: number) => (columns.get(x + ',' + z)?.y ?? -Infinity) < cell.y;
    if (exposed(cell.x, cell.z - 1))
      group.left.push(start(-r) + 'l' + r + ' ' + d + 'v' + r + 'l-' + r + ' -' + d + 'Z');
    if (exposed(cell.x + 1, cell.z))
      group.right.push(start(r) + 'l-' + r + ' ' + d + 'v' + r + 'l' + r + ' -' + d + 'Z');
    group.top.push(start(-r) + 'l' + r + ' -' + d + ' ' + r + ' ' + d + ' -' + r + ' ' + d + 'Z');
    surfaces.set(color, group);
  }
  return { surfaces, map, r };
}

export const ScenarioArtwork = memo(function ScenarioArtwork({ drill }: { drill: DrillBlueprintV1 }) {
  const { surfaces, map, r } = miniature(drill);
  const marker = (p: Zone['min'], color: string, key: string) => {
    const { x, y } = map(project(p));
    return <g transform={'translate(' + x + ' ' + y + ')'} key={key}>
      <ellipse rx="5" ry="2.5" fill="#192d47" opacity=".27" />
      <path d="M0 0 -4 -6a5 5 0 1 1 8 0Z" fill={color} stroke="white" strokeWidth="1.25" />
      <circle cy="-9" r="1.5" fill="white" />
    </g>;
  };
  const zone = drill.rules.goalZone ?? drill.entities.gridTargets?.zone;
  return <ArtworkFrame>
    {[...surfaces].map(([color, paths]) => <g key={color} fill={color} strokeLinejoin="round"
      stroke="#24476c" strokeOpacity=".36" strokeWidth={Math.min(.65, r / 5)}>
      <path d={paths.left.join('')} />
      <path d={paths.right.join('')} fill={'color-mix(in srgb,' + color + ' 68%, #122a46)'} />
      <path d={paths.top.join('')} fill={'color-mix(in srgb,' + color + ' 70%, white)'} />
    </g>)}
    {zone && marker(center(zone), '#109a69', 'goal')}
    {drill.entities.bots.map((bot, i) => marker(bot.spawn, '#c54749', 'bot' + i))}
    {marker(drill.world.playerSpawn, '#185caa', 'player')}
  </ArtworkFrame>;
});
