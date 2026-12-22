import * as THREE from 'three';
import type { BlockState, Mc189Simulation, PhysicsEvent, Vec3 } from '../physics/mc189';

const CAPACITY = 96;
type Kind = 'crit' | 'spark' | 'shard' | 'smoke' | 'ember';
type BlockTint = (pos: Vec3, state: BlockState, placed: boolean) => number;
const makeParticle = () => ({
  kind: 'spark' as Kind, start: 0, life: 0, size: 0, tint: 0,
  x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, spin: 0,
});

/** Bounded, visual-only pool. Uses tick time, so particles pause along with a run. */
export class ImpactParticles {
  readonly group = new THREE.Group();
  private readonly pool = Array.from({ length: CAPACITY }, makeParticle);
  private readonly cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(), CAPACITY * 2);
  private readonly ring = new THREE.RingGeometry(.94, 1, 40);
  private readonly rings = Array.from({ length: 4 }, () => ({
    start: -Infinity,
    mesh: new THREE.Mesh(this.ring, new THREE.MeshBasicMaterial({
      color: 0xffe6af, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    })),
  }));
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3(0, 0, 1);
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private next = 0;
  private nextRing = 0;
  private seed = 189;
  private unsubscribe?: () => void;
  private simulation?: Mc189Simulation;
  private enabled = true;

  constructor(private readonly blockTint: BlockTint) {
    this.cubes.count = 0;
    this.cubes.frustumCulled = false;
    this.cubes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Preallocate instanceColor, even before the first impact.
    this.cubes.setColorAt(0, this.color);
    this.cubes.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.cubes);
    for (const ring of this.rings) {
      ring.mesh.visible = false;
      this.group.add(ring.mesh);
    }
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  enable(enabled: boolean) {
    this.enabled = this.group.visible = enabled;
    if (!enabled) this.clear();
  }

  bind(sim?: Mc189Simulation) {
    if (sim === this.simulation) return;
    this.unsubscribe?.();
    this.clear();
    this.simulation = sim;
    this.unsubscribe = sim?.subscribe(this.onEvent);
  }

  private clear() {
    for (const p of this.pool) p.life = 0;
    for (const ring of this.rings) {
      ring.start = -Infinity;
      ring.mesh.visible = false;
    }
    this.cubes.count = this.next = this.nextRing = 0;
  }

  private onEvent = (e: PhysicsEvent) => {
    if (!this.enabled) return;
    switch (e.type) {
      case 'attackHit':
        if (e.critical) this.emit(e.tick, e.hitVec, 'crit', 7, 0xfff6af);
        else this.emit(e.tick, e.hitVec, 'spark', 5, 0xffc763);
        break;
      case 'projectileHitEntity':
        if (e.projectile.type !== 'fireball') this.emit(e.tick, e.hitVec, 'spark', 5, 0xffedb5);
        break;
      case 'blockBroken':
        this.emit(e.tick, e.blockPos, 'shard', 11, this.blockTint(e.blockPos, e.block, e.playerPlaced));
        break;
      case 'fireballExploded': case 'tntExploded': {
        const ring = this.rings[this.nextRing++ % this.rings.length];
        ring.start = e.tick;
        ring.mesh.position.copy(e.position);
        this.emit(e.tick, e.position, 'smoke', 6, 0x8e96a0);
        this.emit(e.tick, e.position, 'ember', 9, 0xff862e);
        break;
      }
    }
  };

  private emit(tick: number, pos: Vec3, kind: Kind, count: number, tint: number) {
    const blast = kind === 'smoke' || kind === 'ember', shard = kind === 'shard';
    for (let i = 0; i < count; i++) {
      const p = this.pool[this.next++ % CAPACITY];
      p.start = tick;
      p.kind = kind;
      p.tint = tint;
      const angle = (i + this.random() * .5) * 2 * Math.PI / count;
      const speed = (.06 + this.random() * .07) * (blast ? 2 : 1);
      p.x = pos.x + (shard ? .15 + this.random() * .7 : 0);
      p.y = pos.y + (shard ? .15 + this.random() * .7 : 0);
      p.z = pos.z + (shard ? .15 + this.random() * .7 : 0);
      p.dx = Math.cos(angle) * speed;
      p.dy = (this.random() - .28) * .22 + (blast ? .1 : 0);
      p.dz = Math.sin(angle) * speed;
      p.spin = this.random() * Math.PI;
      p.life = (kind === 'spark' ? 4 : kind === 'smoke' ? 11 : 7) + this.random() * 2;
      p.size = (kind === 'smoke' ? .24 : shard ? .11 : kind === 'crit' ? .135 : .085) * (.7 + .45 * this.random());
    }
  }

  private write(x: number, y: number, z: number) {
    const index = this.cubes.count++;
    this.matrix.compose(this.position, this.rotation, this.scale.set(x, y, z));
    this.cubes.setMatrixAt(index, this.matrix);
    this.cubes.setColorAt(index, this.color);
  }

  update(time: number, camera: THREE.Camera) {
    if (!this.enabled) return;
    for (const ring of this.rings) {
      const u = (time - ring.start) / 7;
      ring.mesh.visible = u >= 0 && u < 1;
      if (!ring.mesh.visible) continue;
      ring.mesh.scale.setScalar(.18 + (2 - u) * u * 2.25);
      ring.mesh.material.opacity = .85 * (1 - u);
      ring.mesh.quaternion.copy(camera.quaternion);
    }
    this.cubes.count = 0;
    for (const p of this.pool) {
      if (!p.life) continue;
      const age = time - p.start;
      if (age < 0 || age >= p.life) { p.life = 0; continue; }
      const smoke = p.kind === 'smoke', decay = 1 - age / p.life;
      const size = p.size * (smoke ? (1.7 - decay) * Math.sqrt(decay) : decay);
      const travel = .35 + age;
      this.position.set(p.x + p.dx * travel, p.y + p.dy * travel - (smoke ? 0 : .01 * age * age), p.z + p.dz * travel);
      this.color.setHex(p.tint).multiplyScalar(.8 + .35 * p.spin / Math.PI);
      this.rotation.setFromAxisAngle(this.axis, p.spin + age * .28).premultiply(camera.quaternion);
      if (p.kind === 'crit') {
        this.write(size, size * .26, size * .26);
        this.write(size * .26, size, size * .26);
      } else if (p.kind === 'spark') this.write(size, size * .33, size * .33);
      else this.write(size, size, size);
    }
    if (!this.cubes.count) return;
    this.cubes.instanceMatrix.needsUpdate = this.cubes.instanceColor!.needsUpdate = true;
  }

  dispose() {
    this.bind(undefined);
    this.group.removeFromParent();
    this.group.clear();
    for (const r of this.rings) r.mesh.material.dispose();
    this.ring.dispose();
    this.cubes.geometry.dispose();
    this.cubes.material.dispose();
    this.cubes.dispose();
  }
}
