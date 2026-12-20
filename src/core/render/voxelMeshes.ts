import * as THREE from 'three';
import { ICE, PACKED_ICE, SLIME, type BlockState, type Vec3, type VoxelWorld } from '../physics/mc189';

export type BlockColor = (pos: Vec3, block: BlockState) => number;

function defaultColor(pos: Vec3, block: BlockState) {
  switch (block.kind) {
    case 'wool': return 0x54a1dc;
    case 'wood_planks': return 0xbd874a;
    case 'endstone': return 0xe7df96;
    case 'obsidian': return 0x312645;
    case 'blast_glass': return 0x9adde0;
    case 'bed_foot': return 0xd84040;
    case 'bed_head': return 0xfff1de;
  }
  if (block === ICE || block === PACKED_ICE) return 0x9bd6ef;
  if (block === SLIME) return 0x80c977;
  return pos.y === 0 ? 0xd5d9dc : 0x95acbf;
}

function key(p: Vec3) {
  return [p.x, p.y, p.z].join(',');
}

export function blockTransform(p: Vec3, block: BlockState, padding = 0) {
  const b = block.bounds;
  return new THREE.Matrix4().makeScale(
    b.maxX - b.minX + padding, b.maxY - b.minY + padding, b.maxZ - b.minZ + padding,
  ).setPosition(
    p.x + (b.minX + b.maxX) / 2, p.y + (b.minY + b.maxY) / 2, p.z + (b.minZ + b.maxZ) / 2,
  );
}

// Dense slots keep faces and edges in two draw calls. Removing a cell moves only the last slot.
export class VoxelMeshes {
  readonly group = new THREE.Group();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edges = new THREE.EdgesGeometry(this.cube);
  private readonly faceMaterial = new THREE.MeshLambertMaterial({
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  private readonly edgeMaterial = new THREE.LineBasicMaterial({ color: 0x536273 });
  private readonly slots = new Map<string, number>();
  private readonly cells: { pos: Vec3; block: BlockState }[] = [];
  private capacity = 0;
  private faces!: THREE.InstancedMesh;
  private lines!: THREE.LineSegments;
  private positions!: THREE.BufferAttribute;
  private unsubscribe?: () => void;

  constructor(private readonly color: BlockColor = defaultColor) {
    this.allocate(64);
  }

  private allocate(capacity: number) {
    this.releaseBuffers();
    this.capacity = capacity;
    this.faces = new THREE.InstancedMesh(this.cube, this.faceMaterial, capacity);
    this.faces.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(
      new Float32Array(this.edges.attributes.position.count * 3 * capacity), 3,
    ).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    this.lines = new THREE.LineSegments(geometry, this.edgeMaterial);
    // Dynamic arena bounds would otherwise require a full scan on each placement.
    this.faces.frustumCulled = this.lines.frustumCulled = false;
    this.group.add(this.faces, this.lines);
    this.cells.forEach((_, i) => this.write(i));
    this.updateCounts();
  }

  private write(i: number) {
    const { pos, block } = this.cells[i];
    const transform = blockTransform(pos, block);
    this.faces.setMatrixAt(i, transform);
    this.faces.setColorAt(i, new THREE.Color(this.color(pos, block)));
    const edge = this.edges.attributes.position;
    const point = new THREE.Vector3();
    for (let j = 0; j < edge.count; j++) {
      point.fromBufferAttribute(edge, j).applyMatrix4(transform);
      this.positions.setXYZ(i * edge.count + j, point.x, point.y, point.z);
    }
    for (const attr of [this.faces.instanceMatrix, this.faces.instanceColor!, this.positions]) {
      const size = attr === this.positions ? edge.count * 3 : attr.itemSize;
      attr.addUpdateRange(i * size, size);
      attr.needsUpdate = true;
    }
  }

  private updateCounts() {
    this.faces.count = this.cells.length;
    this.lines.geometry.setDrawRange(0, this.cells.length * this.edges.attributes.position.count);
  }

  addBlockMesh(pos: Vec3, block: BlockState) {
    const id = key(pos);
    const i = this.slots.get(id) ?? this.cells.length;
    if (i === this.capacity) this.allocate(this.capacity * 2);
    this.slots.set(id, i);
    this.cells[i] = { pos: { ...pos }, block };
    this.write(i);
    this.updateCounts();
  }

  removeBlockMesh(pos: Vec3) {
    const id = key(pos);
    const i = this.slots.get(id);
    if (i === undefined) return;
    this.slots.delete(id);
    const last = this.cells.pop()!;
    if (i < this.cells.length) {
      this.cells[i] = last;
      this.slots.set(key(last.pos), i);
      this.write(i);
    }
    this.updateCounts();
  }

  syncWorld(world: VoxelWorld) {
    this.unsubscribe?.();
    this.cells.length = 0;
    this.slots.clear();
    world.forEachBlock((pos, block) => {
      this.slots.set(key(pos), this.cells.length);
      this.cells.push({ pos, block });
    });
    if (this.cells.length > this.capacity) {
      this.allocate(2 ** Math.ceil(Math.log2(this.cells.length + 1)));
    } else {
      this.cells.forEach((_, i) => this.write(i));
      this.updateCounts();
    }
    this.unsubscribe = world.subscribe((pos, block) => {
      if (block) this.addBlockMesh(pos, block);
      else this.removeBlockMesh(pos);
    });
  }

  private releaseBuffers() {
    this.group.clear();
    this.faces?.dispose();
    this.lines?.geometry.dispose();
  }

  dispose() {
    this.unsubscribe?.();
    this.releaseBuffers();
    this.cube.dispose();
    this.edges.dispose();
    this.faceMaterial.dispose();
    this.edgeMaterial.dispose();
    this.cells.length = 0;
    this.slots.clear();
  }
}
