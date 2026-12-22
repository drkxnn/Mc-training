import * as THREE from 'three';
import { getInterpolatedPose, type ProjectileState } from '../physics/mc189';

const trailTicks = 6;

function createTrail() {
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array((trailTicks + 1) * 3), 3);
  geometry.setAttribute('position', points);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
    color: 0x295469, transparent: true, opacity: 0.65,
  }));
  line.frustumCulled = false;
  let lastTick = -1, count = 0;
  return {
    line,
    update(p: ProjectileState, head: THREE.Vector3) {
      // Retain one point per observed tick even on high refresh rate displays.
      if (p.ticksExisted !== lastTick) {
        points.array.copyWithin(3, 0, trailTicks * 3);
        points.setXYZ(1, p.prevPosX, p.prevPosY, p.prevPosZ);
        lastTick = p.ticksExisted;
        count = Math.min(trailTicks, count + 1);
      }
      points.setXYZ(0, head.x, head.y, head.z);
      points.needsUpdate = true;
      geometry.setDrawRange(0, count + 1);
    },
    dispose() {
      line.removeFromParent();
      geometry.dispose();
      line.material.dispose();
    },
  };
}

export class ProjectileMeshes {
  readonly group = new THREE.Group();
  private readonly models = new Map<ProjectileState, {
    mesh: THREE.Mesh;
    trail?: ReturnType<typeof createTrail>;
  }>();
  private readonly ball = new THREE.IcosahedronGeometry(0.5, 1);
  private readonly shaft = new THREE.BoxGeometry(0.045, 0.045, 0.9);
  private readonly shaftAxis = new THREE.Vector3(0, 0, 1);
  private readonly direction = new THREE.Vector3();
  private readonly materials = {
    arrow: new THREE.MeshLambertMaterial({ color: 0x59351b }),
    snowball: new THREE.MeshLambertMaterial({ color: 0xfaffff }),
    ender_pearl: new THREE.MeshStandardMaterial({ color: 0x05645f, roughness: 0.25 }),
    fireball: new THREE.MeshStandardMaterial({ color: 0xffc42d, emissive: 0xff6600 }),
  };

  sync(projectiles: readonly ProjectileState[], partialTicks: number, trails: boolean) {
    for (const [p, model] of this.models) {
      if (projectiles.includes(p)) continue;
      model.mesh.removeFromParent();
      model.trail?.dispose();
      this.models.delete(p);
    }
    for (const p of projectiles) {
      let model = this.models.get(p);
      if (!model) {
        const mesh = new THREE.Mesh(p.type === 'arrow' ? this.shaft : this.ball, this.materials[p.type]);
        if (p.type !== 'arrow') mesh.scale.setScalar(p.width);
        this.group.add(mesh);
        model = { mesh };
        this.models.set(p, model);
      }
      const pose = getInterpolatedPose(p, partialTicks);
      model.mesh.position.set(pose.x, pose.y, pose.z);
      if (p.type === 'arrow') {
        // The shaft follows the actual ballistic tangent, independent of the
        // smoothed entity angles. Old stationary replays only have angles.
        const direction = this.direction.set(p.motionX, p.motionY, p.motionZ);
        if (direction.lengthSq()) model.mesh.quaternion.setFromUnitVectors(this.shaftAxis, direction.normalize());
        else model.mesh.rotation.set(-pose.pitch * Math.PI / 180, pose.yaw * Math.PI / 180, 0, 'YXZ');
      }
      if (trails && !p.inGround) {
        if (!model.trail) {
          model.trail = createTrail();
          this.group.add(model.trail.line);
        }
        model.trail.update(p, model.mesh.position);
      } else if (model.trail) {
        model.trail.dispose();
        model.trail = undefined;
      }
    }
  }

  dispose() {
    this.sync([], 0, false);
    this.ball.dispose();
    this.shaft.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }
}
