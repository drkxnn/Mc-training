import * as THREE from 'three';
import type { TntPose } from '../physics/mc189';

export class TntMeshes {
  readonly group = new THREE.Group();
  private readonly cube = new THREE.BoxGeometry();
  private readonly band = new THREE.MeshLambertMaterial({ color: 0xffe6c6 });
  private readonly models = new Map<number, THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>>();

  sync(poses: readonly TntPose[], partial: number) {
    for (const [id, mesh] of this.models) {
      if (poses.some(p => p.id === id)) continue;
      mesh.removeFromParent();
      mesh.material.dispose();
      this.models.delete(id);
    }
    for (const p of poses) {
      let mesh = this.models.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.cube, new THREE.MeshLambertMaterial({ color: 0xc9261e }));
        const belt = new THREE.Mesh(this.cube, this.band);
        belt.scale.set(1.005, 0.32, 1.005);
        mesh.add(belt);
        this.models.set(p.id, mesh);
        this.group.add(mesh);
      }
      const lerp = (a: number, b: number) => a + (b - a) * partial;
      mesh.position.set(lerp(p.prevPosX, p.posX), lerp(p.prevPosY, p.posY) + 0.5, lerp(p.prevPosZ, p.posZ));
      // TntEntityRenderer.render: five-tick flashes, quartic swelling in the last five ticks.
      const remaining = Math.max(0, p.fuse - partial);
      mesh.scale.setScalar(1 + 0.3 * THREE.MathUtils.clamp(1 - remaining / 5, 0, 1) ** 4);
      mesh.material.emissive.setScalar(Math.floor(remaining / 5) % 2 ? 0 : 0.8 / (1 + remaining / 50));
    }
  }

  dispose() {
    this.sync([], 0);
    this.band.dispose();
    this.cube.dispose();
  }
}
