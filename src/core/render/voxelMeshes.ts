import * as THREE from 'three';
import type { GraphicPreset } from '../types';
import { classicMaterial, faceShading, terrainPattern, tileIndex, voxelTexture } from './voxelTextures';
import { ICE, PACKED_ICE, SLIME, SOURCE_HEIGHT, type BlockState, type Vec3, type VoxelWorld } from '../physics/mc189';

export type BlockColor = (pos: Vec3, block: BlockState) => number;

const colors = { player_placed: 0xcfa36e, buildable_all: 0x7ea9cc, no_place: 0x8e959e,
  ladder_only: 0xe0b84c, water_only: 0x4cc2d6 };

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
  return pos.y === 0 ? 0xa8c0d4 : 0x7ea9cc;
}

function key(p: Vec3) {
  return `${p.x},${p.y},${p.z}`;
}

export function blockTransform(p: Vec3, block: BlockState, padding = 0, target = new THREE.Matrix4()) {
  const b = block.bounds;
  return target.makeScale(
    b.maxX - b.minX + padding, b.maxY - b.minY + padding, b.maxZ - b.minZ + padding,
  ).setPosition(
    p.x + (b.minX + b.maxX) / 2, p.y + (b.minY + b.maxY) / 2, p.z + (b.minZ + b.maxZ) / 2,
  );
}

// WebGL on Windows clamps native lines to 1px. Use opacity for world edges;
// depth testing prevents several overlapping blocks from accumulating opacity.
export const outlineAlpha = (thickness: number) => THREE.MathUtils.clamp(thickness / 3, 0, 1);

