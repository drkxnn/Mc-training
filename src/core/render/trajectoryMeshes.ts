import * as THREE from 'three';
import type { Vec3 } from '../physics/mc189';

export interface RenderTrajectory {
  readonly id: string;
  readonly points: readonly Vec3[];
  readonly color: number;
  readonly opacity?: number;
  readonly impactPos?: Vec3 | null;
  readonly impactColor?: number;
  readonly impactRadius?: number;
}

interface TrajectoryModel {
  root: THREE.Group;
  line: THREE.Line;
  lineGeometry: THREE.BufferGeometry;
  lineMaterial: THREE.LineBasicMaterial;
  marker: THREE.Mesh;
  markerMaterial: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
}

export class TrajectoryMeshes {
  readonly group = new THREE.Group();
  private readonly sphere = new THREE.SphereGeometry(1, 12, 10);
  private readonly ringGeo = new THREE.RingGeometry(0.75, 1.15, 20);
  private readonly models = new Map<string, TrajectoryModel>();
  private readonly activeIds = new Set<string>();

  constructor() {
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  sync(trajectories: readonly RenderTrajectory[]) {
    const { activeIds } = this;
    activeIds.clear();
    for (const trajectory of trajectories) activeIds.add(trajectory.id);
    for (const [id, model] of this.models) {
      if (activeIds.has(id)) continue;
      this.releaseModel(model);
      this.models.delete(id);
    }

    for (const item of trajectories) {
      let model = this.models.get(item.id);
      if (!model) {
        const root = new THREE.Group();
        const lineGeometry = new THREE.BufferGeometry();
        const lineMaterial = new THREE.LineBasicMaterial({
          color: item.color,
          transparent: true,
          opacity: item.opacity ?? 0.9,
        });
        const line = new THREE.Line(lineGeometry, lineMaterial);
        line.frustumCulled = false;

        const markerMaterial = new THREE.MeshBasicMaterial({
          color: item.impactColor ?? item.color,
          transparent: true,
          opacity: 0.92,
        });
        const marker = new THREE.Mesh(this.sphere, markerMaterial);

        const ringMaterial = new THREE.MeshBasicMaterial({
          color: item.impactColor ?? item.color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        });
        const ring = new THREE.Mesh(this.ringGeo, ringMaterial);

        root.add(line, marker, ring);
        this.group.add(root);
        model = { root, line, lineGeometry, lineMaterial, marker, markerMaterial, ring, ringMaterial };
        this.models.set(item.id, model);
      }

      const count = item.points.length;
      if (count >= 2) {
        // Replacing an uploaded attribute leaves its old WebGL buffer outside
        // geometry.dispose(). Grow geometrically and release the old geometry first.
        let positions = model.lineGeometry.getAttribute('position');
        if (!positions || positions.count < count) {
          if (positions) {
            model.lineGeometry.dispose();
            model.line.geometry = model.lineGeometry = new THREE.BufferGeometry();
          }
          const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(count)));
          positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
          model.lineGeometry.setAttribute('position', positions);
        }
        for (let i = 0; i < count; i++) {
          const pt = item.points[i];
          positions.setXYZ(i, pt.x, pt.y, pt.z);
        }
        positions.needsUpdate = true;
        model.lineGeometry.setDrawRange(0, count);
        model.line.visible = true;
      } else {
        model.line.visible = false;
      }

      const opacity = item.opacity ?? 0.9;
      model.lineMaterial.color.setHex(item.color);
      model.lineMaterial.opacity = opacity;

      if (item.impactPos) {
        const radius = item.impactRadius ?? 0.18;
        const color = item.impactColor ?? item.color;
        model.marker.visible = true;
        model.marker.position.set(item.impactPos.x, item.impactPos.y, item.impactPos.z);
        model.marker.scale.setScalar(radius);
        model.markerMaterial.color.setHex(color);

        model.ring.visible = true;
        model.ring.position.set(item.impactPos.x, item.impactPos.y + 0.03, item.impactPos.z);
        model.ring.scale.setScalar(radius * 2.1);
        model.ringMaterial.color.setHex(color);
      } else {
        model.marker.visible = false;
        model.ring.visible = false;
      }
    }
  }

  private releaseModel(model: TrajectoryModel) {
    model.root.removeFromParent();
    model.lineGeometry.dispose();
    model.lineMaterial.dispose();
    model.markerMaterial.dispose();
    model.ringMaterial.dispose();
  }

  dispose() {
    for (const model of this.models.values()) this.releaseModel(model);
    this.models.clear();
    this.activeIds.clear();
    this.sphere.dispose();
    this.ringGeo.dispose();
  }
}
