import * as THREE from 'three';

// The projectile arena faces +Z. Its only continuous solid floor is the
// launch platform. Extend its top as a translucent reference, never a collider.
export class RangeGuides {
  readonly group = new THREE.Group();
  private readonly floorY = 1;
  private readonly floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 48),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: .14 }));
  private readonly lines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, opacity: .62, fog: false }));
  private readonly labels: THREE.Sprite[] = [];

  constructor() {
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(.5, this.floorY, 27);
    this.floor.renderOrder = -2;
    this.group.add(this.floor, this.lines);
    const points: THREE.Vector3[] = [];
    for (const [i, distance] of [10, 20, 30, 40].entries()) {
      const z = .5 + distance;
      const y = this.floorY + .015;
      points.push(new THREE.Vector3(-12.5, y, z), new THREE.Vector3(13.5, y, z));
      for (let x = -12; x <= 12; x += 2) {
        points.push(new THREE.Vector3(x + .5, y, z - .24), new THREE.Vector3(x + .5, y, z + .24));
      }
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 64;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#152536';
      ctx.fillRect(0, 0, 128, 64);
      ctx.strokeStyle = '#cfedff';
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, 124, 60);
      ctx.fillStyle = 'white';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(distance + ' m', 64, 45);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map, opacity: .9, fog: false, depthWrite: false }));
      // Stagger the signs so that the two far ranges remain distinguishable.
      label.position.set(.5 - distance * (.72 - i * .15), y, z);
      this.labels.push(label);
      this.group.add(label);
    }
    this.lines.geometry.setFromPoints(points);
  }

  surfaceAt(x: number, z: number) {
    const { width, height } = this.floor.geometry.parameters;
    const center = this.floor.position;
    if (this.group.visible && Math.abs(x - center.x) <= width / 2 && Math.abs(z - center.z) <= height / 2) {
      return this.floorY;
    }
  }

  resizeLabels(heightPx: number, fov: number) {
    if (!this.group.visible) return;
    // Keep text readable in the embedded viewport without covering distant targets.
    const unitsPerPixel = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) / Math.max(1, heightPx);
    const scale = THREE.MathUtils.clamp(16 * unitsPerPixel, .04, .068);
    for (const label of this.labels) {
      const height = (label.position.z - .5) * scale;
      label.position.y = this.floorY + .015 + height / 2;
      label.scale.set(height * 2, height, 1);
    }
  }

  apply(visible: boolean, dark: boolean) {
    this.group.visible = visible;
    this.floor.material.color.setHex(dark ? 0x739bbf : 0x446781);
    this.lines.material.color.setHex(dark ? 0xbfe9ff : 0x224968);
  }

  dispose() {
    this.group.removeFromParent();
    for (const label of this.labels) {
      label.material.map?.dispose();
      label.material.dispose();
    }
    for (const mesh of [this.floor, this.lines]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.group.clear();
  }
}
