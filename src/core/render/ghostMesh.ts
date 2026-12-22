import * as THREE from 'three';
import { HITBOX, type GhostFrame } from '../physics/mc189';

/**
 * Semi-transparent wireframe silhouette used to render PB-Ghosts without any
 * physics/collision presence. Interpolated directly via GhostFrame poses.
 */
export class GhostPlayerMesh {
  readonly group = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly cube = new THREE.BoxGeometry();
  private readonly edges = new THREE.EdgesGeometry(this.cube);
  private readonly fillMaterial = new THREE.MeshBasicMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  private readonly wireMaterial = new THREE.LineBasicMaterial({
    color: 0x0369a1,
    transparent: true,
    opacity: 0.65,
  });
  private readonly head: THREE.Group;
  private readonly hitbox: THREE.LineSegments;

  constructor(markerColor?: number) {
    if (markerColor !== undefined) {
      this.fillMaterial.color.setHex(markerColor);
      this.fillMaterial.opacity = .58;
      this.wireMaterial.color.setHex(markerColor).multiplyScalar(.5);
    }
    this.group.visible = false;
    this.group.add(this.body);

    const addPart = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const part = new THREE.Group();
      part.position.set(x, y, z);
      part.scale.set(w, h, d);
      const fill = new THREE.Mesh(this.cube, this.fillMaterial);
      const wire = new THREE.LineSegments(this.edges, this.wireMaterial);
      part.add(fill, wire);
      parent.add(part);
    };

    const height = HITBOX.playerHeight;
    const width = HITBOX.playerWidth;

    this.head = new THREE.Group();
    this.head.position.set(0, height - 0.21, 0);
    addPart(this.head, 0, 0, 0, 0.42, 0.42, 0.42);
    this.body.add(this.head);

    addPart(this.body, 0, 1.04, 0, 0.34, 0.68, 0.25);
    for (const sign of [-1, 1]) {
      addPart(this.body, sign * 0.2275, 1.035, 0, 0.1, 0.63, 0.21);
      addPart(this.body, sign * 0.095, 0.35, 0, 0.16, 0.7, 0.23);
    }

    this.hitbox = new THREE.LineSegments(this.edges, this.wireMaterial);
    this.hitbox.position.y = height / 2;
    this.hitbox.scale.set(width, height, width);
    this.group.add(this.hitbox);
  }

  update(pose: GhostFrame | null) {
    if (!pose) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.group.position.set(pose.x, pose.y, pose.z);
    this.body.rotation.y = (-pose.yaw * Math.PI) / 180;
    const crouchOffset = pose.isSneaking ? HITBOX.eyeHeightSneakOffset : 0;
    this.head.position.y = HITBOX.playerHeight - 0.21 + crouchOffset;
    this.head.rotation.x = (pose.pitch * Math.PI) / 180;
    this.hitbox.scale.set(HITBOX.playerWidth, HITBOX.playerHeight + crouchOffset, HITBOX.playerWidth);
    this.hitbox.position.y = (HITBOX.playerHeight + crouchOffset) / 2;
  }

  dispose() {
    this.group.removeFromParent();
    this.cube.dispose();
    this.edges.dispose();
    this.fillMaterial.dispose();
    this.wireMaterial.dispose();
  }
}
