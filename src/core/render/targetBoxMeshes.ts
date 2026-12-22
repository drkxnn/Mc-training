import * as THREE from 'three';
import type { AxisAlignedBB } from '../physics/mc189';

export interface RenderTargetBox {
  readonly id: string;
  readonly box: AxisAlignedBB;
  readonly color?: number;
  readonly edgeColor?: number;
  readonly opacity?: number;
  readonly wireframeOnly?: boolean;
}

interface TargetBoxModel {
  root: THREE.Group;
  fill: THREE.Mesh;
  fillMaterial: THREE.MeshLambertMaterial;
  edges: THREE.LineSegments;
  edgeMaterial: THREE.LineBasicMaterial;
}

const DEFAULT_FILL_COLOR = 0xe85d24;
const DEFAULT_EDGE_COLOR = 0x111827;

export class TargetBoxMeshes {
  readonly group = new THREE.Group();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edgeGeometry = new THREE.EdgesGeometry(this.cube);
  private readonly models = new Map<string, TargetBoxModel>();
  private readonly activeIds = new Set<string>();
  private defaultEdge = DEFAULT_EDGE_COLOR;
  private competitive = false;
  private boxes: readonly RenderTargetBox[] = [];

  get visibleBoxes() {
    return this.group.visible ? this.boxes : [];
  }

  setDark(dark: boolean, competitive = false) {
    this.competitive = competitive;
    this.defaultEdge = dark ? (competitive ? 0xffffff : 0xb8d5ef) : DEFAULT_EDGE_COLOR;
    this.sync(this.boxes);
  }

  sync(boxes: readonly RenderTargetBox[]) {
    this.boxes = boxes;
    const { activeIds } = this;
    activeIds.clear();
    for (const box of boxes) activeIds.add(box.id);
    for (const [id, model] of this.models) {
      if (activeIds.has(id)) continue;
      this.releaseModel(model);
      this.models.delete(id);
    }

    for (const item of boxes) {
      let model = this.models.get(item.id);
      if (!model) {
        const root = new THREE.Group();
        const fillMaterial = new THREE.MeshLambertMaterial({
          color: item.color ?? DEFAULT_FILL_COLOR,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
        const fill = new THREE.Mesh(this.cube, fillMaterial);
        const edgeMaterial = new THREE.LineBasicMaterial({
          color: item.edgeColor ?? DEFAULT_EDGE_COLOR,
        });
        const edges = new THREE.LineSegments(this.edgeGeometry, edgeMaterial);
        root.add(fill, edges);
        this.group.add(root);
        model = { root, fill, fillMaterial, edges, edgeMaterial };
        this.models.set(item.id, model);
      }

      const { box } = item;
      const sx = Math.max(0.01, box.maxX - box.minX);
      const sy = Math.max(0.01, box.maxY - box.minY);
      const sz = Math.max(0.01, box.maxZ - box.minZ);
      model.root.position.set(
        (box.minX + box.maxX) / 2,
        (box.minY + box.maxY) / 2,
        (box.minZ + box.maxZ) / 2,
      );
      model.root.scale.set(sx, sy, sz);

      const opacity = item.opacity ?? 1;
      model.fill.visible = !item.wireframeOnly;
      model.fillMaterial.color.setHex(item.color ?? DEFAULT_FILL_COLOR);
      if (this.competitive) model.fillMaterial.color.offsetHSL(0, .28, .04);
      model.fillMaterial.emissive.copy(model.fillMaterial.color).multiplyScalar(this.competitive ? .35 : 0);
      model.fillMaterial.transparent = opacity < 1;
      model.fillMaterial.opacity = opacity;
      model.fillMaterial.depthWrite = opacity >= 1;
      model.edgeMaterial.color.setHex(item.edgeColor ?? this.defaultEdge);
    }
  }

  private releaseModel(model: TargetBoxModel) {
    model.root.removeFromParent();
    model.fillMaterial.dispose();
    model.edgeMaterial.dispose();
  }

  dispose() {
    for (const model of this.models.values()) this.releaseModel(model);
    this.models.clear();
    this.activeIds.clear();
    this.boxes = [];
    this.cube.dispose();
    this.edgeGeometry.dispose();
  }
}
