import { HITBOX, PLACEMENT } from './constants';

export interface Vec3 { x: number; y: number; z: number }
export const FACE_NORMAL = {
  WEST: { x: -1, y: 0, z: 0 }, EAST: { x: 1, y: 0, z: 0 },
  DOWN: { x: 0, y: -1, z: 0 }, UP: { x: 0, y: 1, z: 0 },
  NORTH: { x: 0, y: 0, z: -1 }, SOUTH: { x: 0, y: 0, z: 1 },
} as const;
export type BlockFace = keyof typeof FACE_NORMAL;
export interface Intercept { face: BlockFace; hitVec: Vec3; distance: number }

function clip(min: number, max: number, otherMin: number, otherMax: number, delta: number) {
  if (delta > 0 && otherMax <= min) return Math.min(delta, min - otherMax);
  if (delta < 0 && otherMin >= max) return Math.max(delta, max - otherMin);
  return delta;
}

export function distanceSquared(a: Vec3, b: Vec3) {
  const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
  return x * x + y * y + z * z;
}

export class AxisAlignedBB {
  constructor(
    readonly minX: number, readonly minY: number, readonly minZ: number,
    readonly maxX: number, readonly maxY: number, readonly maxZ: number,
  ) {}

  static fromEntityPos(x: number, y: number, z: number, width = HITBOX.playerWidth, height = HITBOX.playerHeight) {
    const half = Math.fround(Math.fround(width) / 2);
    return new AxisAlignedBB(x - half, y, z - half, x + half, y + Math.fround(height), z + half);
  }

  expand(x: number, y = x, z = x) {
    return new AxisAlignedBB(this.minX - x, this.minY - y, this.minZ - z,
      this.maxX + x, this.maxY + y, this.maxZ + z);
  }

  stretch(x: number, y: number, z: number) {
    return new AxisAlignedBB(
      this.minX + Math.min(x, 0), this.minY + Math.min(y, 0), this.minZ + Math.min(z, 0),
      this.maxX + Math.max(x, 0), this.maxY + Math.max(y, 0), this.maxZ + Math.max(z, 0),
    );
  }

  offset(x: number, y: number, z: number) {
    return new AxisAlignedBB(this.minX + x, this.minY + y, this.minZ + z,
      this.maxX + x, this.maxY + y, this.maxZ + z);
  }

  contains({ x, y, z }: Vec3) {
    return x > this.minX && x < this.maxX && y > this.minY && y < this.maxY
      && z > this.minZ && z < this.maxZ;
  }

  intersectsWith(b: AxisAlignedBB) {
    return b.maxX > this.minX && b.minX < this.maxX && b.maxY > this.minY
      && b.minY < this.maxY && b.maxZ > this.minZ && b.minZ < this.maxZ;
  }

  calculateXOffset(b: AxisAlignedBB, dx: number) {
    if (b.maxY <= this.minY || b.minY >= this.maxY || b.maxZ <= this.minZ || b.minZ >= this.maxZ) return dx;
    return clip(this.minX, this.maxX, b.minX, b.maxX, dx);
  }

  calculateYOffset(b: AxisAlignedBB, dy: number) {
    if (b.maxX <= this.minX || b.minX >= this.maxX || b.maxZ <= this.minZ || b.minZ >= this.maxZ) return dy;
    return clip(this.minY, this.maxY, b.minY, b.maxY, dy);
  }

  calculateZOffset(b: AxisAlignedBB, dz: number) {
    if (b.maxX <= this.minX || b.minX >= this.maxX || b.maxY <= this.minY || b.minY >= this.maxY) return dz;
    return clip(this.minZ, this.maxZ, b.minZ, b.maxZ, dz);
  }

  calculateIntercept(origin: Vec3, end: Vec3): Intercept | null {
    const delta = { x: end.x - origin.x, y: end.y - origin.y, z: end.z - origin.z };
    let best = Infinity;
    let result: Intercept | null = null;
    const plane = (axis: keyof Vec3, bound: number, face: BlockFace) => {
      if (delta[axis] * delta[axis] < PLACEMENT.vec3dLerpMinDeltaSq) return;
      const t = (bound - origin[axis]) / delta[axis];
      if (t < 0 || t > 1) return;
      const x = origin.x + delta.x * t, y = origin.y + delta.y * t, z = origin.z + delta.z * t;
      if (axis !== 'x' && (x < this.minX || x > this.maxX)) return;
      if (axis !== 'y' && (y < this.minY || y > this.maxY)) return;
      if (axis !== 'z' && (z < this.minZ || z > this.maxZ)) return;
      const hitVec = { x, y, z };
      const d = distanceSquared(origin, hitVec);
      if (d < best) {
        best = d;
        result = { face, hitVec, distance: Math.sqrt(d) };
      }
    };
    plane('x', this.minX, 'WEST');
    plane('x', this.maxX, 'EAST');
    plane('y', this.minY, 'DOWN');
    plane('y', this.maxY, 'UP');
    plane('z', this.minZ, 'NORTH');
    plane('z', this.maxZ, 'SOUTH');
    return result;
  }
}
