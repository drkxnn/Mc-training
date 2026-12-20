import type { FireballProfile, ServerPhysicsProfile, Vec3 } from '../physics/mc189';

export const items = ['sword', 'blocks', 'bow', 'snowball', 'ender_pearl', 'fireball'] as const;
export const behaviors = ['approach', 'strafe', 'trade', 'bridge_runner', 'fireball_shooter', 'bridge_fighter'] as const;
export const scores = ['entity_hit', 'entity_void_kill', 'target_box_hit', 'pearl_land_zone', 'fireball_deflect', 'clutch_survive'] as const;
export const blocks = ['solid', 'ice', 'packed_ice', 'slime', 'water'] as const;
export const shapes = ['fillBox', 'platform', 'bridge', 'wall', 'block'] as const;
export interface Zone { min: Vec3; max: Vec3 }
export interface Spawn extends Vec3 { yaw: number; pitch: number }
export interface Bot {
  type: typeof behaviors[number];
  spawn: Spawn;
  speed: number;
  baiting?: boolean;
}
export interface DrillBlueprintV1 {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  tags: string[];
  world: {
    primitives: (Zone & { type: typeof shapes[number]; block: typeof blocks[number] })[];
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
    fireballCooldown?: number;
    bowDrawRule?: 'free' | 'half' | 'full';
  };
  entities: {
    bots: Bot[];
    gridTargets?: { zone: Zone; size: number; count: number };
  };
  rules: {
    mode: 'timed' | 'target_count' | 'endless';
    durationSec?: number;
    targetCount?: number;
    startKnockback?: Vec3;
    onPlayerFall: 'reset' | 'fail_attempt';
    scoreOn: typeof scores[number];
    goalZone?: Zone;
  };
}
