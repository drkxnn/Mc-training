import { FACE_NORMAL, wrapAngleTo180, type BlockFace, type Facing, type Vec3 } from '../../core/physics/mc189';
import { cells } from '../../core/scenarios/arena';
import type { Bot, Cell, DrillBlueprintV1, Material, Spawn, Zone } from '../../core/scenarios/schema';
import { MAX_BLOCKS } from '../../core/scenarios/validator';

export const tools = {
  block: 'Block', erase: 'Löschen', line: 'Linie', fill: 'Box-Fill', player: 'Spielerstart',
  bot: 'Bot', goal: 'Zielzone', grid: 'Zielboxen', move: 'Verschieben',
};
export type Tool = keyof typeof tools;
export type Selection = { pos: Vec3; face?: BlockFace };
export type Marker = 'player' | 'goal' | 'grid' | number;
export type BotOptions = Omit<Bot, 'spawn'>;
export type EditorCamera = { position: Vec3; target: Vec3 };
export const historyLimit = 96;
type World = DrillBlueprintV1['world'];

export function newBlueprint(): DrillBlueprintV1 {
  return {
    schemaVersion: 1, engineVersion: '1.8.9', id: crypto.randomUUID(), name: 'Mein Parkour', description: '', tags: [],
    world: {
      voidY: -8, playerSpawn: { x: .5, y: 1, z: .5, yaw: 0, pitch: 0 },
      primitives: [
        { type: 'platform', block: 'no_place', min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 0, z: 1 } },
        { type: 'platform', block: 'goal', min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 0, z: 6 } },
      ],
    },
    loadout: { items: ['blocks', 'sword'], startSlot: 1 }, entities: { bots: [] },
    rules: { mode: 'endless', scoreOn: 'goal_reached', onPlayerFall: 'fail_attempt' },
  };
}

export function zone(a: Vec3, b: Vec3, padding = 0): Zone {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
    max: { x: Math.max(a.x, b.x) + padding, y: Math.max(a.y, b.y) + padding, z: Math.max(a.z, b.z) + padding },
  };
}

export function destination({ pos, face }: Selection) {
  if (!face) return pos;
  const d = FACE_NORMAL[face];
  return { x: pos.x + d.x, y: pos.y + d.y, z: pos.z + d.z };
}

const key = (p: Vec3) => [p.x, p.y, p.z].join(',');
const inside = (p: Vec3) => [p.x, p.y, p.z].every(n => Number.isSafeInteger(n) && Math.abs(n) <= 256);
const boundsError = 'Grenzen beachten (±256, maximal 16000 Blöcke).';

function inRange(p: Vec3) {
  return [p.x, p.y, p.z].every(n => Number.isFinite(n) && Math.abs(n) <= 256);
}

function zoneInRange(area: Zone) {
  if (!inRange(area.min) || !inRange(area.max)) throw Error(boundsError);
  return area;
}

function paintCells(source: World, points: Iterable<Vec3>, block?: Material, facing?: Facing): World {
  const map = new Map<string, Cell>();
  for (const cell of cells(source)) map.set(key(cell), cell);
  for (const { x,y,z } of points) {
    const pos = { x,y,z };
    if (!inside(pos)) throw Error(boundsError);
    if (block) map.set(key(pos), { ...pos, block, ...(facing && { facing }) });
    else map.delete(key(pos));
  }
  if (map.size > MAX_BLOCKS) throw Error(boundsError);
  return { ...source, primitives: [], blocks: Array.from(map.values()) };
}

function* boxCells({ min, max }: Zone) {
  const size = (max.x - min.x + 1) * (max.y - min.y + 1) * (max.z - min.z + 1);
  if (!inside(min) || !inside(max) || size > MAX_BLOCKS) throw Error(boundsError);
  for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++)
    for (let z = min.z; z <= max.z; z++) yield { x, y, z };
}

export function paint(source: World, area: Zone, block?: Material, facing?: Facing) {
  return paintCells(source, boxCells(area), block, facing);
}

