import { EQUIPMENT, RESOURCES, STACK_CAP, TOOLS, type Inventory } from '../physics/mc189/bedwars/bedwarsState';
import { PRODUCT_IDS } from '../physics/mc189/bedwars/bedwarsShop';
import { smartBotSkills } from '../physics/mc189/botAi';
import type {
  BlockDiff, GeneratorDrop, LobbyConfig, NetworkMessage, NetworkVector, PlayerInputFrame, PlayerState,
  ProjectileSnapshot, ShopAction, TeamState, WorldSnapshot,
} from './types';

export const PROTOCOL_VERSION = 1;
export const MAX_PACKET_CHARS = 256 * 1024;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateLobbyCode(random: () => number = Math.random) {
  let code = 'BW-';
  for (let i = 0; i < 4; i++) code += alphabet[Math.floor(random() * alphabet.length)];
  return code;
}

export function parseLobbyCode(value: unknown) {
  if (typeof value !== 'string' || value.length > 32) return null;
  const code = value.trim().toUpperCase();
  return /^BW-[A-Z0-9]{4}$/.test(code) ? code : null;
}

export function parseJoinCode(url: string) {
  try {
    if (typeof url !== 'string' || url.length > 4096) return null;
    const parsed = new URL(url, 'https://localhost/');
    const values = parsed.searchParams.getAll('join');
    return /^https?:$/.test(parsed.protocol) && values.length === 1 ? parseLobbyCode(values[0]) : null;
  } catch { return null; }
}

// The same schema validates both boundaries and packs named fields in a fixed order.
// Throw only within a codec. All public entry points reject malformed data with null/false.
interface Codec<T> {
  pack(value: unknown): unknown;
  unpack(wire: unknown): T;
}
function invalid(): never { throw new RangeError('Invalid network data'); }

function scalar<T>(check: (value: unknown) => boolean): Codec<T> {
  function checked(value: unknown) { return check(value) ? value as T : invalid(); }
  return { pack: checked, unpack: checked };
}

const bool: Codec<boolean> = {
  pack: v => typeof v === 'boolean' ? Number(v) : invalid(),
  unpack: v => v === 1 ? true : v === 0 ? false : invalid(),
};

function number(min: number, max: number, integer = false) {
  return scalar<number>(v => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
    && (!integer || Number.isSafeInteger(v)));
}
const int = (min = 0, max = 0x7fffffff) => number(min, max, true);
const axis = number(-1, 1), yaw = number(-360000, 360000), pitch = number(-90, 90);
const count = int(), slot = int(1, 9), cell = int(-2048, 2048);

function oneOf<const T extends readonly string[]>(choices: T): Codec<T[number]> {
  return {
    pack(value) {
      const index = typeof value === 'string' ? choices.indexOf(value) : -1;
      return index < 0 ? invalid() : index;
    },
    unpack(value) {
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < choices.length
        ? choices[value] : invalid();
    },
  };
}

function optional<T>(field: Codec<T>): Codec<T | undefined> {
  return { pack: v => v === undefined ? null : field.pack(v), unpack: v => v === null ? undefined : field.unpack(v) };
}
function nullable<T>(field: Codec<T>): Codec<T | null> {
  return { pack: v => v === null ? null : field.pack(v), unpack: v => v === null ? null : field.unpack(v) };
}

function list<T>(field: Codec<T>, max: number, min = 0): Codec<T[]> {
  function bounded(v: unknown) { return Array.isArray(v) && v.length >= min && v.length <= max ? v : invalid(); }
  return { pack: v => Array.from(bounded(v), field.pack), unpack: v => Array.from(bounded(v), field.unpack) };
}
function tuple<T extends unknown[]>(fields: { [K in keyof T]: Codec<T[K]> }): Codec<T> {
  function exact(v: unknown) { return Array.isArray(v) && v.length === fields.length ? v : invalid(); }
  return {
    pack(v) { const data = exact(v); return fields.map((f, i) => f.pack(data[i])); },
    unpack(v) { const data = exact(v); return fields.map((f, i) => f.unpack(data[i])) as T; },
  };
}

