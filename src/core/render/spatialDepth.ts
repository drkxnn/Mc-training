import * as THREE from 'three';
import type { VoxelWorld } from '../physics/mc189';
import type { GraphicPreset } from '../types';

const gradients = {
  'modern-clean': { day: [0xeaf4ff, 0x91c3ef, 0xb5c6d5], night: [0x344961, 0x0a1224, 0x090e17] },
  'mc-classic': { day: [0xc1dbff, 0x5994f8, 0x8db0df], night: [0x233d72, 0x070c25, 0x101c36] },
  'warm-stylized': { day: [0xffe6c6, 0x8fb8d0, 0xcda994], night: [0x70495a, 0x211c39, 0x1b141e] },
};

export class Horizon {
  private readonly sphere = new THREE.SphereGeometry(120, 32, 48);
  private readonly paint = new THREE.MeshBasicMaterial({
    side: THREE.BackSide, vertexColors: true, depthWrite: false, fog: false,
  });
  readonly mesh = new THREE.Mesh(this.sphere, this.paint);

  constructor() {
    this.mesh.renderOrder = -1;
    this.sphere.setAttribute('color', new THREE.BufferAttribute(
      new Float32Array(this.sphere.attributes.position.count * 3), 3));
  }

  apply(scene: THREE.Scene, preset: GraphicPreset, dark: boolean) {
    if (preset === 'competitive' || preset === 'flat-toon') {
      this.mesh.visible = false;
      const competitive = preset === 'competitive';
      scene.background = new THREE.Color(dark ? (competitive ? 0x131c2a : 0x0d131c)
        : competitive ? 0xd4dee6 : 0xeef3f7);
      scene.fog = null;
      return;
    }
    this.mesh.visible = true;
    const [rim, zenith, nadir] = gradients[preset][dark ? 'night' : 'day'];
    const horizon = new THREE.Color(rim), above = new THREE.Color(zenith), below = new THREE.Color(nadir);
    scene.background = horizon;
    const { position, color } = this.sphere.attributes;
    const tint = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const h = position.getY(i) / this.sphere.parameters.radius;
      tint.copy(horizon).lerp(h > 0 ? above : below, Math.min(1, Math.abs(h) * (h > 0 ? 1.6 : 3)));
      color.setXYZ(i, tint.r, tint.g, tint.b);
    }
    color.needsUpdate = true;
    scene.fog = preset === 'warm-stylized' ? new THREE.Fog(horizon, 14, 130)
      : preset === 'mc-classic' ? new THREE.Fog(horizon, 40, 150) : new THREE.Fog(horizon, 20, 155);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.sphere.dispose();
    this.paint.dispose();
  }
}

const fadeHeight = 10;

export function shadowGround(world: VoxelWorld, x: number, feet: number, z: number) {
  const bx = Math.floor(x), bz = Math.floor(z);
  // A damaged replay can contain a height so large that decrementing it no
  // longer changes the float. Limit the search by distance in all cases.
  const floor = Math.floor(feet);
  for (let depth = 0; depth <= fadeHeight + 1; depth++) {
    const y = floor - depth;
    if (y < feet - fadeHeight - 1) break;
    const block = world.getBlock(bx, y, bz);
    if (!block?.solid) continue;
    const b = block.bounds;
    const top = y + b.maxY;
    if (top <= feet + .001 && x - bx >= b.minX && x - bx <= b.maxX &&
        z - bz >= b.minZ && z - bz <= b.maxZ) return top;
  }
}

function blobTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#000');
  fade.addColorStop(.45, 'rgba(0,0,0,.78)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// Reuse a plane and texture across all entities and keep only a pool of materials
// for per-shadow opacity. No scene allocations on steady-state frames.
export class ContactShadows {
  readonly group = new THREE.Group();
  private readonly plane = new THREE.PlaneGeometry();
  private readonly blob = blobTexture();
  private readonly pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private used = 0;
  private opacity = 0;

  begin(preset: GraphicPreset) {
    this.group.visible = preset !== 'flat-toon';
    this.opacity = preset === 'mc-classic' ? .52 : preset === 'competitive' ? .23 : .36;
    for (let i = 0; i < this.used; i++) this.pool[i].visible = false;
    this.used = 0;
  }

  add(world: VoxelWorld, x: number, feet: number, z: number, width: number, referenceY?: number) {
    if (!this.group.visible) return;
    const ground = shadowGround(world, x, feet, z) ?? referenceY;
    if (ground === undefined || ground > feet + .001) return;
    const height = Math.max(0, feet - ground);
    if (height >= fadeHeight) return;
    let shadow = this.pool[this.used++];
    if (!shadow) {
      shadow = new THREE.Mesh(this.plane, new THREE.MeshBasicMaterial({
        map: this.blob, depthWrite: false, transparent: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      }));
      shadow.rotation.x = -Math.PI / 2;
      this.pool.push(shadow);
      this.group.add(shadow);
    }
    shadow.visible = true;
    shadow.position.set(x, ground + .01, z);
    shadow.scale.setScalar(width / (1 + height * .13));
    shadow.material.opacity = this.opacity * (1 - height / fadeHeight) ** 2;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.clear();
    for (const mesh of this.pool) mesh.material.dispose();
    this.pool.length = 0;
    this.blob.dispose();
    this.plane.dispose();
  }
}