// Sample along the dominant axis, including both endpoints. Integer weights
// give the same diagonal even when the user draws from the other end.
export function lineCells(a: Vec3, b: Vec3): Vec3[] {
  if (!inside(a) || !inside(b)) throw Error(boundsError);
  const steps = Math.max(Math.abs(a.x-b.x), Math.abs(a.y-b.y), Math.abs(a.z-b.z));
  if (!steps) return [a];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const at = (axis: keyof Vec3) => Math.round(((steps-i)*a[axis] + i*b[axis]) / steps) || 0;
    return { x: at('x'), y: at('y'), z: at('z') };
  });
}

function relocated({ min, max }: Zone, at: Vec3): Zone {
  return { min: { ...at }, max: { x: at.x + max.x - min.x, y: at.y + max.y - min.y, z: at.z + max.z - min.z } };
}

export type EditPlan =
  | { kind: 'erase'; at: Vec3 }
  | { kind: 'start'; at: Vec3 }
  | { kind: 'line'; at: Vec3; points: Vec3[] }
  | { kind: 'box'; at: Vec3; area: Zone; facing?: Facing }
  | { kind: 'zone'; at: Vec3; area: Zone; marker: 'goal' | 'grid' }
  | { kind: 'spawn'; at: Vec3; spawn: Spawn; marker: 'player' | 'new' | number };

export class BlueprintEditor {
  private past: DrillBlueprintV1[] = [];
  private future: DrillBlueprintV1[] = [];
  private listeners = new Set<() => void>();
  private revision = 0;
  private editing?: string;
  tool: Tool = 'block';
  material: Material = 'buildable_all';
  bot: BotOptions = { type: 'trade', smartBotAi: true, smartBotSkill: 'advanced', speed: 1 };
  corner?: Vec3;
  moving?: Marker;
  selectedBot = -1;
  camera?: EditorCamera;
  cameraMode: 'fly' | 'orbit' = 'orbit';
  planeY: number;
  planeOnly = false;
  suspended = false;
  notice = '';

