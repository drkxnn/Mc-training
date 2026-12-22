import type { SmartBotSkill, Facing, FireballProfile, ServerPhysicsProfile, Vec3 } from '../physics/mc189';

export const items = ['hand', 'sword', 'blocks', 'bow', 'snowball', 'ender_pearl', 'fireball', 'ladder',
  'water_bucket', 'tnt', 'kb_stick', 'shears', 'pickaxe_wood', 'pickaxe_stone', 'pickaxe_iron', 'pickaxe_diamond',
  'axe_wood', 'axe_stone', 'axe_iron', 'axe_diamond'] as const;
export const behaviors = ['stationary', 'approach', 'strafe', 'trade', 'bridge_runner', 'fireball_shooter', 'bridge_fighter'] as const;
export const scores = ['entity_hit', 'entity_void_kill', 'target_box_hit', 'pearl_land_zone', 'fireball_deflect',
  'clutch_survive', 'goal_reached', 'bed_break'] as const;
export const timerStarts = ['immediate', 'first_block_placed', 'leave_spawn_zone'] as const;
export const blocks = ['buildable_all', 'no_place', 'ladder_only', 'water_only', 'goal', 'player_placed',
  'wool', 'wood_planks', 'endstone', 'obsidian', 'blast_glass', 'bed_foot', 'bed_head',
  'ice', 'packed_ice', 'slime', 'water', 'ladder', 'solid'] as const;
export type Material = typeof blocks[number];
export interface Cell extends Vec3 { block: Material; facing?: Facing }
export const shapes = ['fillBox', 'platform', 'bridge', 'wall', 'block'] as const;
export interface Zone { min: Vec3; max: Vec3 }
export interface Spawn extends Vec3 { yaw: number; pitch: number }
export interface Bot {
  type: typeof behaviors[number];
  spawn: Spawn;
  speed: number;
  baiting?: boolean;
  smartBotAi?: boolean;
  smartBotSkill?: SmartBotSkill;
  botStartDelaySec?: number;
}
export interface DrillBlueprintV1 {
  schemaVersion: 1;
  engineVersion: '1.8.9';
  id: string;
  name: string;
  description: string;
  tags: string[];
  world: {
    primitives: (Zone & { type: typeof shapes[number]; block: typeof blocks[number] })[];
    blocks?: Cell[];
    voidY: number;
    playerSpawn: Spawn;
  };
  physics?: {
    profile?: Partial<Omit<ServerPhysicsProfile, 'simulatedPingMs'>>;
    fireballProfile?: Partial<FireballProfile>;
    simulatedPingMs?: number;
  };
  loadout: {
    items: (typeof items[number])[];
    startSlot: number;
    allowMovement?: boolean;
    hasteLevel?: number;
    efficiencyLevel?: number;
    fireballCooldown?: number;
    bowDrawRule?: 'free' | 'half' | 'full';
  };
  entities: {
    bots: Bot[];
    gridTargets?: { zone: Zone; size: number; count: number };
  };
  rules: {
    mode: 'timed' | 'target_count' | 'endless';
    timerStart?: typeof timerStarts[number];
    durationSec?: number;
    targetCount?: number;
    startKnockback?: Vec3;
    onPlayerFall: 'reset' | 'fail_attempt';
    scoreOn: typeof scores[number];
    goalZone?: Zone;
  };
}
