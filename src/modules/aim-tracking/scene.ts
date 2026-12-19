import * as THREE from 'three';
import type { SceneFrameState } from './types';

export const ARENA_SIZE = 24;
export const DUMMY_WIDTH = 0.6;
export const DUMMY_HEIGHT = 1.8;
export const DUMMY_DEPTH = 0.6;
export const DUMMY_EYE_Y = 1.62;

const COLOR_BG = 0xf5f5f5;
const COLOR_DUMMY_DEFAULT = 0x525252;
const COLOR_DUMMY_ON_TARGET = 0x16a34a;
const COLOR_DUMMY_HIT_FLASH = 0xdc2626;
const COLOR_BORDER_OPTIMAL = 0x16a34a;
const COLOR_BORDER_DEFAULT = 0x171717;

/**
 * Encapsulated Three.js controller for the 3D Minecraft Hitbox Tracking Arena.
 * Keeps all WebGL resources isolated from React and properly disposes every
 * geometry, material, observer, and renderer on unmount.
 */
export class AimTrackingScene {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private dummyGroup: THREE.Group;
  private dummyBodyMat: THREE.MeshLambertMaterial;
  private dummyOutlineMat: THREE.LineBasicMaterial;
  private groundPadMat: THREE.MeshBasicMaterial;

  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;
  private lastFrame: SceneFrameState | null = null;