  constructor(public draft: DrillBlueprintV1) {
    this.planeY = Math.floor(draft.world.playerSpawn.y) - 1;
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  snapshot = () => this.revision;
  refresh(message = '') {
    this.notice = message;
    this.revision++;
    this.listeners.forEach(fn => fn());
  }
  get canUndo() { return !!this.past.length; }
  get canRedo() { return !!this.future.length; }

  change(patch: Partial<DrillBlueprintV1>, field?: string) {
    this.replace({ ...this.draft, ...patch }, field);
  }
  endTextEdit = () => { this.editing = undefined; };
  replace(next: DrillBlueprintV1, field?: string) {
    if (next === this.draft) return;
    // Keep an uninterrupted text edit together, even for long descriptions.
    if (!field || this.editing !== field) this.past.push(this.draft);
    this.editing = field;
    if (this.past.length > historyLimit) this.past.shift();
    this.future = [];
    this.draft = next;
    this.refresh();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private restore(from: DrillBlueprintV1[], to: DrillBlueprintV1[]) {
    this.corner = this.moving = undefined;
    this.endTextEdit();
    const previous = from.pop();
    if (previous) {
      to.push(this.draft);
      this.draft = previous;
    }
    this.refresh();
  }
  choose(tool: Tool, material = this.material) {
    this.corner = this.moving = undefined;
    if (tool === 'bot') this.selectedBot = -1;
    this.tool = tool;
    this.material = material;
    this.refresh();
  }
  beginMove(marker: Marker) {
    this.tool = 'move';
    this.corner = undefined;
    if (typeof marker === 'number') this.selectedBot = marker;
    this.moving = marker;
    this.refresh();
  }
  updateBot(index: number, patch: Partial<Bot>) {
    const { entities } = this.draft;
    this.change({ entities: { ...entities, bots: entities.bots.map((bot, i) => index === i ? { ...bot, ...patch } : bot) } });
  }
  rotate(marker: 'player' | number, degrees: number) {
    const { world, entities } = this.draft;
    const original = marker === 'player' ? world.playerSpawn : entities.bots[marker]?.spawn;
    if (!original) return;
    const spawn = { ...original, yaw: wrapAngleTo180(original.yaw + degrees) };
    if (marker === 'player') this.change({ world: { ...world, playerSpawn: spawn } });
    else this.updateBot(marker, { spawn });
  }

  // Both the ghost and the click use this plan. A two-click tool does not
  // create a history entry until the second point commits the entire edit.
  plan(selection: Selection, remove: boolean, look: Pick<Spawn,'yaw'|'pitch'>): EditPlan | undefined {
    const { world, entities, rules } = this.draft;
    const { pos, face } = selection;
    if (remove || this.tool === 'erase') return face ? { kind: 'erase', at: pos } : undefined;
    if (this.tool === 'move' && this.moving === undefined) return;
    if (this.tool === 'player' || this.tool === 'bot' || this.moving === 'player' || typeof this.moving === 'number') {
      if (!face) return;
      const marker = this.moving === 'player' || this.tool === 'player' ? 'player'
        : typeof this.moving === 'number' ? this.moving : 'new';
      const previous = this.moving === 'player' ? world.playerSpawn :
        typeof marker === 'number' ? entities.bots[marker]?.spawn : undefined;
      const at = { x: pos.x, y: pos.y + 1, z: pos.z };
      const spawn = { x: pos.x + .5, y: at.y, z: pos.z + .5,
        yaw: previous?.yaw ?? wrapAngleTo180(look.yaw), pitch: previous?.pitch ?? look.pitch };
      if (!inRange(spawn)) throw Error(boundsError);
      return { kind: 'spawn', at, spawn, marker };
    }
    const at = destination(selection);
    if (!inside(at)) throw Error(boundsError);
    if (this.moving === 'goal' || this.moving === 'grid') {
      const area = this.moving === 'goal' ? rules.goalZone : entities.gridTargets?.zone;
      if (area) return { kind: 'zone', at, area: zoneInRange(relocated(area, at)), marker: this.moving };
      return;
    }
    if (this.tool !== 'block' && !this.corner) return { kind: 'start', at };
    const first = this.corner ?? at;
    if (this.tool === 'line') return { kind: 'line', at, points: lineCells(first, at) };
    if (this.tool === 'goal' || this.tool === 'grid')
      return { kind: 'zone', at, area: zoneInRange(zone(first, at, 1)), marker: this.tool };
    const facing = this.material === 'ladder' && face && !FACE_NORMAL[face].y
      ? face.toLowerCase() as Facing : undefined;
    return { kind: 'box', at, area: zone(first, at), facing };
  }

  apply(selection: Selection, remove: boolean, look: Pick<Spawn,'yaw'|'pitch'>) {
    const { world, entities, rules } = this.draft;
    const { face } = selection;
    try {
      const plan = this.plan(selection, remove, look);
      if (!plan) return this.refresh(this.tool === 'move' && this.moving === undefined ?
        'Wähle zuerst einen Marker.' : 'Wähle einen vorhandenen Block.');
      if (plan.kind === 'start') {
        this.corner = plan.at;
        return this.refresh('Start bei ' + key(plan.at));
      }
      const facing = this.material === 'ladder' && face && !FACE_NORMAL[face].y
        ? face.toLowerCase() as Facing : undefined;
      switch (plan.kind) {
        case 'erase':
          return this.change({ world: paint(world, zone(plan.at, plan.at)) });
        case 'box': {
          const next = paint(world, plan.area, this.material, plan.facing);
          this.corner = undefined;
          return this.change({ world: next });
        }
        case 'line': {
          const next = paintCells(world, plan.points, this.material, facing);
          this.corner = undefined;
          return this.change({ world: next });
        }
        case 'spawn': {
          const { spawn, marker } = plan;
          this.moving = undefined;
          if (marker === 'player') return this.change({ world: { ...world, playerSpawn: spawn } });
          if (marker !== 'new') return this.updateBot(marker, { spawn });
          if (entities.bots.length >= 12) return this.refresh('Maximal 12 Bots.');
          return this.change({ entities: { ...entities, bots: [...entities.bots, { ...this.bot, spawn }] } });
        }
        case 'zone':
          this.corner = this.moving = undefined;
          if (plan.marker === 'goal') return this.change({ rules: { ...rules, goalZone: plan.area } });
          return this.change({ entities: { ...entities,
            gridTargets: { size: 1, count: 1, ...entities.gridTargets, zone: plan.area } } });
      }
    } catch (e) { this.refresh(e instanceof Error ? e.message : 'Änderung fehlgeschlagen.'); }
  }
}
