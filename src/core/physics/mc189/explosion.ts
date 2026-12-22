import type { AxisAlignedBB, Vec3 } from './aabb';
import { applyDamage } from './combat';
import { EXPLOSION } from './constants';
import type { LivingEntityState } from './entities';
import { traceSegment } from './raycast';
import type { Mc189Simulation } from './simulation';
import type { VoxelWorld } from './world';

const f = Math.fround;
const length = (x: number, y: number, z: number) => f(Math.sqrt(x * x + y * y + z * z));

// World.method_3612 (§3.3) samples from the entity towards the explosion.
export function getBlockDensity(world: VoxelWorld, box: AxisAlignedBB, center: Vec3) {
  const w = box.maxX - box.minX, h = box.maxY - box.minY, d = box.maxZ - box.minZ;
  const dx = 1 / (w * 2 + 1), dy = 1 / (h * 2 + 1), dz = 1 / (d * 2 + 1);
  const offsetX = (1 - Math.floor(1 / dx) * dx) / 2;
  const offsetZ = (1 - Math.floor(1 / dz) * dz) / 2;
  let clear = 0, total = 0;
  for (let x = 0; x <= 1; x = f(x + dx)) {
    for (let y = 0; y <= 1; y = f(y + dy)) {
      for (let z = 0; z <= 1; z = f(z + dz)) {
        const sample = { x: box.minX + w * x + offsetX, y: box.minY + h * y, z: box.minZ + d * z + offsetZ };
        if (!traceSegment(world, sample, center)) clear++;
        total++;
      }
    }
  }
  return f(clear / total);
}

type Environment = Pick<Mc189Simulation, 'world' | 'player' | 'entities' | 'profile' | 'creative' | 'applyServerVelocity'>;

export function applyExplosion(sim: Environment, center: Vec3, owner: LivingEntityState, radius: number,
  { selfDamage, horizontalForce = 1, verticalForce = 1 }:
    { selfDamage: number | null; horizontalForce?: number; verticalForce?: number }) {
  const { world, player, entities, profile } = sim;
  const result = { distance: 0, exposure: 0, damage: 0, knockback: { x: 0, y: 0, z: 0 } };
  for (const target of [player, ...entities]) {
    const local = target === player;
    const x = target.posX - center.x, z = target.posZ - center.z;
    const distance = length(x, target.posY - center.y, z);
    if (local) result.distance = distance;
    if (!target.alive || radius === 0 || distance > radius) continue;
    const y = target.posY + target.eyeHeight - center.y;
    const norm = length(x, y, z);
    if (!norm) continue;
    const exposure = getBlockDensity(world, target.boundingBox, center);
    if (local) result.exposure = exposure;
    const impact = (1 - distance / radius) * exposure;
    let damage = Math.floor((impact * impact + impact) / 2 * EXPLOSION.damageMultiplier * radius
      + EXPLOSION.damageBaseOffset);
    if (target === owner && selfDamage !== null) damage = Math.min(damage, selfDamage);
    const invulnerable = target.invulnerable || (local && sim.creative);
    if (damage > 0 && !invulnerable) {
      const hit = applyDamage(target, damage, profile, false, owner);
      if (local && hit) result.damage = hit.damage;
    }
    // The local player receives one float packet. Server entities use the protection formula.
    if (local && (invulnerable || distance * distance >= EXPLOSION.packetSyncMaxDistSq)) continue;
    const strength = local ? impact : impact - Math.floor(impact *
      f(target.blastProtectionLevel * EXPLOSION.blastProtectionKnockbackFactorPerLevel));
    const impulse = (component: number, force: number) => {
      const value = component / norm * strength * force;
      return local ? f(value) : value;
    };
    const delta = { x: impulse(x, horizontalForce), y: impulse(y, verticalForce), z: impulse(z, horizontalForce) };
    if (local) result.knockback = delta;
    sim.applyServerVelocity(target, 'add', () => {
      target.motionX += delta.x;
      target.motionY += delta.y;
      target.motionZ += delta.z;
    });
  }
  return result;
}
