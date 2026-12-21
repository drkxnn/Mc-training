import { FACE_NORMAL, wrapAngleTo180, type BlockFace, type Facing, type Vec3 } from '../../core/physics/mc189';
import { cells } from '../../core/scenarios/arena';
import type { Bot, Cell, DrillBlueprintV1, Material, Spawn, Zone } from '../../core/scenarios/schema';
import { MAX_BLOCKS } from '../../core/scenarios/validator';

export const tools = {
  block: 'Block', fill: 'Box-Fill', player: 'Spielerstart', bot: 'Bot', goal: 'Zielzone', grid: 'Zielboxen',
};
export type Tool = keyof typeof tools;
export type Selection = { pos: Vec3; face?: BlockFace };
export type BotOptions = Omit<Bot, 'spawn'>;

export function newBlueprint(): DrillBlueprintV1 {
  return {
    schemaVersion: 1, id: crypto.randomUUID(), name: 'Mein Parkour', description: '', tags: [],
    world: {
      voidY: -8, playerSpawn: { x: .5, y: 1, z: .5, yaw: 0, pitch: 0 },
      primitives: [
        { type: 'platform', block: 'no_place', min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 0, z: 1 } },
        { type: 'platform', block: 'goal', min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 0, z: 6 } },
      ],
    },
    loadout: { items: ['blocks', 'sword'], startSlot: 1 }, entities: { bots: [] },
    rules: { mode: 'target_count', targetCount: 1, scoreOn: 'goal_reached', onPlayerFall: 'fail_attempt' },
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

// Immutable edits keep history independent from the mutable physics world used during play.
export function paint(source: DrillBlueprintV1['world'], { min, max }: Zone, block?: Material, facing?: Facing) {
  const size = (max.x - min.x + 1) * (max.y - min.y + 1) * (max.z - min.z + 1);
  if (!inside(min) || !inside(max) || size > MAX_BLOCKS) throw Error('Grenzen beachten (±256, maximal 16000 Blöcke).');
  const map = new Map<string, Cell>();
  for (const cell of cells(source)) map.set(key(cell), cell);
  for (let x = min.x; x <= max.x; x++) for (let y = min.y; y <= max.y; y++) for (let z = min.z; z <= max.z; z++) {
    const pos = { x, y, z };
    if (block) map.set(key(pos), { ...pos, block, ...(facing && { facing }) });
    else map.delete(key(pos));
  }
  if (map.size > MAX_BLOCKS) throw Error('Maximal 16000 Blöcke pro Welt.');
  return { ...source, primitives: [], blocks: Array.from(map.values()) };
}

export class BlueprintEditor {
  private past: DrillBlueprintV1[] = [];
  private future: DrillBlueprintV1[] = [];
  private listeners = new Set<() => void>();
  private revision = 0;
  tool: Tool = 'block';
  material: Material = 'buildable_all';
  bot: BotOptions = { type: 'stationary', speed: 1 };
  corner?: Vec3;
  camera?: Spawn;
  notice = '';

  constructor(public draft: DrillBlueprintV1) {}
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

  change(patch: Partial<DrillBlueprintV1>) {
    this.replace({ ...this.draft, ...patch });
  }
  replace(next: DrillBlueprintV1) {
    this.past.push(this.draft);
    if (this.past.length > 50) this.past.shift();
    this.future = [];
    this.draft = next;
    this.refresh();
  }
  undo = () => this.restore(this.past, this.future);
  redo = () => this.restore(this.future, this.past);
  private restore(from: DrillBlueprintV1[], to: DrillBlueprintV1[]) {
    this.corner = undefined;
    const previous = from.pop();
    if (previous) {
      to.push(this.draft);
      this.draft = previous;
    }
    this.refresh();
  }
  choose(tool: Tool, material = this.material) {
    this.corner = undefined;
    this.tool = tool;
    this.material = material;
    this.refresh();
  }

  apply(selection: Selection, remove: boolean, look: Pick<Spawn, 'yaw' | 'pitch'>) {
    const { world, entities, rules } = this.draft;
    const { pos, face } = selection;
    try {
      if (remove) {
        if (face) this.change({ world: paint(world, zone(pos, pos)) });
        return;
      }
      if (this.tool === 'player' || this.tool === 'bot') {
        if (!face) return this.refresh('Wähle einen Block als Boden.');
        const spawn = { x: pos.x + .5, y: pos.y + 1, z: pos.z + .5, yaw: wrapAngleTo180(look.yaw), pitch: look.pitch };
        if (this.tool === 'player') this.change({ world: { ...world, playerSpawn: spawn } });
        else if (entities.bots.length < 12)
          this.change({ entities: { ...entities, bots: [...entities.bots, { ...this.bot, spawn }] } });
        else this.refresh('Maximal 12 Bots.');
        return;
      }
      const point = destination(selection);
      if (this.tool !== 'block' && !this.corner) {
        this.corner = point;
        return this.refresh('Ecke 1 bei ' + key(point) + ' · Jetzt Ecke 2 wählen.');
      }
      const first = this.corner ?? point;
      this.corner = undefined;
      const volume = zone(first, point, 1);
      if (this.tool === 'goal') this.change({ rules: { ...rules, goalZone: volume } });
      else if (this.tool === 'grid') this.change({ entities: { ...entities,
        gridTargets: { size: 1, count: 1, ...entities.gridTargets, zone: volume } } });
      else {
        const facing = this.material === 'ladder' && face && !FACE_NORMAL[face].y
          ? face.toLowerCase() as Facing : undefined;
        this.change({ world: paint(world, zone(first, point), this.material, facing) });
      }
    } catch (e) { this.refresh(String(e)); }
  }
}