  public constructor(canvas: HTMLCanvasElement, initialFov: number) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLOR_BG);
    this.scene.fog = new THREE.Fog(COLOR_BG, 16, 38);

    const width = Math.max(1, canvas.clientWidth || 800);
    const height = Math.max(1, canvas.clientHeight || 480);
    this.camera = new THREE.PerspectiveCamera(initialFov, width / height, 0.05, 100);
    this.camera.rotation.order = 'YXZ';

    this.renderer.setSize(width, height, false);

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xbdbdbd, 1.0);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.7);
    dirLight.position.set(8, 16, 10);
    this.scene.add(dirLight);

    // Arena Floor + 1x1 block grid
    const floorGeo = new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE);
    const floorMat = new THREE.MeshLambertMaterial({ color: 0xededed });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.002;
    this.scene.add(floorMesh);
    this.geometries.push(floorGeo);
    this.materials.push(floorMat);

    const gridHelper = new THREE.GridHelper(ARENA_SIZE, ARENA_SIZE, 0x737373, 0xd4d4d4);
    gridHelper.position.y = 0;
    this.scene.add(gridHelper);
    this.geometries.push(gridHelper.geometry);
    if (Array.isArray(gridHelper.material)) {
      this.materials.push(...gridHelper.material);
    } else {
      this.materials.push(gridHelper.material);
    }

    // Subtle low perimeter wall outline so arena bounds are readable
    const wallHeight = 0.6;
    const wallBoxGeo = new THREE.BoxGeometry(ARENA_SIZE, wallHeight, ARENA_SIZE);
    const wallEdgesGeo = new THREE.EdgesGeometry(wallBoxGeo);
    wallBoxGeo.dispose();
    const wallLineMat = new THREE.LineBasicMaterial({ color: 0x737373 });
    const wallLines = new THREE.LineSegments(wallEdgesGeo, wallLineMat);
    wallLines.position.y = wallHeight / 2;
    this.scene.add(wallLines);
    this.geometries.push(wallEdgesGeo);
    this.materials.push(wallLineMat);

    // Player Hitbox Dummy: exact 0.6 x 1.8 x 0.6 Minecraft player dimensions
    this.dummyGroup = new THREE.Group();

    const bodyGeo = new THREE.BoxGeometry(DUMMY_WIDTH, DUMMY_HEIGHT, DUMMY_DEPTH);
    this.dummyBodyMat = new THREE.MeshLambertMaterial({
      color: COLOR_DUMMY_DEFAULT,
      transparent: true,
      opacity: 0.88,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, this.dummyBodyMat);
    bodyMesh.position.y = DUMMY_HEIGHT / 2;
    this.dummyGroup.add(bodyMesh);
    this.geometries.push(bodyGeo);
    this.materials.push(this.dummyBodyMat);

    // Sharp Hitbox Wireframe Outline (like F3+B in MC 1.8.9)
    const outlineSourceGeo = new THREE.BoxGeometry(
      DUMMY_WIDTH + 0.006,
      DUMMY_HEIGHT + 0.006,
      DUMMY_DEPTH + 0.006,
    );
    const outlineEdgesGeo = new THREE.EdgesGeometry(outlineSourceGeo);
    outlineSourceGeo.dispose();
    this.dummyOutlineMat = new THREE.LineBasicMaterial({ color: COLOR_BORDER_DEFAULT });
    const outlineMesh = new THREE.LineSegments(outlineEdgesGeo, this.dummyOutlineMat);
    outlineMesh.position.y = DUMMY_HEIGHT / 2;
    this.dummyGroup.add(outlineMesh);
    this.geometries.push(outlineEdgesGeo);
    this.materials.push(this.dummyOutlineMat);

    // Eye-level reference stripe (y = 1.62)
    const eyeBandGeo = new THREE.BoxGeometry(DUMMY_WIDTH + 0.012, 0.05, DUMMY_DEPTH + 0.012);
    const eyeBandMat = new THREE.MeshBasicMaterial({ color: 0x171717 });
    const eyeBandMesh = new THREE.Mesh(eyeBandGeo, eyeBandMat);
    eyeBandMesh.position.y = DUMMY_EYE_Y;
    this.dummyGroup.add(eyeBandMesh);
    this.geometries.push(eyeBandGeo);
    this.materials.push(eyeBandMat);

    // Ground footprint marker (0.6 x 0.6) to visually gauge block distance on the 1x1 grid
    const padGeo = new THREE.PlaneGeometry(DUMMY_WIDTH, DUMMY_DEPTH);
    this.groundPadMat = new THREE.MeshBasicMaterial({
      color: 0x262626,
      transparent: true,
      opacity: 0.25,
    });
    const padMesh = new THREE.Mesh(padGeo, this.groundPadMat);
    padMesh.rotation.x = -Math.PI / 2;
    padMesh.position.y = 0.004;
    this.dummyGroup.add(padMesh);
    this.geometries.push(padGeo);
    this.materials.push(this.groundPadMat);

    this.scene.add(this.dummyGroup);

    // Observe canvas container size changes
    if (typeof ResizeObserver !== 'undefined') {
      const target = canvas.parentElement ?? canvas;
      this.resizeObserver = new ResizeObserver(() => {
        this.handleResize();
      });
      this.resizeObserver.observe(target);
    }
  }

  public handleResize(): void {
    if (this.disposed) return;
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth ?? this.canvas.clientWidth ?? 800);
    const height = Math.max(1, parent?.clientHeight ?? this.canvas.clientHeight ?? 480);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    // setSize clears the drawing buffer – redraw the last frame so idle/paused views stay visible
    if (this.lastFrame) {
      this.render(this.lastFrame);
    }
  }

  public render(frame: SceneFrameState): void {
    if (this.disposed) return;
    this.lastFrame = frame;

    if (this.camera.fov !== frame.fov) {
      this.camera.fov = frame.fov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(
      frame.playerPos.x,
      frame.playerPos.y + frame.eyeHeight,
      frame.playerPos.z,
    );
    this.camera.rotation.set(frame.pitchRad, frame.yawRad, 0, 'YXZ');

    this.dummyGroup.position.set(frame.dummyPos.x, frame.dummyPos.y, frame.dummyPos.z);

    if (frame.hitFlashActive) {
      this.dummyBodyMat.color.setHex(COLOR_DUMMY_HIT_FLASH);
    } else if (frame.onTarget) {
      this.dummyBodyMat.color.setHex(COLOR_DUMMY_ON_TARGET);
    } else {
      this.dummyBodyMat.color.setHex(COLOR_DUMMY_DEFAULT);
    }

    this.dummyOutlineMat.color.setHex(
      frame.inOptimalSpacing ? COLOR_BORDER_OPTIMAL : COLOR_BORDER_DEFAULT,
    );

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries = [];

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials = [];

    this.scene.clear();
    this.lastFrame = null;
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
  }
}