function record<T extends object>(fields: { [K in keyof T]-?: Codec<T[K]> }): Codec<T> {
  const keys = Object.keys(fields) as (keyof T)[];
  return {
    pack(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          Object.keys(value).some(key => !Object.hasOwn(fields, key))) invalid();
      return keys.map(k => fields[k].pack(Object.hasOwn(value, k) ? (value as T)[k] : undefined));
    },
    unpack(value) {
      if (!Array.isArray(value) || value.length !== keys.length) invalid();
      const out = {} as T;
      keys.forEach((key, index) => {
        const field = fields[key].unpack(value[index]);
        if (field !== undefined) out[key] = field;
      });
      return out;
    },
  };
}

const options = record<NonNullable<LobbyConfig['options']>>({
  defense: optional(bool), length: optional(int(8, 96)),
  width: optional(scalar<1 | 2>(v => v === 1 || v === 2)), blockLimit: optional(int(0, 256)),
  skill: optional(oneOf(smartBotSkills)),
});
const config = record<LobbyConfig>({
  mode: oneOf(['bedwars-1v1', 'combat-1v1', 'bridge-fight-1v1']), mapId: oneOf(['classic', 'standard', 'duel', 'bridge']),
  seed: int(0, 0xffffffff), generatorSpeed: oneOf(['fast', 'slow']), options: optional(options),
});
const shop = record<ShopAction>({ id: oneOf(PRODUCT_IDS), bulk: optional(bool), slot: optional(slot) });
const input = record<PlayerInputFrame>({
  tick: int(1), forward: axis, strafe: axis, jump: bool, sneak: bool, sprint: bool,
  yaw, pitch, attack: bool, use: bool, selectedSlot: slot, shopAction: optional(shop), ackTick: optional(count),
});
const vector = tuple<NetworkVector>([number(-65536, 65536), number(-65536, 65536), number(-65536, 65536)]);
const velocity = tuple<NetworkVector>([number(-256, 256), number(-256, 256), number(-256, 256)]);
const inventory = record<Inventory>({
  resources: record<Inventory['resources']>({ iron: count, gold: count, diamond: count, emerald: count }),
  armor: oneOf(['leather', 'iron', 'diamond']), sword: oneOf(['wood', 'stone', 'iron']),
  pickaxe: oneOf(TOOLS), axe: oneOf(TOOLS), shears: bool, bow: bool, stick: bool,
  wool: count, wood: count, endstone: count, ladder: count, arrows: count, fireball: count,
  tnt: count, gapple: count, pearl: count,
});
const player = record<PlayerState>({
  position: vector, velocity, yaw, pitch, alive: bool, hp: number(0, 20), armor: int(0, 20),
  absorption: number(0, 20), hurtTime: int(0, 100), hurtResistantTime: int(0, 200), swing: number(0, 1),
  onGround: bool, isCollidedHorizontally: bool, isSprinting: bool, isSneaking: bool, isBlocking: bool, isUsingItem: bool,
  isDrawingBow: bool, bowChargeTicks: count, jumpTicks: count, jumpMovementFactor: number(0, 1),
  sprintToggleTimer: count, sprintTicksLeft: count, previousForward: axis, pendingKnockback: bool, blind: bool,
  fallDistance: number(0, 65536), selectedSlot: slot, slots: list(nullable(oneOf(EQUIPMENT)), 9, 9), inventory,
});
const team = record<TeamState>({
  bedAlive: bool, respawnAt: nullable(count), trapTicks: count, kills: count, finals: count, bedBreakTick: nullable(count),
  upgrades: record<TeamState['upgrades']>({
    sharpness: bool, protection: int(0, 4), haste: int(0, 2), trap: bool, healPool: bool,
  }),
});
const color = oneOf(['blue', 'red']);
const projectile = record<ProjectileSnapshot>({
  id: int(-0x7fffffff), type: oneOf(['snowball', 'ender_pearl', 'arrow', 'fireball', 'tnt']),
  owner: color, position: vector, velocity, inGround: bool, fuse: count,
});
const snapshot = record<WorldSnapshot>({
  tick: int(1), baseTick: count, lastInputTick: count,
  players: tuple<WorldSnapshot['players']>([player, player]),
  blocks: list(tuple<BlockDiff>([cell, cell, cell, int(0, 10), int(0, 7), int(-1, 0xffffff)]), 4096),
  projectiles: list(projectile, 512),
  winner: nullable(color),
  bedwars: nullable(record<NonNullable<WorldSnapshot['bedwars']>>({ blue: team, red: team })),
  generatorDrops: list(tuple<GeneratorDrop>([cell, cell, cell, oneOf(RESOURCES), int(0, 48)]), 32),
});

