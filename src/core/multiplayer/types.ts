import type { SmartBotSkill } from '../physics/mc189/botAi';
import type { Equipment, Fighter, ForgeSpeed, Inventory, ProductId, Resource, Team } from '../physics/mc189/bedwars';
import type { ProjectileType } from '../physics/mc189/projectiles';

export type LobbyState = 'idle' | 'creating' | 'waiting' | 'ready' | 'in_match' | 'disconnected';
export type MultiplayerMode = 'bedwars-1v1' | 'combat-1v1' | 'bridge-fight-1v1';

export interface LobbyConfig {
  mode: MultiplayerMode;
  mapId: 'classic' | 'standard' | 'duel' | 'bridge';
  seed: number;
  generatorSpeed: ForgeSpeed;
  options?: { defense?: boolean; length?: number; width?: 1 | 2; blockLimit?: number; skill?: SmartBotSkill };
}

export interface ShopAction {
  id: ProductId;
  bulk?: boolean;
  slot?: number;
}

/** Button levels, not client-reported hits. Tick is the sender's monotonically increasing sequence. */
export interface PlayerInputFrame {
  tick: number;
  forward: number;
  strafe: number;
  jump: boolean;
  sneak: boolean;
  sprint: boolean;
  yaw: number;
  pitch: number;
  attack: boolean;
  use: boolean;
  selectedSlot: number;
  shopAction?: ShopAction;
  /** Last completely applied authoritative snapshot. */
  ackTick?: number;
}

export interface PlayerInputSource {
  read(tick: number): PlayerInputFrame;
}

export type NetworkVector = [x: number, y: number, z: number];
export interface PlayerState {
  position: NetworkVector;
  velocity: NetworkVector;
  yaw: number;
  pitch: number;
  alive: boolean;
  hp: number;
  armor: number;
  absorption: number;
  hurtTime: number;
  hurtResistantTime: number;
  swing: number;
  onGround: boolean;
  isCollidedHorizontally: boolean;
  isSprinting: boolean;
  isSneaking: boolean;
  isBlocking: boolean;
  isUsingItem: boolean;
  isDrawingBow: boolean;
  bowChargeTicks: number;
  jumpTicks: number;
  jumpMovementFactor: number;
  sprintToggleTimer: number;
  sprintTicksLeft: number;
  previousForward: number;
  pendingKnockback: boolean;
  blind: boolean;
  fallDistance: number;
  selectedSlot: number;
  slots: (Equipment | null)[];
  inventory: Inventory;
}

export interface TeamState {
  bedAlive: boolean;
  respawnAt: number | null;
  trapTicks: number;
  upgrades: Fighter['upgrades'];
  kills: number;
  finals: number;
  bedBreakTick: number | null;
}

export interface ProjectileSnapshot {
  id: number;
  type: ProjectileType | 'tnt';
  owner: Team;
  position: NetworkVector;
  velocity: NetworkVector;
  inGround: boolean;
  fuse: number;
}

export type GeneratorDrop = [x: number, y: number, z: number, resource: Resource, count: number];
/** Palette ID 0 is air. Flags encode player placement and facing. Tint -1 means no override. */
export type BlockDiff = [x: number, y: number, z: number, material: number, flags: number, tint: number];

export interface WorldSnapshot {
  tick: number;
  baseTick: number;
  lastInputTick: number;
  players: [blue: PlayerState, red: PlayerState];
  blocks: BlockDiff[];
  projectiles: ProjectileSnapshot[];
  winner: Team | null;
  bedwars: { blue: TeamState; red: TeamState } | null;
  generatorDrops: GeneratorDrop[];
}

export type NetworkMessage =
  | { type: 'config'; config: LobbyConfig }
  | { type: 'input'; frame: PlayerInputFrame }
  | { type: 'snapshot'; snapshot: WorldSnapshot };