// Dense slots keep faces and edges in two draw calls. Removing a cell moves only the last slot.
export class VoxelMeshes {
  readonly group = new THREE.Group();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edges = new THREE.EdgesGeometry(this.cube);
  private readonly lit = new THREE.MeshLambertMaterial({
    map: voxelTexture('grain'), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  private readonly flat = new THREE.MeshBasicMaterial({
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  private readonly classic = classicMaterial();
  private readonly ladderMap = voxelTexture('ladder');
  private readonly waterMap = voxelTexture('water');
  private readonly neutral = new THREE.Color(0x9ca8b5);
  private readonly faceColor = new THREE.Color();
  private readonly inkColor = new THREE.Color();
  private readonly transform = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private preset: GraphicPreset = 'modern-clean';
  private dark = false;
  private readonly edgeMaterial = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthFunc: THREE.LessDepth,
  });
  private readonly special = new Map<string, THREE.Object3D>();
  private readonly wood = new THREE.MeshLambertMaterial({ color: 0xb27032 });
  private readonly water = new THREE.MeshLambertMaterial({
    color: 0x2788e9, transparent: true, opacity: 0.52, depthWrite: false, side: THREE.DoubleSide,
  });
  private readonly slots = new Map<string, number>();
  private readonly cells: { pos: Vec3; block: BlockState }[] = [];
  private capacity = 0;
  private faces!: THREE.InstancedMesh;
  private lines!: THREE.LineSegments;
  private world?: VoxelWorld;
  private readonly outline = new THREE.LineBasicMaterial({
    color: 0x2b2e33, transparent: true, depthFunc: THREE.LessDepth,
  });
  private tiles!: THREE.InstancedBufferAttribute;
  private strokes!: THREE.BufferAttribute;
  private positions!: THREE.BufferAttribute;
  private unsubscribe?: () => void;

  constructor(private readonly color: BlockColor = defaultColor) {
    this.allocate(64);
    this.apply('modern-clean', 1.2, false);
  }

  private get material() {
    return this.preset === 'mc-classic' ? this.classic :
      this.preset === 'flat-toon' || this.preset === 'competitive' ? this.flat : this.lit;
  }

  apply(preset: GraphicPreset, thickness: number, dark: boolean) {
    for (const lines of [this.edgeMaterial, this.outline]) {
      lines.opacity = outlineAlpha(thickness);
      lines.visible = thickness > 0;
    }
    if (this.preset === preset && this.dark === dark) return;
    this.preset = preset;
    this.dark = dark;
    this.faces.material = this.material;
    this.neutral.setHex(dark ? 0x4c5869 : 0xb8c3ce);
    this.wood.map = preset === 'mc-classic' ? this.ladderMap : null;
    this.water.map = preset === 'mc-classic' ? this.waterMap : null;
    this.wood.needsUpdate = this.water.needsUpdate = true;
    for (let i = 0; i < this.cells.length; i++) this.writeColor(i);
    this.markColors();
  }

  private allocate(capacity: number) {
    this.releaseBuffers();
    this.capacity = capacity;
    const batch = new THREE.BoxGeometry();
    faceShading(batch);
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    batch.setAttribute('tileIndex', this.tiles);
    this.faces = new THREE.InstancedMesh(batch, this.material, capacity);
    this.faces.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(
      new Float32Array(this.edges.attributes.position.count * 3 * capacity), 3,
    ).setUsage(THREE.DynamicDrawUsage);
    this.strokes = new THREE.BufferAttribute(new Float32Array(this.positions.array.length), 3);
    geometry.setAttribute('color', this.strokes);
    geometry.setAttribute('position', this.positions);
    this.lines = new THREE.LineSegments(geometry, this.edgeMaterial);
    // Dynamic arena bounds would otherwise require a full scan on each placement.
    this.faces.frustumCulled = this.lines.frustumCulled = false;
    this.group.add(this.faces, this.lines);
    this.writeAll();
  }

  blockColor(pos: Vec3, block: BlockState, placed = false) {
    return placed ? block.tint ?? colors.player_placed : block.goal ? 0x3fa85b :
      block.tint ?? (block.surface ? colors[block.surface] : this.color(pos, block));
  }

  private writeColor(i: number) {
    const { pos, block } = this.cells[i];
    const placed = this.world?.getSurface(pos.x, pos.y, pos.z) === 'player_placed';
    const color = this.blockColor(pos, block, placed);
    const face = this.faceColor.setHex(color);
    const neutral = !block.surface && !block.goal && !placed && !block.kind?.startsWith('bed_');
    const pattern = terrainPattern(block, placed, neutral && pos.y === 0 && color === 0xa8c0d4);
    this.tiles.setX(i, tileIndex(pattern));
    if (this.preset === 'mc-classic') {
      if (pattern === 'grass') face.setHex(0xffffff);
      else if (pattern === 'stone' && neutral && (color === 0x7ea9cc || color === 0xa8c0d4))
        face.setHex(this.dark ? 0x9195a1 : 0xc3c2c3);
    } else if (this.preset === 'competitive') {
      face.lerp(this.neutral, neutral ? .8 : .3);
    } else if (this.preset === 'flat-toon' && this.dark) face.multiplyScalar(.62);
    this.faces.setColorAt(i, face);
    // Contrast against the actual face color, including custom arena palettes.
    const luminance = .2126 * face.r + .7152 * face.g + .0722 * face.b;
    const ink = this.inkColor.setHex(luminance < .075 ? 0x8495ad : placed ? 0x3a3530 : 0x2b2e33);
    const vertices = this.edges.attributes.position.count;
    for (let j = 0; j < vertices; j++) this.strokes.setXYZ(i * vertices + j, ink.r, ink.g, ink.b);
  }

  private markAll(attr: THREE.BufferAttribute) {
    // Keep an explicit range even if a single cell changes before the next draw.
    const size = attr === this.positions || attr === this.strokes ? this.edges.attributes.position.count * 3 : attr.itemSize;
    attr.clearUpdateRanges();
    if (this.cells.length) attr.addUpdateRange(0, this.cells.length * size);
    attr.needsUpdate = true;
  }

  private markColors() {
    if (this.faces.instanceColor) this.markAll(this.faces.instanceColor);
    this.markAll(this.strokes);
    this.markAll(this.tiles);
  }

  private writeAll() {
    // One upload on a map change. A separate range per attribute per block
    // would otherwise queue thousands of entries before the first draw.
    for (let i = 0; i < this.cells.length; i++) this.write(i, false);
    this.markColors();
    this.markAll(this.faces.instanceMatrix);
    this.markAll(this.positions);
    this.updateCounts();
  }

  private write(i: number, incremental = true) {
    const { pos, block } = this.cells[i];
    const transform = blockTransform(pos, block, 0, this.transform);
    this.faces.setMatrixAt(i, transform);
    this.writeColor(i);
    const edge = this.edges.attributes.position;
    const point = this.point;
    for (let j = 0; j < edge.count; j++) {
      point.fromBufferAttribute(edge, j).applyMatrix4(transform);
      this.positions.setXYZ(i * edge.count + j, point.x, point.y, point.z);
    }
    if (!incremental) return;
    for (const attr of [this.faces.instanceMatrix, this.faces.instanceColor!, this.tiles, this.positions, this.strokes]) {
      const size = attr === this.positions || attr === this.strokes ? edge.count * 3 : attr.itemSize;
      attr.addUpdateRange(i * size, size);
      attr.needsUpdate = true;
    }
  }

  private updateCounts() {
    this.faces.count = this.cells.length;
    this.lines.geometry.setDrawRange(0, this.cells.length * this.edges.attributes.position.count);
  }

  private addSpecial(pos: Vec3, block: BlockState) {
    if (!block.water && block.kind !== 'ladder') return false;
    this.removeBlockMesh(pos);
    const mesh = block.water ? new THREE.Mesh(this.cube, this.water) : new THREE.Group();
    if (block.water) {
      mesh.add(new THREE.LineSegments(this.edges, this.outline));
      mesh.scale.y = SOURCE_HEIGHT;
      mesh.position.set(pos.x + 0.5, pos.y + SOURCE_HEIGHT / 2, pos.z + 0.5);
    } else {
      const b = block.bounds;
      mesh.position.set(pos.x + (b.minX + b.maxX) / 2, pos.y + 0.5, pos.z + (b.minZ + b.maxZ) / 2);
      if (block.facing === 'east' || block.facing === 'west') mesh.rotation.y = Math.PI / 2;
      const bar = (x: number, y: number, width: number, height: number) => {
        const part = new THREE.Mesh(this.cube, this.wood);
        part.scale.set(width, height, 0.1);
        part.position.set(x, y, 0);
        part.add(new THREE.LineSegments(this.edges, this.outline));
        mesh.add(part);
      };
      for (const x of [-0.36, 0.36]) bar(x, 0, 0.09, 1);
      for (const y of [-0.375, -0.125, 0.125, 0.375]) bar(0, y, 0.63, 0.075);
    }
    this.special.set(key(pos), mesh);
    this.group.add(mesh);
    return true;
  }

  private clearSpecial() {
    for (const mesh of this.special.values()) mesh.removeFromParent();
    this.special.clear();
  }

  addBlockMesh(pos: Vec3, block: BlockState) {
    if (this.addSpecial(pos, block)) return;
    if (this.special.has(key(pos))) this.removeBlockMesh(pos);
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
    this.special.get(id)?.removeFromParent();
    this.special.delete(id);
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
    this.world = world;
    this.unsubscribe?.();
    this.cells.length = 0;
    this.slots.clear();
    this.clearSpecial();
    world.forEachBlock((pos, block) => {
      if (this.addSpecial(pos, block)) return;
      this.slots.set(key(pos), this.cells.length);
      this.cells.push({ pos, block });
    });
    if (this.cells.length > this.capacity) {
      this.allocate(2 ** Math.ceil(Math.log2(this.cells.length + 1)));
    } else {
      this.writeAll();
    }
    this.unsubscribe = world.subscribe((pos, block) => {
      if (block) this.addBlockMesh(pos, block);
      else this.removeBlockMesh(pos);
    });
  }

  private releaseBuffers() {
    this.faces?.removeFromParent();
    this.lines?.removeFromParent();
    this.faces?.geometry.dispose();
    this.faces?.dispose();
    this.lines?.geometry.dispose();
  }

  dispose() {
    this.unsubscribe?.();
    this.releaseBuffers();
    this.clearSpecial();
    this.outline.dispose();
    this.world = undefined;
    this.water.dispose();
    this.wood.dispose();
    this.cube.dispose();
    this.edges.dispose();
    this.lit.map?.dispose();
    this.lit.dispose();
    this.classic.map?.dispose();
    this.classic.dispose();
    this.flat.dispose();
    this.waterMap.dispose();
    this.ladderMap.dispose();
    this.edgeMaterial.dispose();
    this.cells.length = 0;
    this.slots.clear();
  }
}