function validMap(c: LobbyConfig) {
  if (c.mode === 'bedwars-1v1') return c.mapId === 'classic' || c.mapId === 'standard';
  return c.mapId === (c.mode === 'combat-1v1' ? 'duel' : 'bridge');
}

function validSnapshot(s: WorldSnapshot) {
  if (s.baseTick >= s.tick || s.lastInputTick > s.tick ||
      (!s.bedwars && s.generatorDrops.length) || s.generatorDrops.some(d => d[4] > STACK_CAP[d[3]])) return false;
  const cells = new Set<string>();
  for (const [x, y, z, id, flags, tint] of s.blocks) {
    const key = x + ',' + y + ',' + z;
    if (cells.has(key) || (!id && (flags || tint !== -1))) return false;
    cells.add(key);
  }
  // ProjectileSystem allocates negative IDs. Primed TNT uses positive entity IDs.
  const shots = new Set<number>();
  for (const shot of s.projectiles) {
    if (shots.has(shot.id) || (shot.type === 'tnt' ? shot.id <= 0 || !shot.fuse : shot.id >= 0 || shot.fuse !== 0)) return false;
    shots.add(shot.id);
  }
  for (const p of s.players) {
    const items = p.slots.filter(Boolean);
    if (items.length !== new Set(items).size) return false;
  }
  return true;
}

export function isPlayerInputFrame(value: unknown): value is PlayerInputFrame {
  try { input.pack(value); return true; } catch { return false; }
}

export function encodeMessage(message: NetworkMessage): string | null {
  try {
    let packet: unknown;
    switch (message.type) {
      case 'config':
        if (!validMap(message.config)) return null;
        packet = [PROTOCOL_VERSION, 0, config.pack(message.config)];
        break;
      case 'input': packet = [PROTOCOL_VERSION, 1, input.pack(message.frame)]; break;
      case 'snapshot':
        if (!validSnapshot(message.snapshot)) return null;
        packet = [PROTOCOL_VERSION, 2, snapshot.pack(message.snapshot)];
        break;
      default: return null;
    }
    const wire = JSON.stringify(packet);
    return wire.length <= MAX_PACKET_CHARS ? wire : null;
  } catch { return null; }
}

export function decodeMessage(wire: unknown): NetworkMessage | null {
  if (typeof wire !== 'string' || wire.length > MAX_PACKET_CHARS) return null;
  try {
    const packet: unknown = JSON.parse(wire);
    if (!Array.isArray(packet) || packet.length !== 3 || packet[0] !== PROTOCOL_VERSION) return null;
    switch (packet[1]) {
      case 0: {
        const lobby = config.unpack(packet[2]);
        return validMap(lobby) ? { type: 'config', config: lobby } : null;
      }
      case 1: return { type: 'input', frame: input.unpack(packet[2]) };
      case 2: {
        const state = snapshot.unpack(packet[2]);
        return validSnapshot(state) ? { type: 'snapshot', snapshot: state } : null;
      }
      default: return null;
    }
  } catch { return null; }
}
